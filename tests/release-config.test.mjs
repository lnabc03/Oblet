import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const text = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("release version metadata and macOS deployment floor stay aligned", () => {
  const config = JSON.parse(text("src-tauri/tauri.conf.json"));
  const packageJson = JSON.parse(text("package.json"));
  const packageLock = JSON.parse(text("package-lock.json"));
  const cargo = text("src-tauri/Cargo.toml");
  const changelog = text("CHANGELOG.md");

  const version = config.version.replaceAll(".", "\\.");
  assert.equal(packageJson.version, config.version);
  assert.equal(packageLock.version, config.version);
  assert.equal(packageLock.packages[""].version, config.version);
  assert.match(cargo, new RegExp(`^version = "${version}"$`, "m"));
  assert.match(changelog, new RegExp(`^## \\[${version}\\]`, "m"));
  assert.equal(config.bundle.macOS.minimumSystemVersion, "11.0");
  assert.equal(config.bundle.macOS.signingIdentity, "-");
});

test("release workflow preserves Windows assets and adds macOS arm64 assets", () => {
  const workflow = text(".github/workflows/release.yml");
  assert.match(workflow, /runs-on: windows-latest/);
  assert.match(workflow, /release\/Oblet-\*-win-x64\.zip/);
  assert.match(workflow, /release\/Oblet-\*-win-x64\.exe/);
  assert.match(workflow, /runs-on: macos-15/);
  assert.match(workflow, /--target aarch64-apple-darwin --bundles app/);
  assert.doesNotMatch(workflow, /--no-sign/);
  assert.match(workflow, /codesign --verify --deep --strict/);
  assert.match(workflow, /target\/aarch64-apple-darwin\/release\/bundle\/macos\/Oblet\.app/);
  assert.match(workflow, /Oblet-\$\{VER\}-macOS-arm64/);
  assert.match(workflow, /release\/Oblet-\*-macOS-arm64\.dmg/);
  assert.match(workflow, /release\/Oblet-\*-macOS-arm64\.zip/);
  assert.match(workflow, /release\/Oblet-\*-macOS-arm64\.sha256/);
});

test("both release jobs retain CHANGELOG-derived release notes", () => {
  const workflow = text(".github/workflows/release.yml");
  assert.equal(
    workflow.match(/node \.github\/extract-release-notes\.mjs/g)?.length,
    2,
  );
  assert.equal(workflow.match(/body_path: release\/release-notes\.md/g)?.length, 2);
});
