import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const registryPrefixes = [
  "https://registry.npmjs.org/",
  "https://packagefeedproxy.microsoft.io/npm/",
  ...[2, 17, 25].map(id => `https://ms-feed-${id}.pkgs.visualstudio.com/1es-public/_packaging/npm-public/npm/registry/`),
];
const namePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const number = "(?:0|[1-9][0-9]*)";
const prerelease = `(?:${number}|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)`;
const versionPattern = new RegExp(`^${number}\\.${number}\\.${number}(?:-${prerelease}(?:\\.${prerelease})*)?(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?$`);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const fail = message => { throw new Error(message); };
const exactVersion = value => typeof value === "string" && value.length <= 256 && versionPattern.test(value)
  && value.split(/[+-]/, 1)[0].split(".").every(part => Number.isSafeInteger(Number(part)));

export function canonicalPackageSource(name, version) {
  if (typeof name !== "string" || name.length > 214 || !namePattern.test(name) || !exactVersion(version)) {
    fail("Package identity must contain a supported npm name and exact version.");
  }
  return `https://registry.npmjs.org/${name}/-/${name.split("/").at(-1)}-${version}.tgz`;
}

function checkIntegrity(value) {
  const lengths = { sha1: 20, sha256: 32, sha384: 48, sha512: 64 };
  if (typeof value !== "string" || !value.length) fail("Package integrity is required.");
  for (const token of value.split(" ")) {
    const match = /^(sha1|sha256|sha384|sha512)-([A-Za-z0-9+/]+={0,2})$/.exec(token);
    if (!match) fail("Package integrity must be valid Subresource Integrity.");
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length !== lengths[match[1]] || bytes.toString("base64") !== match[2]) {
      fail("Package integrity must be valid Subresource Integrity.");
    }
  }
}

function checkRegistrySource(source, name, version) {
  const suffix = canonicalPackageSource(name, version).slice(registryPrefixes[0].length);
  if (typeof source !== "string" || !registryPrefixes.some(prefix => source === prefix + suffix)) {
    // Never include untrusted locators in diagnostics: they can contain credentials.
    fail("Package source is not an approved exact HTTPS registry archive identity.");
  }
}

function checkDependencySources(pkg) {
  for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    if (!Object.hasOwn(pkg, field)) continue;
    if (!object(pkg[field])) fail("Malformed dependency declarations.");
    for (const [name, range] of Object.entries(pkg[field])) {
      if (!namePattern.test(name) || typeof range !== "string" || !range.trim() || /[:/\\]/.test(range)) {
        fail("Non-registry dependency declarations and aliases are unsupported.");
      }
    }
  }
}

function lockEntries(lock, published = false) {
  if (!object(lock) || lock.lockfileVersion !== 3 || !object(lock.packages)
      || !object(lock.packages[""]) || Object.hasOwn(lock, "dependencies")) {
    fail("Package source policy requires a v3 packages lockfile with a root entry.");
  }
  const entries = [];
  for (const [path, pkg] of Object.entries(lock.packages)) {
    if (!object(pkg) || Object.hasOwn(pkg, "link")) fail("Linked or malformed package entries are unsupported.");
    checkDependencySources(pkg);
    if (!path) {
      if (Object.hasOwn(pkg, "resolved") || Object.hasOwn(pkg, "integrity")) fail("Root entry cannot have an acquisition source.");
      continue;
    }
    const parts = path.split("node_modules/");
    if (parts.shift() !== "" || !parts.length
        || parts.some((part, index) => !namePattern.test(index === parts.length - 1 ? part : part.slice(0, -1))
          || (index !== parts.length - 1 && !part.endsWith("/")))) {
      fail("Unsupported package path or alias identity.");
    }
    const name = parts.at(-1);
    canonicalPackageSource(name, pkg.version);
    if (Object.hasOwn(pkg, "name") && pkg.name !== name) fail("Package aliases are unsupported.");
    checkIntegrity(pkg.integrity);
    if (Object.hasOwn(pkg, "dev") && typeof pkg.dev !== "boolean") fail("Malformed package development scope.");
    if (Object.hasOwn(pkg, "resolved")) {
      if (published) fail("Published lockfiles must omit every registry resolved locator.");
      checkRegistrySource(pkg.resolved, name, pkg.version);
    }
    entries.push({ name, pkg });
  }
  return entries;
}

export function prepareRegistryNeutralLock(lock) {
  lockEntries(lock);
  const prepared = structuredClone(lock);
  for (const [path, pkg] of Object.entries(prepared.packages)) if (path) delete pkg.resolved;
  return prepared;
}

function runtimeEntries(rootLock, apiLock, published = false) {
  const entries = new Map();
  for (const [scope, lock] of [["Frontend", rootLock], ["API", apiLock]]) {
    for (const { name, pkg } of lockEntries(lock, published)) {
      if (pkg.dev) continue;
      const key = `${name}@${pkg.version}`;
      const prior = entries.get(key);
      if (typeof pkg.license !== "string" || !pkg.license.length) fail("Runtime package license is required.");
      if (prior) {
        if (prior.integrity !== pkg.integrity || prior.license !== pkg.license) fail("Runtime package metadata conflicts across lockfiles.");
        prior.scopes.push(scope);
      } else {
        entries.set(key, { name, version: pkg.version, integrity: pkg.integrity, license: pkg.license, scopes: [scope] });
      }
    }
  }
  return entries;
}

function checkNotices(notices, entries, published) {
  if (!object(notices) || !Array.isArray(notices.packages) || notices.packages.length !== entries.size) {
    fail("Runtime notice inventory does not match the lockfiles.");
  }
  const seen = new Set();
  for (const pkg of notices.packages) {
    if (!object(pkg)) fail("Malformed runtime notice entry.");
    const source = canonicalPackageSource(pkg.name, pkg.version);
    const key = `${pkg.name}@${pkg.version}`;
    const expected = entries.get(key);
    if (!expected || seen.has(key) || pkg.integrity !== expected.integrity
        || pkg.license !== expected.license || !isDeepStrictEqual(pkg.scopes, expected.scopes)) {
      fail("Runtime notice identity, integrity, license or scopes differ from the lockfiles.");
    }
    seen.add(key);
    if (published && pkg.sourceUrl !== source) fail("Published notice package sources must be canonical upstream identities.");
    checkRegistrySource(pkg.sourceUrl, pkg.name, pkg.version);
    if (!Array.isArray(pkg.notices) || !pkg.notices.length || pkg.notices.some(notice => !object(notice)
        || typeof notice.file !== "string" || !notice.file.length
        || typeof notice.text !== "string" || !notice.text.trim().length)) {
      fail("Runtime attribution text is required.");
    }
  }
}

export function preparePublicPackageNotices(notices, rootLock, apiLock) {
  checkNotices(notices, runtimeEntries(rootLock, apiLock), false);
  const prepared = structuredClone(notices);
  for (const pkg of prepared.packages) pkg.sourceUrl = canonicalPackageSource(pkg.name, pkg.version);
  return prepared;
}

function checkManifest(manifest, lock) {
  if (!object(manifest) || manifest.name !== lock.name || manifest.version !== lock.version
      || manifest.name !== lock.packages[""].name || manifest.version !== lock.packages[""].version
      || !exactVersion(manifest.version)) {
    fail("Manifest and lockfile names and exact versions must match.");
  }
  for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    if (!isDeepStrictEqual(manifest[field], lock.packages[""][field])) fail("Manifest and locked root dependency declarations must match.");
  }
}

export function validatePublicPackageSources({ rootManifest, rootLock, apiManifest, apiLock, notices }) {
  const entries = runtimeEntries(rootLock, apiLock, true);
  checkManifest(rootManifest, rootLock);
  checkManifest(apiManifest, apiLock);
  checkNotices(notices, entries, true);
  return { status: "passed", lockfiles: 2, runtimePackages: entries.size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) fail("Usage: node scripts/check-public-package-sources.mjs");
    const root = new URL("../", import.meta.url);
    const readJson = async path => {
      try { return JSON.parse(await readFile(new URL(path, root), "utf8")); }
      catch (error) {
        if (error instanceof SyntaxError) fail(`Invalid JSON in package policy input: ${path}`);
        if (["ENOENT", "EACCES", "EPERM"].includes(error.code)) fail(`Cannot read package policy input (${error.code}): ${path}`);
        throw error;
      }
    };
    const [rootManifest, rootLock, apiManifest, apiLock, notices] = await Promise.all([
      "package.json", "package-lock.json", "api/package.json", "api/package-lock.json", "src/data/runtimeDependencyNotices.json",
    ].map(readJson));
    console.log(JSON.stringify(validatePublicPackageSources({ rootManifest, rootLock, apiManifest, apiLock, notices })));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
