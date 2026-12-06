import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export function buildEnvironment(flag, environment = process.env) {
  if (flag !== "BUILD_SINGLE_FILE=1") {
    throw new Error("Expected BUILD_SINGLE_FILE=1.");
  }
  return { ...environment, BUILD_SINGLE_FILE: "1" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) {
    throw new Error("Expected exactly one build flag.");
  }
  const result = spawnSync(process.execPath, [
    fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url)),
    "build",
  ], { env: buildEnvironment(process.argv[2]), stdio: "inherit", shell: false });
  if (result.error) throw result.error;
  if (result.signal) {
    throw new Error(`Vite build terminated by ${result.signal}.`);
  }
  process.exitCode = result.status ?? 1;
}
