import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { expectedReleaseAssets } from "../.github/verify-release-assets.mjs";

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
  assert.match(workflow, /release\/Oblet-\*-win-x64\*/);
  assert.ok(text(".github/pack-zip.mjs").includes("Oblet-${version}-win-x64.zip"));
  assert.match(workflow, /Oblet-\$\{VER\}-win-x64\.exe/);
  assert.match(workflow, /runs-on: macos-15/);
  assert.match(workflow, /--target aarch64-apple-darwin --bundles app/);
  assert.doesNotMatch(workflow, /--no-sign/);
  assert.match(workflow, /codesign --verify --deep --strict/);
  assert.match(workflow, /target\/aarch64-apple-darwin\/release\/bundle\/macos\/Oblet\.app/);
  assert.match(workflow, /Oblet-\$\{VER\}-macOS-arm64/);
  assert.match(workflow, /release\/Oblet-\*-macOS-arm64\*/);
  const licenseStep = workflow.indexOf("- run: npm run licenses");
  assert.ok(
    licenseStep >= 0 && licenseStep < workflow.indexOf("cargo test --locked"),
    "macOS tests must generate license resources first",
  );
});

test("release notes and platform artifacts converge in one guarded publish job", () => {
  const workflow = text(".github/workflows/release.yml");
  assert.equal(workflow.match(/node \.github\/extract-release-notes\.mjs/g)?.length, 1);
  assert.equal(workflow.match(/body_path: release\/release-notes\.md/g)?.length, 1);
  assert.match(workflow, /needs: \[build-windows, build-linux, build-android, build-macos-arm64\]/);
  assert.match(workflow, /pattern: oblet-\*/);
  assert.match(workflow, /merge-multiple: true/);
  assert.match(workflow, /fail_on_unmatched_files: true/);
  assert.match(workflow, /environment: release/);
});

test("all GitHub Actions are pinned to immutable commit SHAs", () => {
  for (const file of [".github/workflows/ci.yml", ".github/workflows/release.yml"]) {
    const refs = [...text(file).matchAll(/uses:\s*([^\s#]+)/g)].map((match) => match[1]);
    assert.ok(refs.length > 0);
    for (const ref of refs) assert.match(ref, /@[a-f0-9]{40}$/, `${file}: ${ref}`);
  }
});

test("release automation never creates or publishes SHA sidecar files", () => {
  for (const file of [
    ".github/workflows/release.yml",
    ".github/verify-release-assets.mjs",
    ".github/stage-latest.mjs",
    "packaging/linux/pack-native.sh",
  ]) {
    assert.doesNotMatch(text(file), /sha256|shasum/i, file);
  }
});

test("README documents all four platforms and every current release asset", () => {
  const readme = text("README.md");
  assert.match(readme, /支持 Windows \/ Linux \/ macOS \/ Android/);
  for (const name of expectedReleaseAssets("x.y.z")) {
    assert.ok(readme.includes(`\`${name}\``), `README is missing release asset ${name}`);
  }
});

test("Cargo audit can publish checks with job-scoped permissions", () => {
  const workflow = text(".github/workflows/ci.yml");
  const auditJob = workflow.split("  cargo-audit:\n")[1];
  assert.ok(auditJob);
  assert.match(auditJob, /^    permissions:\n      contents: read\n      checks: write$/m);
});

test("release preflight and asset verification cover every published platform", () => {
  const workflow = text(".github/workflows/release.yml");
  assert.match(workflow, /preflight-release\.mjs "\$GITHUB_REF_NAME"/);
  assert.match(workflow, /git fetch --no-tags origin "refs\/tags\/\$\{GITHUB_REF_NAME\}"/);
  assert.match(workflow, /git cat-file -t FETCH_HEAD/);
  assert.match(workflow, /git rev-parse 'FETCH_HEAD\^\{\}'/);
  assert.match(workflow, /verify-release-assets\.mjs/);
  assert.match(workflow, /licenses\/MANIFEST\.txt/);
});
