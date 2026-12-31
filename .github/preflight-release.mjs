import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

export function validateReleaseMetadata(tag = process.argv[2]) {
  const config = JSON.parse(read("src-tauri/tauri.conf.json"));
  const packageJson = JSON.parse(read("package.json"));
  const packageLock = JSON.parse(read("package-lock.json"));
  const version = config.version;
  assert.match(version, /^\d+\.\d+\.\d+$/, "Release version must be semantic x.y.z");
  assert.equal(packageJson.version, version, "package.json version mismatch");
  assert.equal(packageLock.version, version, "package-lock version mismatch");
  assert.equal(packageLock.packages[""].version, version, "root lock version mismatch");
  assert.match(
    read("src-tauri/Cargo.toml"),
    new RegExp(`^version = "${version.replaceAll(".", "\\.")}"$`, "m"),
    "Cargo version mismatch",
  );
  assert.match(
    read("CHANGELOG.md"),
    new RegExp(`^## \\[${version.replaceAll(".", "\\.")}\\]`, "m"),
    "CHANGELOG has no entry for the release version",
  );
  if (tag) assert.equal(tag, `v${version}`, "Tag must exactly match v<version>");
  return version;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`Release metadata OK: v${validateReleaseMetadata()}`);
}
