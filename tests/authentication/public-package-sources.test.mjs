import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  canonicalPackageSource, prepareRegistryNeutralLock, preparePublicPackageNotices, validatePublicPackageSources,
} from "../../scripts/check-public-package-sources.mjs";

const integrity = `sha512-${Buffer.alloc(64, 1).toString("base64")}`;
const mirror = "https://ms-feed-25.pkgs.visualstudio.com/1es-public/_packaging/npm-public/npm/registry/";
const proxy = "https://packagefeedproxy.microsoft.io/npm/";
const canonical = canonicalPackageSource("@example/library", "1.2.3");
const archive = "@example/library/-/library-1.2.3.tgz";
const packagePath = "node_modules/@example/library";

function fixture() {
  const rootManifest = { name: "synthetic-app", version: "1.0.0", dependencies: { "@example/library": "^1.2.3" } };
  const apiManifest = { name: "synthetic-api", version: "2.0.0", dependencies: { "@example/library": "^1.2.3" } };
  const makeLock = manifest => ({
    name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true,
    packages: {
      "": structuredClone(manifest),
      [packagePath]: { version: "1.2.3", resolved: mirror + archive, integrity, license: "MIT",
        engines: { node: ">=24" }, optional: true },
    },
  });
  return {
    rootManifest, apiManifest, rootLock: makeLock(rootManifest), apiLock: makeLock(apiManifest),
    notices: { scope: "Synthetic runtime attribution", packages: [{
      name: "@example/library", version: "1.2.3", integrity, license: "MIT", scopes: ["Frontend", "API"],
      sourceUrl: mirror + archive,
      notices: [{ file: "LICENSE", sourceUrl: "https://example.com/pinned-commit/LICENSE", text: "Synthetic license text, unchanged." }],
    }] },
  };
}

function prepared(input = fixture()) {
  return { ...input, rootLock: prepareRegistryNeutralLock(input.rootLock),
    apiLock: prepareRegistryNeutralLock(input.apiLock),
    notices: preparePublicPackageNotices(input.notices, input.rootLock, input.apiLock) };
}

test("public package sources: preparation only removes locators and canonicalizes package attribution", () => {
  const input = fixture();
  input.apiLock.packages[packagePath].resolved = canonical;
  const original = structuredClone(input);
  const result = prepared(input);
  const expected = structuredClone(input);
  delete expected.rootLock.packages[packagePath].resolved;
  delete expected.apiLock.packages[packagePath].resolved;
  expected.notices.packages[0].sourceUrl = canonical;
  assert.deepEqual(result, expected);
  assert.deepEqual(input, original);
  assert.deepEqual(prepared(result), result);
  assert.deepEqual(validatePublicPackageSources(result), { status: "passed", lockfiles: 2, runtimePackages: 1 });
  assert.deepEqual(prepareRegistryNeutralLock({ lockfileVersion: 3, packages: { "": {} } }),
    { lockfileVersion: 3, packages: { "": {} } });
});

test("public package sources: exact approved archives include CFS paths, scoped names and nested installs", () => {
  for (const prefix of [proxy, mirror, "https://registry.npmjs.org/",
    "https://ms-feed-2.pkgs.visualstudio.com/1es-public/_packaging/npm-public/npm/registry/",
    "https://ms-feed-17.pkgs.visualstudio.com/1es-public/_packaging/npm-public/npm/registry/"]) {
    const input = fixture().rootLock;
    input.packages[packagePath].resolved = prefix + archive;
    input.packages["node_modules/parent/node_modules/@example/library"] = input.packages[packagePath];
    assert.equal(Object.hasOwn(prepareRegistryNeutralLock(input).packages[packagePath], "resolved"), false);
  }
  assert.equal(canonicalPackageSource("library", "1.2.3-beta.1+build.2"),
    "https://registry.npmjs.org/library/-/library-1.2.3-beta.1+build.2.tgz");
});

test("public package sources: unknown, private and malformed acquisition identities fail without leaking locators", () => {
  for (const resolved of [
    "http://registry.npmjs.org/" + archive, "git+https://example.com/library.git", "file:../library",
    "https://private.example.com/" + archive, "https://registry.npmjs.org.attacker.example/" + archive,
    "https://secret:credential@registry.npmjs.org/" + archive,
    canonical + "?secret=credential", canonical + "#secret", canonical.replace(".org/", ".org:8443/"),
    canonical.replace(".org/", ".org:443/"), proxy.replace("/npm/", "/") + archive,
    mirror.replace("1es-public", "private-project") + archive,
    mirror.replace("ms-feed-25", "ms-feed-99") + archive,
    mirror + archive.replace("1.2.3", "9.9.9"), mirror + archive.replace("library-", "other-"),
    mirror + archive.replace("@example/library", "@other/library"),
    "https://registry.npmjs.org/../" + archive, canonical.replace("@example", "%40example"),
    null, "",
  ]) {
    const input = fixture().rootLock;
    input.packages[packagePath].resolved = resolved;
    assert.throws(() => prepareRegistryNeutralLock(input), error => {
      assert.match(error.message, /approved exact HTTPS/);
      assert.equal(error.message.includes("credential"), false);
      if (typeof resolved === "string" && resolved.length) assert.equal(error.message.includes(resolved), false);
      return true;
    });
  }
});

test("public package sources: unsupported paths, aliases, links, ranges and missing integrity fail closed", () => {
  for (const version of ["^1.2.3", "latest", "git:abc", "1.2", "01.2.3", "1.2.3-01",
    "9007199254740992.0.0", `1.2.3-${"a".repeat(256)}`, "", null]) {
    const input = fixture().rootLock;
    input.packages[packagePath].version = version;
    assert.throws(() => prepareRegistryNeutralLock(input), /exact version/);
  }
  for (const value of [undefined, "", "sha512-YWJj", "sha512-!!!!", integrity + " ", "md5-YWJj"]) {
    const input = fixture().rootLock;
    input.packages[packagePath].integrity = value;
    assert.throws(() => prepareRegistryNeutralLock(input), /integrity/i);
  }
  for (const mutate of [
    lock => { lock.packages[packagePath].link = true; },
    lock => { lock.packages[packagePath].name = "different"; },
    lock => { lock.packages[""].dependencies["@example/library"] = "npm:other@1.2.3"; },
    lock => { lock.packages[packagePath].dependencies = { other: "file:../other" }; },
    lock => { lock.packages[packagePath].dev = "false"; },
    lock => { lock.packages["../node_modules/library"] = lock.packages[packagePath]; },
    lock => { lock.packages["node_modules/foo//node_modules/library"] = lock.packages[packagePath]; },
    lock => { lock.packages[""].resolved = canonical; },
    lock => { lock.lockfileVersion = 2; },
    lock => { lock.dependencies = {}; },
    lock => { delete lock.packages[""]; },
  ]) {
    const input = fixture().rootLock;
    mutate(input);
    assert.throws(() => prepareRegistryNeutralLock(input));
  }
});

test("public package sources: publication rejects all locators in either lockfile, including development packages", () => {
  for (const scope of ["rootLock", "apiLock"]) {
    for (const source of [canonical, mirror + archive, proxy + archive, "https://private.example.com/archive.tgz"]) {
      const input = prepared();
      input[scope].packages[packagePath].resolved = source;
      input[scope].packages[packagePath].dev = true;
      assert.throws(() => validatePublicPackageSources(input), /omit every registry resolved/);
    }
  }
  const input = prepared();
  input.notices.packages[0].sourceUrl = mirror + archive;
  assert.throws(() => validatePublicPackageSources(input), /canonical upstream/);
});

test("public package sources: notice drift, missing attribution and conflicting runtime metadata are blocked", () => {
  for (const mutate of [
    input => { input.notices.packages[0].version = "9.9.9"; },
    input => { input.notices.packages[0].integrity = `sha512-${Buffer.alloc(64, 2).toString("base64")}`; },
    input => { input.notices.packages[0].license = "ISC"; },
    input => { input.notices.packages[0].scopes = ["Frontend"]; },
    input => { input.notices.packages[0].sourceUrl = canonical.replace("1.2.3", "9.9.9"); },
    input => { input.notices.packages[0].notices = []; },
    input => { input.notices.packages[0].notices[0].text = " "; },
    input => { input.notices.packages = []; },
    input => { input.apiLock.packages[packagePath].license = "ISC"; },
    input => { input.notices.packages.push(structuredClone(input.notices.packages[0])); },
  ]) {
    const input = fixture();
    mutate(input);
    assert.throws(() => preparePublicPackageNotices(input.notices, input.rootLock, input.apiLock));
  }
  const input = fixture();
  input.rootLock.packages["node_modules/other"] = { version: "1.0.0", integrity, license: "MIT" };
  input.notices.packages.push(structuredClone(input.notices.packages[0]));
  assert.throws(() => preparePublicPackageNotices(input.notices, input.rootLock, input.apiLock), /differ/);
});

test("public package sources: manifests must match both locked root identities and dependency declarations", () => {
  for (const scope of ["rootManifest", "apiManifest"]) {
    for (const mutate of [
      manifest => { manifest.version = "9.0.0"; },
      manifest => { manifest.name = "different"; },
      manifest => { manifest.dependencies["@example/library"] = "^9.0.0"; },
    ]) {
      const input = prepared();
      mutate(input[scope]);
      assert.throws(() => validatePublicPackageSources(input), /Manifest/);
    }
  }
});

test("public package sources CLI: fixed own-root inputs, no dependencies or mutations, explicit failures", async t => {
  const root = await mkdtemp(resolve(tmpdir(), "sds-public-sources-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await Promise.all(["scripts", "api", "src/data"].map(path => mkdir(resolve(root, path), { recursive: true })));
  const script = resolve(root, "scripts/check-public-package-sources.mjs");
  await copyFile(new URL("../../scripts/check-public-package-sources.mjs", import.meta.url), script);
  const input = prepared();
  const paths = { rootManifest: "package.json", rootLock: "package-lock.json", apiManifest: "api/package.json",
    apiLock: "api/package-lock.json", notices: "src/data/runtimeDependencyNotices.json" };
  const bytes = new Map();
  for (const [key, path] of Object.entries(paths)) {
    const text = JSON.stringify(input[key]);
    bytes.set(path, text);
    await writeFile(resolve(root, path), text);
  }
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: tmpdir(), encoding: "utf8" });
  const success = run();
  assert.equal(success.status, 0, success.stderr);
  assert.equal(JSON.parse(success.stdout).runtimePackages, 1);
  for (const [path, text] of bytes) assert.equal(await readFile(resolve(root, path), "utf8"), text);
  assert.equal(run("--unknown").status, 1);
  input.apiLock.packages[packagePath].resolved = "https://secret:credential@private.example/archive.tgz";
  await writeFile(resolve(root, paths.apiLock), JSON.stringify(input.apiLock));
  const denied = run();
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /omit every registry resolved/);
  assert.doesNotMatch(denied.stderr, /credential|private\.example/);
  await writeFile(resolve(root, paths.apiLock), '{"secret":"credential",');
  const malformed = run();
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /Invalid JSON/);
  assert.doesNotMatch(malformed.stderr, /credential/);
  await rm(resolve(root, paths.apiLock));
  const missing = run();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Cannot read package policy input \(ENOENT\): api\/package-lock\.json/);
});
