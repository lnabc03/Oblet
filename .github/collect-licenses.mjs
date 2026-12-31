// 生成随应用分发的第三方许可清单：npm、Cargo、主题、字体。
// 用法: node .github/collect-licenses.mjs [输出目录]
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = process.argv[2] ?? join(root, "release", "Oblet", "licenses");
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const LICENSE_RE = /^(licen[cs]e|copying|copyright|notice)([._-].*)?$/i;
const README_RE = /^readme(\..+)?$/i;
const LICENSE_SECTION_RE = /(^|\n)#{0,6}\s*licen[cs]e\s*(\n|=|-|$)/i;
const safeName = (value) => String(value).replace(/[^a-zA-Z0-9._-]+/g, "_");
const copied = [];
const missing = [];
const metadataOnly = [];

function copyLicenseFiles(dir, name, version, category, metadata = {}) {
  if (!existsSync(dir)) {
    missing.push(`${category}/${name}@${version}: directory unavailable`);
    return;
  }
  const destination = join(outDir, category);
  mkdirSync(destination, { recursive: true });
  const files = readdirSync(dir).filter((file) => {
    const path = join(dir, file);
    return LICENSE_RE.test(file) && statSync(path).isFile();
  });
  const prefix = `${safeName(name)}-${safeName(version)}`;

  for (const file of files) {
    const target = `${prefix}-${safeName(file)}.txt`;
    copyFileSync(join(dir, file), join(destination, target));
    copied.push(`${category}/${target}`);
  }
  if (files.length > 0) return;

  // 少数 npm 包只把许可和版权放在 README 的 License 章节。
  const readme = readdirSync(dir).find((file) => {
    if (!README_RE.test(file)) return false;
    const path = join(dir, file);
    return statSync(path).isFile() && LICENSE_SECTION_RE.test(readFileSync(path, "utf8"));
  });
  if (readme) {
    const target = `${prefix}-${safeName(readme)}.txt`;
    copyFileSync(join(dir, readme), join(destination, target));
    copied.push(`${category}/${target}`);
    return;
  }
  if (metadata.expression || metadata.manifest) {
    const target = `${prefix}-LICENSE-METADATA.txt`;
    writeFileSync(
      join(destination, target),
      [
        `Package: ${name}`,
        `Version: ${version}`,
        `Declared license: ${metadata.expression ?? "See the package manifest"}`,
        `Repository: ${metadata.repository ?? "See the package manifest"}`,
        `Authors: ${(metadata.authors ?? []).join(", ") || "See the package manifest"}`,
        "",
        "The upstream package does not ship a standalone license file.",
        "Its declared licensing and available attribution metadata are preserved below.",
        "",
        metadata.manifest ? readFileSync(metadata.manifest, "utf8") : "",
      ].join("\n"),
    );
    copied.push(`${category}/${target}`);
    metadataOnly.push(`${category}/${name}@${version}: ${metadata.expression ?? "manifest"}`);
    return;
  }
  missing.push(`${category}/${name}@${version}`);
}

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
let npmOutput = "";
try {
  npmOutput = execFileSync(npmCommand, ["ls", "--omit=dev", "--all", "--parseable"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
} catch (error) {
  npmOutput = error.stdout ?? "";
}
const npmDirs = npmOutput.trim().split("\n").slice(1).filter(Boolean);
for (const dir of npmDirs) {
  const manifest = join(dir, "package.json");
  if (!existsSync(manifest)) continue;
  const pkg = JSON.parse(readFileSync(manifest, "utf8"));
  copyLicenseFiles(dir, pkg.name ?? basename(dir), pkg.version ?? "unknown", "npm", {
    expression:
      pkg.license ?? pkg.licenses?.map((entry) => entry.type).filter(Boolean).join(" OR "),
    repository: pkg.repository?.url ?? pkg.repository,
    manifest,
  });
}

const cargoOutput = execFileSync(
  "cargo",
  [
    "metadata",
    "--locked",
    "--format-version",
    "1",
    "--manifest-path",
    join(root, "src-tauri", "Cargo.toml"),
  ],
  { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
);
for (const pkg of JSON.parse(cargoOutput).packages) {
  copyLicenseFiles(
    pkg.name === "oblet" ? root : dirname(pkg.manifest_path),
    pkg.name,
    pkg.version,
    "cargo",
    {
      expression: pkg.license,
      repository: pkg.repository,
      authors: pkg.authors,
      manifest: pkg.manifest_path,
    },
  );
}

copyFileSync(join(root, "LICENSE"), join(outDir, "Oblet-GPL-3.0.txt"));
for (const file of readdirSync(join(root, "src", "styles"))) {
  if (/^theme-.+\.css$/.test(file)) {
    copyFileSync(
      join(root, "src", "styles", file),
      join(outDir, `theme-${safeName(file)}.txt`),
    );
  }
}
mkdirSync(join(outDir, "fonts"), { recursive: true });
for (const file of readdirSync(join(root, "public", "fonts", "licenses"))) {
  copyFileSync(
    join(root, "public", "fonts", "licenses", file),
    join(outDir, "fonts", file),
  );
}
copyFileSync(
  join(root, "public", "fonts", "README.md"),
  join(outDir, "fonts", "README.md"),
);

if (missing.length) {
  throw new Error(`Missing license files or documented license sections:\n${missing.join("\n")}`);
}
writeFileSync(
  join(outDir, "MANIFEST.txt"),
  [
    "Generated by .github/collect-licenses.mjs",
    `npm packages: ${npmDirs.length}`,
    `license files copied from packages: ${copied.length}`,
    "Project, theme and bundled font notices are included at the top level and in fonts/.",
    `packages with SPDX/manifest fallback: ${metadataOnly.length}`,
    "",
    ...copied,
    "",
    "SPDX/manifest fallback packages:",
    ...metadataOnly,
    "",
  ].join("\n"),
);
console.log(`Collected ${copied.length} package license files -> ${outDir}`);
