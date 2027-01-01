import test from "node:test";
import assert from "node:assert/strict";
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

test("release asset verification requires seven nonempty install packages", () => {
  const root = mkdtempSync(join(tmpdir(), "oblet-release-assets-"));
  const version = "9.8.7";
  try {
    const assets = expectedReleaseAssets(version);
    assert.equal(assets.length, 7);
    assert.ok(assets.every((name) => !name.endsWith(".sha256")));
    for (const name of assets) {
      writeFileSync(join(root, name), `content:${name}`);
    }
    assert.equal(verifyReleaseAssets(root, version), 7);
    writeFileSync(join(root, `Oblet-${version}-android-arm64.apk`), "");
    assert.throws(() => verifyReleaseAssets(root, version), /Empty release asset/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
