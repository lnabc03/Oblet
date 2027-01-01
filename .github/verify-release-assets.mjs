import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function expectedReleaseAssets(version) {
  const prefix = `Oblet-${version}`;
  return [
    `${prefix}-win-x64.zip`,
    `${prefix}-win-x64.exe`,
    `${prefix}-linux-x86_64.AppImage`,
    `${prefix}-linux-x86_64.tar.gz`,
    `${prefix}-android-arm64.apk`,
    `${prefix}-macOS-arm64.dmg`,
    `${prefix}-macOS-arm64.zip`,
  ];
}

export function verifyReleaseAssets(releaseDir, version) {
  for (const name of expectedReleaseAssets(version)) {
    const path = join(releaseDir, name);
    assert.ok(existsSync(path), `Missing release asset: ${name}`);
    assert.ok(readFileSync(path).length > 0, `Empty release asset: ${name}`);
  }
  return expectedReleaseAssets(version).length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
  const releaseDir = process.argv[2] ?? join(root, "release");
  console.log(`Verified ${verifyReleaseAssets(releaseDir, config.version)} release assets`);
}
