import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

export function expectedReleaseAssets(version) {
  const prefix = `Oblet-${version}`;
  return [
    `${prefix}-win-x64.zip`,
    `${prefix}-win-x64.exe`,
    `${prefix}-win-x64.sha256`,
    `${prefix}-linux-x86_64.AppImage`,
    `${prefix}-linux-x86_64.AppImage.sha256`,
    `${prefix}-linux-x86_64.tar.gz`,
    `${prefix}-linux-x86_64.tar.gz.sha256`,
    `${prefix}-android-arm64.apk`,
    `${prefix}-android-arm64.apk.sha256`,
    `${prefix}-macOS-arm64.dmg`,
    `${prefix}-macOS-arm64.zip`,
    `${prefix}-macOS-arm64.sha256`,
  ];
}

export function verifyReleaseAssets(releaseDir, version) {
  for (const name of expectedReleaseAssets(version)) {
    const path = join(releaseDir, name);
    assert.ok(existsSync(path), `Missing release asset: ${name}`);
    assert.ok(readFileSync(path).length > 0, `Empty release asset: ${name}`);
  }
  for (const name of expectedReleaseAssets(version).filter((name) => name.endsWith(".sha256"))) {
    const lines = readFileSync(join(releaseDir, name), "utf8").trim().split("\n");
    for (const line of lines) {
      const match = /^([a-f0-9]{64})\s+[*]?(.+)$/.exec(line.trim());
      assert.ok(match, `Invalid SHA-256 line in ${name}: ${line}`);
      const asset = basename(match[2]);
      const path = join(releaseDir, asset);
      assert.ok(existsSync(path), `${name} references missing asset ${asset}`);
      assert.equal(sha256(path), match[1], `SHA-256 mismatch for ${asset}`);
    }
  }
  return expectedReleaseAssets(version).length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
  const releaseDir = process.argv[2] ?? join(root, "release");
  console.log(`Verified ${verifyReleaseAssets(releaseDir, config.version)} release assets`);
}
