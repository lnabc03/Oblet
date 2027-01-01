# 贡献指南

## 开发原则

1. 先保护序列化保真和文件数据，再考虑新功能。
2. 小步修改、独立提交，不做无行为收益的整仓格式化或大规模重写。
3. 跨平台共享逻辑优先做成可单测的纯函数，平台能力通过 Rust `cfg` 或平台模块隔离。
4. 新增 bug 修复必须带回归测试。CI 编译通过不等于真机验收通过。

## 环境

- Node.js 24，仓库 `.nvmrc` 可用于 fnm/nvm。
- Rust 1.101.0，`rust-toolchain.toml` 会固定 rustfmt 和 Clippy。
- 各桌面平台的 Tauri 2 系统依赖。
- Android：JDK 21、Android SDK、NDK 27.2.12479018。

```bash
npm ci
npm run tauri dev
```

## 提交前检查

```bash
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm audit --audit-level=high
bash -n packaging/linux/*.sh
```

不要直接运行 `npm audit fix`。先确认修复是否牵连 Milkdown/Crepe，再定向更新并运行编辑器、公式和 Mermaid 回归。

生产构建会自动生成 `public/licenses/`。该目录、`dist/`、`release/` 和 Rust `target/` 都不应提交。

## 重点测试要求

- `frontmatter.ts`、HTML 或序列化改动：全部 round-trip、HTML 集成和 XSS 测试必须通过。
- 路径改动：覆盖 Windows 盘符/UNC、POSIX 反斜杠、中文和空格、Android 伪路径与相对输入。
- 文件保存：覆盖 LF/CRLF、只读、非 UTF-8、并发保存、外部修改和监听失败。
- Release 配置：`node .github/preflight-release.mjs` 与全部 Release 测试必须通过。
- GitHub Actions：只使用固定到 40 位提交 SHA 的第三方 Action，并通过 Dependabot 更新。

## 平台验收矩阵

涉及窗口、文件入口、打印、签名或原生集成时，至少检查受影响平台：

| 平台 | 必测路径 |
| --- | --- |
| Windows | 双击/拖入打开、单实例、保存、重命名、外部修改、PDF、ZIP 与单 exe |
| Linux | AppImage 和原生包启动、中文路径、桌面入口、XDG 设置、外部修改 |
| macOS | Finder 冷/热打开、中文和空格路径、标签、原生 PDF、Vibrancy、codesign |
| Android | SAF 打开、新建目录伪路径、分享/打开方式、返回键、触屏菜单、APK 覆盖安装 |

## 提交与 PR

- 代码、CI 和依赖修改从最新 `main` 创建功能分支。
- 纯文档修订可直接提交 `main`，仍须运行相关测试和本地链接检查。
- 提交信息使用简洁祈使语义，例如 `fix: preserve Android directory aliases`。
- PR 应说明行为变化、受影响平台、测试证据和未覆盖的真机范围。
- 等 CI 全绿后再合并。不要为了消除警告删除实际用于 release 的依赖或绕过测试。
- `main` 的变更同步更新 `CHANGELOG.md` 的 `Unreleased`，不要修改已发布版本历史。

## 发版权限

普通贡献和 CI 成功不会自动获得发版许可。打 tag 前必须完成 `docs/release.md` 的人工验收，并得到仓库维护者最终确认。
