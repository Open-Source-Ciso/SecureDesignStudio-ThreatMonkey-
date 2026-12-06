import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { buildEnvironment } from "./vite-build.mjs";

test("standalone build preserves the environment without mutating it", () => {
  const environment = { PATH: "tools with spaces", EXAMPLE_SETTING: "value" };
  assert.deepEqual(buildEnvironment("BUILD_SINGLE_FILE=1", environment), {
    ...environment, BUILD_SINGLE_FILE: "1",
  });
  assert.deepEqual(environment, { PATH: "tools with spaces", EXAMPLE_SETTING: "value" });
});

test("unsupported or shell-bearing build flags fail before launching Vite", () => {
  for (const flag of [undefined, "BUILD_SINGLE_FILE=0", "BUILD_SINGLE_FILE=1 & echo injected", "BUILD_POWER_PAGES=1"]) {
    assert.throws(() => buildEnvironment(flag), /Expected BUILD_SINGLE_FILE=1/);
  }
  const launcher = fileURLToPath(new URL("./vite-build.mjs", import.meta.url));
  for (const args of [[], ["BUILD_SINGLE_FILE=1", "extra"], ["UNKNOWN=1"]]) {
    const result = spawnSync(process.execPath, [launcher, ...args], { encoding: "utf8", shell: false });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Expected/);
  }
});
