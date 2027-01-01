# Oblet

[![CI](https://github.com/lnabc03/Oblet/actions/workflows/ci.yml/badge.svg)](https://github.com/lnabc03/Oblet/actions/workflows/ci.yml)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20%C2%B7%20Linux%20x86__64%20%C2%B7%20macOS%20arm64%20%C2%B7%20Android-0078D4)
![License](https://img.shields.io/badge/license-GPL--3.0-green)

轻量、快速的跨平台 Markdown 编辑器，支持 Windows / Linux / macOS / Android。双击 `.md` 即开即编辑，支持单窗口多标签页，无需库、登录或联网，不收集数据。macOS 当前为 ad-hoc 签名的 Apple Silicon 测试构建。

内置 6 款白名单复刻主题，支持深色、浅色和跟随系统。第一原则是**序列化保真**：保存不侵入 Markdown 原文，可与 Obsidian 双向编辑同一文件。

## 主题

每张截图左半为深色模式，右半为浅色模式。

| AnuPpuccin | Minimal |
| --- | --- |
| ![AnuPpuccin](https://picgo-rainote.oss-cn-guangzhou.aliyuncs.com/obsidian/20261105162344155.png) | ![Minimal](https://picgo-rainote.oss-cn-guangzhou.aliyuncs.com/obsidian/20261105162513552.png) |
| **Things** | **GitHub** |
| ![Things](https://picgo-rainote.oss-cn-guangzhou.aliyuncs.com/obsidian/20261105162550038.png) | ![GitHub](https://picgo-rainote.oss-cn-guangzhou.aliyuncs.com/obsidian/20261105162447859.png) |
| **Atom** | **Nord** |
| ![Atom](https://picgo-rainote.oss-cn-guangzhou.aliyuncs.com/obsidian/20261105162418619.png) | ![Nord](https://picgo-rainote.oss-cn-guangzhou.aliyuncs.com/obsidian/20261105162529844.png) |

## 特性

- **编辑**：常见 Markdown、表格、代码高亮、KaTeX、frontmatter、Callout、高亮和检索替换。
- **图表**：Mermaid 代码块直接渲染，配色跟随主题，可选 Pele 实验渲染器。
- **HTML 与图片**：安全 HTML、details/summary、图片路径编辑及 `assets/` 相对化，阻断脚本和危险协议。
- **文件**：双击或拖入打开，多标签、最近文件、重命名、桌面 PDF 导出和 Obsidian Vault 导出。
- **数据保护**：500ms 防抖原子保存，保留换行符，外部修改冲突提示，非 UTF-8 文件只读。
- **平台集成**：Windows 文件关联与右键新建，macOS Finder 打开，Android 系统选择器、触屏菜单和返回键。
- **外观**：悬浮目录、字体字号、代码换行、自定义快捷键及窄屏适配。

## 下载与使用

安装包见 [Releases](https://github.com/lnabc03/Oblet/releases)，变更见 [CHANGELOG](CHANGELOG.md)。当前 tag 工作流在四个平台全部成功并经人工审批后统一发布，日常 CI 不创建 Release。

每次发布 7 个安装包，`x.y.z` 代表版本号：

| 平台 | Release 文件 | 数量 |
| --- | --- | ---: |
| Windows 10 / 11 x64 | `Oblet-x.y.z-win-x64.zip`、`Oblet-x.y.z-win-x64.exe` | 2 |
| Linux x86_64 | `Oblet-x.y.z-linux-x86_64.AppImage`、`Oblet-x.y.z-linux-x86_64.tar.gz` | 2 |
| macOS 11+ Apple Silicon | `Oblet-x.y.z-macOS-arm64.dmg`、`Oblet-x.y.z-macOS-arm64.zip` | 2 |
| Android 11+ arm64 | `Oblet-x.y.z-android-arm64.apk` | 1 |

- **Windows**：解压 ZIP 或直接运行 EXE。ZIP 内的 `register-md.bat` 可配置文件关联。当前未使用付费代码签名，可能出现 SmartScreen 提示。
- **Linux**：AppImage 添加执行权限后运行，原生 tar.gz 的依赖和安装见[随包说明](packaging/linux/NATIVE-README.md)。已在 Arch Linux + niri/Wayland 验收，其他发行版和架构暂不承诺兼容。AppImage 支持同名 `.config` 便携配置目录。
- **macOS**：仅 Apple Silicon，ad-hoc 签名，未做 Developer ID 签名或 Apple 公证，仅用于开发测试。
- **Android**：侧载 APK 并按引导授予文件访问权限。正式签名及临时测试密钥的升级限制见[发版与签名](docs/release.md)。

历史 Release 可能包含旧校验文件，或缺少后续新增的平台资产。

## 自行构建

需要 Node.js 24、Rust 1.101.0 和对应平台的 Tauri 2 依赖。

```bash
npm ci
npm run tauri dev
npm run tauri build
```

Android 需要 JDK 21、SDK 和 NDK 27.2.12479018，详见[环境指引](docs/android-dev-setup.md)：

```bash
npm run tauri android dev
npm run tauri android build -- --apk --target aarch64
```

测试和提交前检查见 [CONTRIBUTING](CONTRIBUTING.md)。生产构建会自动收集 npm、Cargo、主题和字体许可。

## 快捷键（桌面端）

| 功能 | macOS | Windows / Linux |
| --- | --- | --- |
| 保存 | Cmd+S | Ctrl+S |
| 导出 PDF | Cmd+P | Ctrl+P |
| 保存至 Vault | Cmd+Shift+S | Ctrl+O |
| 检索 / 替换 | Cmd+F | Ctrl+F |
| 设置 | Cmd+, | Ctrl+/ |
| 切换深浅模式 | Ctrl+T | Ctrl+T |
| 加粗 / 斜体 | Cmd+B / Cmd+I | Ctrl+B / Ctrl+I |
| 标签切换 | Cmd+Shift+[ / ] | Alt+Left / Right |

其余组合可在设置中查看和自定义，标题组合除外。

## 许可与致谢

- 源码以 [GPL-3.0](LICENSE) 发布，包含 AnuPpuccin 衍生样式。Copyright © 2026 弋鹓 | lnabc03。
- 内置 [AnuPpuccin](https://github.com/AnubisNekhet/AnuPpuccin)（GPL-3.0），以及 MIT 许可的 [Minimal](https://github.com/kepano/obsidian-minimal)、[Things](https://github.com/colineckert/obsidian-things)、[GitHub Theme](https://github.com/krios2146/obsidian-github)、[Atom](https://github.com/kognise/obsidian-atom) 和 [Obsidian Nord](https://github.com/insanum/obsidian_nord)。版权归属见各项目及随包许可。
- 悬浮目录参考 [Next TOC](https://github.com/Raven-Pensieve/obsidian-next-toc)。构建于 [Milkdown](https://milkdown.dev/)、[CodeMirror](https://codemirror.net/)、[KaTeX](https://katex.org/) 和 [Tauri](https://tauri.app/) 之上。
- `npm run licenses` 生成完整许可清单。开发见 [CONTRIBUTING](CONTRIBUTING.md)，发版见 [docs/release.md](docs/release.md)，安全报告见 [SECURITY](SECURITY.md)。

作者：弋鹓 | [lnabc03](https://github.com/lnabc03)
