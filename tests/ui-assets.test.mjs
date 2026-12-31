import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const text = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const sha256 = (path) =>
  createHash("sha256")
    .update(readFileSync(new URL(`../${path}`, import.meta.url)))
    .digest("hex");

test("bundled WebView fonts and OFL licenses retain audited bytes", () => {
  assert.equal(
    sha256("public/fonts/LXGWZhenKaiGB-Regular.ttf"),
    "40876902a7ce25268ab710ad8fe6e2b63bc002aa4b68d22fd45fc1243726ced5",
  );
  assert.equal(
    sha256("public/fonts/JetBrainsMonoNLNerdFontMono-Regular.ttf"),
    "602e490988d13d224808d6febbef3d8fec3c8abfd2d5549007697d902aead662",
  );
  assert.match(text("public/fonts/licenses/LXGWZhenKaiGB-OFL.txt"), /SIL OPEN FONT LICENSE/);
  assert.match(text("public/fonts/licenses/JetBrainsMono-OFL.txt"), /SIL OPEN FONT LICENSE/);
});

test("font faces are local resources and do not request network fonts", () => {
  const css = text("src/styles/fonts.css");
  assert.match(css, /url\("\/fonts\/LXGWZhenKaiGB-Regular\.ttf"\)/);
  assert.match(css, /url\("\/fonts\/JetBrainsMonoNLNerdFontMono-Regular\.ttf"\)/);
  assert.doesNotMatch(css, /https?:\/\//);
});

test("font license documents are copied into native application bundles", () => {
  const config = JSON.parse(text("src-tauri/tauri.conf.json"));
  assert.equal(
    config.bundle.resources["../public/fonts/README.md"],
    "licenses/fonts/README.md",
  );
  assert.equal(
    config.bundle.resources["../public/fonts/licenses/*.txt"],
    "licenses/fonts/",
  );
});

test("WebView CSP blocks plugins and frames while retaining required local capabilities", () => {
  const config = JSON.parse(text("src-tauri/tauri.conf.json"));
  const csp = config.app.security.csp;
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-src 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
});

test("TOC behavior and print hiding remain wired", () => {
  const setup = text("src/editor/setup.ts");
  const toc = text("src/editor/toc.ts");
  const baseCss = text("src/styles/obsidian-base.css");
  const settings = text("src/settings/ui.ts");

  assert.match(setup, /\.use\(tocPlugin\)/);
  assert.match(toc, /new PluginKey\("oblet-toc"\)/);
  assert.match(toc, /scrollIntoView\(\{ block: "start" \}\)/);
  assert.match(toc, /view\.state\.doc !== prevState\.doc/);
  assert.match(settings, /data-check="toc"/);
  assert.match(baseCss, /@media print[\s\S]*\.ob-toc,[\s\S]*display: none !important;/);
});

test("Vibrancy keeps transparent CSS scoped behind its body class", () => {
  const css = text("src/styles/obsidian-base.css");
  const typography = text("src/settings/typography.ts");
  const printing = text("src/editor/print.ts");
  const nativeWindow = text("src-tauri/src/lib.rs");
  const nativeCommands = text("src-tauri/src/commands.rs");
  assert.match(css, /html:has\(body\.ob-vibrancy\)[\s\S]*background: transparent/);
  assert.match(
    css,
    /body\.ob-vibrancy\s*\{[\s\S]*rgba\(var\(--ctp-base,[^)]+\), 0\.72\)/,
  );
  assert.match(typography, /effectiveWindowEffect/);
  assert.match(typography, /classList\.remove\("ob-vibrancy"\)/);
  assert.match(nativeWindow, /\.theme\(Some\(tauri::Theme::Dark\)\)/);
  assert.match(nativeCommands, /NSVisualEffectMaterial::HudWindow/);
  assert.match(
    printing,
    /effect: platform\.windowEffectKey,[\s\S]*\.catch\(\(\) => \{[\s\S]*classList\.remove\("ob-vibrancy"\)/,
  );
});

test("PDF export uses the native macOS WebView print entry", () => {
  const printing = text("src/editor/print.ts");
  const css = text("src/styles/obsidian-base.css");
  const nativeCommands = text("src-tauri/src/commands.rs");
  const nativeWindow = text("src-tauri/src/lib.rs");
  assert.match(printing, /invoke\("print_window"\)/);
  assert.match(printing, /primeLazyCodeBlocksForPrint/);
  assert.match(printing, /snapshotDocumentForPrint/);
  assert.match(printing, /querySelectorAll<HTMLElement>\("\.milkdown-code-block"\)/);
  assert.match(printing, /querySelector\("\.milkdown-code-block-placeholder"\)/);
  assert.match(nativeCommands, /pub fn print_window[\s\S]*window\.print\(\)/);
  assert.match(nativeWindow, /commands::print_window/);
  assert.match(css, /@media print[\s\S]*\.milkdown-toolbar[\s\S]*display: none !important/);
  assert.match(css, /@media print[\s\S]*\.milkdown-code-block \.copy-button/);
  assert.match(css, /@media print[\s\S]*\.milkdown-image-block \.operation/);
  assert.match(css, /@media print[\s\S]*\.milkdown-block-handle/);
  assert.match(css, /@media print[\s\S]*\.ProseMirror\.ob-print-document-snapshot/);
});

test("native file drops import images instead of leaving blob URLs", () => {
  const setup = text("src/editor/setup.ts");
  const nativeCommands = text("src-tauri/src/commands/images.rs");
  const nativeWindow = text("src-tauri/src/lib.rs");
  assert.match(setup, /onDragDropEvent[\s\S]*IMAGE_FILE_RE/);
  assert.match(setup, /invoke<string>\("import_image_asset", \{ sourcePath \}\)/);
  assert.match(setup, /schema\.nodes\["image-block"\]/);
  assert.match(setup, /replaceWith\(insertAt, insertAt, Fragment\.fromArray\(nodes\)\)/);
  assert.match(nativeCommands, /pub fn import_image_asset/);
  assert.match(nativeCommands, /write_image_asset\(Path::new\(&markdown\), name, &data\)/);
  assert.match(nativeWindow, /commands::images::import_image_asset/);
});
