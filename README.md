# Oblet

[![CI](https://github.com/lnabc03/Oblet/actions/workflows/ci.yml/badge.svg)](https://github.com/lnabc03/Oblet/actions/workflows/ci.yml)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20%C2%B7%20Linux%20x86__64%20%C2%B7%20macOS%20arm64%20%C2%B7%20Android-0078D4)
![License](https://img.shields.io/badge/license-GPL--3.0-green)

轻量、快速的跨平台 Markdown 编辑器，支持 Windows / Linux / macOS / Android。双击 `.md` 即开即编辑，支持单窗口多标签页，不需要库（vault）、登录或联网，不收集任何数据。macOS 当前提供 ad-hoc 签名的 Apple Silicon 测试构建，具体限制见下载说明。

内置 6 款白名单复刻主题，均支持深色 / 浅色 / 跟随系统。第一原则是**序列化保真**：保存不对 Markdown 原文做侵入性修改，与 Obsidian 双向编辑同一文件无损。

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

### 编辑

- 所见即所得：标题、列表、任务列表、表格、代码块高亮与 KaTeX 公式，支持选区拖动
- Mermaid 图表：` ```mermaid ` 代码块直接渲染流程图、时序图、甘特图等 20+ 种图，配色跟随主题；设置 → 编辑器可切换 **Pele（实验）** 渲染器，默认仍为 Mermaid，带自定义 Mermaid init/config 的图继续由 Mermaid 渲染
- 笔记结构：frontmatter 键值属性栏、13 类 Obsidian 风格 Callout、`==高亮==`
- 图片：alt 与路径可编辑，加载失败分级诊断，本地绝对路径可一键转为 `assets/` 相对路径
- 检索替换：全文档高亮、循环跳转、逐个或全部替换
- 安全 HTML：常见块级与行内 HTML、表格、details/summary 及其中的 Markdown 直接渲染；原文可编辑，脚本与危险协议被阻断

### 文件与窗口

- 打开与标签：双击或拖入文件，单窗口多标签切换并缓存内容与光标位置
- 欢迎页：新建 / 打开 / 最近打开；历史文件失效时提示并自动剔除
- 文件管理：Windows 右键新建，支持重命名；目标目录不存在时自动创建
- 自动保存：500ms 防抖、原子写入，换行符跟随原文件
- 外部变更：自动重载；有未保存内容时提示，绝不静默覆盖
- 只读保护：非 UTF-8 文件只读打开，不乱码写回
- 导出：保存至 Obsidian Vault，或导出为 PDF（桌面端）
- 绿色便携：Windows ZIP 解压或单 exe 运行时设置存于 exe 同级 `data/settings.json`；Linux 默认使用 XDG 配置目录，可通过同名 `.AppImage.config` 携带设置

### Android 端

- 完整编辑器：共用渲染与序列化保真管线，适配长按菜单、选区工具栏与触屏目录
- 系统集成：`.md`「打开方式」、返回键逐级关闭弹层、沉浸式全屏、物理键盘快捷键
- 文件链路：系统文件选择器打开，新建默认落 `/sdcard/Documents`，目录不存在自动创建

### 外观

- 6 款主题 × 深浅双模，Ctrl+T 切换深浅
- 悬浮目录：进度球与层级指示条收起，悬停展开，点击跳转并跟随光标高亮
- 个性化与窄屏：字体字号、当前行底色、代码换行、自定义快捷键；窄窗口自动释放留白并精简悬浮操作

## 下载与使用

最新安装包见 [Releases](https://github.com/lnabc03/Oblet/releases)，历史变更见 [CHANGELOG](CHANGELOG.md)。日常 CI 只执行测试和编译；推送符合版本要求的 annotated tag 后，Release 工作流会在四个平台全部构建成功、资产校验通过并经 `release` environment 审批后统一发布，不产生缺少单个平台的残缺 Release。

当前工作流每次发布以下 12 个文件，`x.y.z` 代表版本号：

| 平台 | Release 文件 | 数量 |
| --- | --- | ---: |
| Windows 10 / 11 x64 | `Oblet-x.y.z-win-x64.zip`、`Oblet-x.y.z-win-x64.exe`、`Oblet-x.y.z-win-x64.sha256` | 3 |
| Linux x86_64 | `Oblet-x.y.z-linux-x86_64.AppImage`、`Oblet-x.y.z-linux-x86_64.AppImage.sha256`、`Oblet-x.y.z-linux-x86_64.tar.gz`、`Oblet-x.y.z-linux-x86_64.tar.gz.sha256` | 4 |
| macOS 11+ Apple Silicon | `Oblet-x.y.z-macOS-arm64.dmg`、`Oblet-x.y.z-macOS-arm64.zip`、`Oblet-x.y.z-macOS-arm64.sha256` | 3 |
| Android 11+ arm64 | `Oblet-x.y.z-android-arm64.apk`、`Oblet-x.y.z-android-arm64.apk.sha256` | 2 |

Windows 和 macOS 的 `.sha256` 各包含同平台两个二进制文件的校验值，Linux 和 Android 的校验文件分别对应单个包。历史 Release 可能不包含后续新增的平台资产。

### Windows

系统要求：Windows 10 / 11。

1. 下载 `Oblet-x.y.z-win-x64.zip` 并解压到任意位置，或使用单文件 `Oblet-x.y.z-win-x64.exe`
2. 可选：以管理员身份运行 `register-md.bat`，关联 `.md` 并注册右键新建；`unregister-md.bat` 用于撤销
3. 双击 `.md` 文件，或将其拖入 Oblet 窗口

首次运行若出现 SmartScreen 提示，点击「更多信息」→「仍要运行」。这是因为 exe 没有付费代码签名证书，也可自行构建验证。

### Linux（x86_64）

自 0.10.0 起提供 Linux x86_64 发行包，已在 Arch Linux rolling + niri/Wayland 完成本机验收，其他发行版和架构暂不承诺兼容。版本标签触发 CI 时，完整 AppImage、Arch 原生 tar.gz 及各自 SHA-256 会和 Windows、macOS、Android 资产一起上传到同一 Release。

1. **完整 AppImage（任意 x86_64 发行版）**：下载 `Oblet-x.y.z-linux-x86_64.AppImage`，执行 `chmod +x Oblet-x.y.z-linux-x86_64.AppImage` 后即可直接运行；无 FUSE 环境可追加 `--appimage-extract-and-run`
2. **Arch 原生 tar.gz（体积约 8MB）**：在 Arch 上安装官方源依赖 `sudo pacman -S webkit2gtk-4.1 gtk3 librsvg`，下载 `Oblet-x.y.z-linux-x86_64.tar.gz` 并解压。可直接运行 `./usr/bin/oblet`，或在解压目录执行 `./install-desktop.sh .` 安装到用户目录；复用系统 WebKitGTK 可避免 AppImage 自带的约 100MB 运行时
3. **桌面集成**：AppImage 可在仓库根目录执行 `packaging/linux/install-desktop.sh /path/to/Oblet.AppImage`；对应卸载脚本为 `packaging/linux/uninstall-desktop.sh`。原生包解压目录内也附带同名脚本，桌面集成不会删除文档和设置
4. **Portable config**：在 AppImage 同级创建 `Oblet-x.y.z-linux-x86_64.AppImage.config` 目录即可启用；原生包默认使用 XDG 设置

详细构建、适配与验收记录见 `docs/Oblet-Linux-AppImage-适配调研.md`。

### Android

系统要求：Android 11+（arm64）。

1. 下载 `Oblet-x.y.z-android-arm64.apk` 并侧载安装
2. 首次启动按引导授予「所有文件访问」权限，用于读取 `/sdcard` 上的文档
3. 从文件管理器选择 Oblet 打开 `.md`，或使用欢迎页的新建 / 打开 / 最近打开

Release 工作流优先使用仓库 secrets 中的持久化 keystore。未配置时会明确警告并回退到临时测试密钥，此时不同版本的 APK 不能直接覆盖升级，需先卸载旧版；文档内容不受影响。正式签名配置见 `docs/release.md`。

### macOS（Apple Silicon 测试构建）

系统要求：macOS 11+（Apple Silicon）。当前 Release 工作流会与其他平台一同生成 `Oblet-x.y.z-macOS-arm64.dmg`、ZIP 和 SHA-256；缺少任一预期资产或校验失败都会阻止发布。当前使用 ad-hoc 签名，未做 Developer ID 签名和 Apple 公证，仅用于开发测试。

在 Apple Silicon Mac 上运行 `npm ci`，再运行
`npm run tauri build -- --target aarch64-apple-darwin --bundles app`。
应用位于 `src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Oblet.app`。
本地构建使用 ad-hoc 签名，适用于开发和测试。设置保存在
`~/Library/Application Support/com.oblet.app/data/settings.json`。

## 自行构建

```bash
npm ci
npm run tauri dev     # 桌面开发模式（热重载）
npm run tauri build   # 按当前平台构建桌面包
npm run tauri build -- --bundles appimage   # Linux x86_64 AppImage
packaging/linux/pack-native.sh              # Linux x86_64 Arch 原生 tar.gz
```

生产构建会自动生成 npm、Cargo、主题和字体许可到未跟踪的 `public/licenses/`。日常提交前至少运行：

```bash
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Android 端（需要 Android SDK + NDK 27.2.12479018，详见 `docs/android-dev-setup.md`）：

```bash
npm run tauri android dev                          # 模拟器/真机热重载
npm run tauri android build -- --apk --target aarch64   # 产出 arm64 APK
```

需要 Node.js 24（与 CI 一致）及 Rust 工具链，Tauri 2 前置条件见官方文档。

## 快捷键（桌面端）

| 功能 | macOS | Windows / Linux |
| --- | --- | --- |
| 保存 | Cmd+S | Ctrl+S |
| 导出 PDF | Cmd+P | Ctrl+P |
| 保存至 Vault | Cmd+Shift+S | Ctrl+O |
| 检索 / 替换 | Cmd+F | Ctrl+F |
| 设置 | Cmd+, | Ctrl+/ |
| 选中当前行 | Ctrl+D | Ctrl+D |
| 切换深浅模式 | Ctrl+T | Ctrl+T |
| 删除线 | Ctrl+K | Ctrl+K |
| 窗口置顶 | Cmd+Shift+P | Alt+P |
| 上一个 / 下一个标签页 | Cmd+Shift+[ / ] | Alt+Left / Right |
| 加粗 / 斜体 | Cmd+B / Cmd+I | Ctrl+B / Ctrl+I |
| 行内代码 | Cmd+\` | Ctrl+\` |
| 高亮 | Cmd+Shift+H | Ctrl+H |
| Callout 包裹 | Cmd+Option+A | Alt+A |
| 一至六级标题 | Cmd+1–6 | Alt+1–6 |

除标题组合外，其余组合均可在设置中自定义：点击组合键后按新键位，Esc 取消，双击恢复默认。

## 许可与致谢

- Oblet 源码以 [GPL-3.0](LICENSE) 发布（Copyright © 2026 弋鹓 | lnabc03）：因包含 GPL-3.0 许可的 AnuPpuccin 衍生样式，整体按 GPL-3.0 授权
- 内置主题（白名单复刻，均保留版权头与出处声明）：
  - [AnuPpuccin](https://github.com/AnubisNekhet/AnuPpuccin)，GPL-3.0，作者 AnubisNekhet
  - [Minimal](https://github.com/kepano/obsidian-minimal)，MIT，作者 Steph Ango (@kepano)
  - [Things](https://github.com/colineckert/obsidian-things)，MIT，作者 @colineckert
  - [GitHub Theme](https://github.com/krios2146/obsidian-github)，MIT，作者 @krios2146
  - [Atom](https://github.com/kognise/obsidian-atom)，MIT，作者 kognise
  - [Obsidian Nord](https://github.com/insanum/obsidian_nord)，MIT，作者 insanum
- 悬浮目录外观参考自 Obsidian 插件 [Next TOC](https://github.com/Raven-Pensieve/obsidian-next-toc)（GPL-3.0），作者 RavenHogWarts
- 构建于 [Milkdown](https://milkdown.dev/)、[CodeMirror](https://codemirror.net/)、[KaTeX](https://katex.org/)、[Tauri](https://tauri.app/) 之上
- `npm run licenses` 生成 npm、Cargo、主题和字体许可清单；生产构建将其纳入应用资源，ZIP 和原生 tar 包另附带可直接读取的 `licenses/` 目录
- 开发与贡献流程见 [CONTRIBUTING](CONTRIBUTING.md)，发版规则见 `docs/release.md`

作者：弋鹓 | [lnabc03](https://github.com/lnabc03)
