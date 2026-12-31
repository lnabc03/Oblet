import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateReleaseMetadata } from "../.github/preflight-release.mjs";
import {
  expectedReleaseAssets,
  verifyReleaseAssets,
} from "../.github/verify-release-assets.mjs";

test("release metadata accepts the matching tag and rejects mismatches", () => {
  const version = JSON.parse(
    readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8")
  ).version;
  assert.equal(validateReleaseMetadata(`v${version}`), version);
  assert.throws(() => validateReleaseMetadata("v999.999.999"), /Tag must exactly match/);
});

test("release asset verification checks every platform and checksum", () => {
  const root = mkdtempSync(join(tmpdir(), "oblet-release-assets-"));
  const version = "9.8.7";
  try {
    const assets = expectedReleaseAssets(version);
    assert.equal(assets.length, 12);
    for (const name of assets.filter((name) => !name.endsWith(".sha256"))) {
      writeFileSync(join(root, name), `content:${name}`);
    }
    const hash = (name) => createHash("sha256").update(readFileSync(join(root, name))).digest("hex");
    for (const name of assets.filter((name) => name.endsWith(".sha256"))) {
      const prefix = name.slice(0, -".sha256".length);
      const targets = name.includes("win-x64") || name.includes("macOS-arm64")
        ? [`${prefix}.zip`, ...(name.includes("win-x64") ? [`${prefix}.exe`] : [`${prefix}.dmg`])]
        : [prefix];
      writeFileSync(
        join(root, name),
        targets.map((target) => `${hash(target)}  ${target}`).join("\n") + "\n",
      );
    }
    assert.equal(verifyReleaseAssets(root, version), 12);
    writeFileSync(join(root, `Oblet-${version}-android-arm64.apk`), "tampered");
    assert.throws(() => verifyReleaseAssets(root, version), /SHA-256 mismatch/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
