// 出口审计：zip 内容完整性校验（随审随用；任一检查 FAIL 即退出码 1，可作发布硬闸门）
// 用法: node .github/audit-zip.mjs [zip 路径]（缺省按 tauri.conf.json 版本号定位）
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { countFiles } from "./count-files.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const version = JSON.parse(
  readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8")
).version;
const zipPath =
  process.argv[2] ?? join(root, "release", `Oblet-${version}-win-x64.zip`);
if (!existsSync(zipPath)) {
  console.error("zip 不存在:", zipPath);
  process.exit(1);
}

let failed = false;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` : ${detail}` : ""}`);
  if (!ok) failed = true;
};

const tmp = mkdtempSync(join(tmpdir(), "oblet-audit-"));
// 直接调用 .NET 的两参数解压 API：Expand-Archive 在部分 Windows PowerShell
// 环境会误绑三参数重载并抛 MethodCountCouldNotFindBest（v0.9.4 发版实踩）。
// 路径经环境变量传入，避免 shell 引号拼接与中文路径转义问题。
const extract = spawnSync(
  "powershell.exe",
  [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:OBLET_AUDIT_ZIP, $env:OBLET_AUDIT_TMP)",
  ],
  {
    env: {
      ...process.env,
      OBLET_AUDIT_ZIP: zipPath,
      OBLET_AUDIT_TMP: tmp,
    },
    encoding: "utf8",
  }
);
if (extract.status !== 0) {
  const detail = (extract.stderr || extract.stdout || extract.error?.message || "")
    .trim();
  console.error("zip 解压失败:", detail);
  rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
}
const md5 = (p) => createHash("md5").update(readFileSync(p)).digest("hex");
const zipExe = md5(join(tmp, "oblet.exe"));
const buildExe = md5(join(root, "src-tauri", "target", "release", "oblet.exe"));
check("zip 内 exe 即当前构建产物", zipExe === buildExe, zipExe);
const licCount = countFiles(join(tmp, "licenses"));
check("licenses 份数 >= 200", licCount >= 200, String(licCount));
check(
  "bat 脚本齐全",
  ["register-md.bat", "unregister-md.bat"].every((f) => existsSync(join(tmp, f)))
);
// md.ico 已内嵌进 exe（lib.rs include_bytes!），不再作为独立文件分发
// register-md.bat 有 DefaultIcon fallback 到 exe 本身

// 绿色包不得夹带本机个人设置——曾因 release/Oblet/data 残留把私人字体/键位
// 覆盖/auto_save=false 打进 zip；data/ 由运行时自建，打包不带（查整个目录，
// 不限 settings.json 单文件；现由 pack-zip.mjs 干净暂存根治）
check("个人设置泄漏（data/ 目录）", !existsSync(join(tmp, "data")));
rmSync(tmp, { recursive: true, force: true });

process.exit(failed ? 1 : 0);
