# Oblet Linux AppImage 适配调研（本机优先）

> 状态：v0.10.0 实施与验收记录。后续 CI、许可和发版规则以 `Oblet-技术设计文档.md`、`release.md` 为准。

> 调研日期：2026-12-19
> 代码基线：`main@842a0ad`（调研时 Oblet v0.9.4），Linux 首发版本 v0.10.0
> 首版验收环境：Arch Linux rolling、x86_64、niri、Wayland
> 范围：首版只要求在本机构建、运行并通过功能与外观验收。多发行版、旧系统和 ARM 仅保留为后续路线；发行形态为完整 AppImage 和复用系统 WebKitGTK 的 Arch 原生 tar.gz。
> 实施状态：Linux AppImage、Arch 原生 tar.gz 的打包和本机验收已完成；实测记录见第 13 节。

## 1. 结论

### 1.1 推荐路线

继续使用现有 **Tauri 2 + Rust + Milkdown/Crepe**，由 Tauri CLI 直接构建 AppImage。不要为首版迁移 Electron，也不要引入另一套 Chromium/CEF 运行时。

理由：

1. 当前 Rust 代码已在本机通过 `cargo check --all-targets`，不存在必须先重写后端才能解决的 Linux 编译阻断。
2. 编辑器、主题、图片处理、Mermaid、KaTeX、HTML 清洗和序列化保真逻辑主要是共享前端代码，可原样复用。
3. Tauri 2 官方支持直接生成 AppImage，现有 `tauri.conf.json` 已具备产品名、版本、图标和前端构建配置。
4. 首版真正确定的代码级启动阻断是设置文件位置：AppImage 挂载目录只读，而当前实现会写程序同级的 `data/settings.json`。
5. 本机 WebKitGTK 2.54.5 很新，现有 `color-mix()`、`:has()` 等 CSS 特性有较高概率可直接工作，不需要为旧 WebKitGTK 先做大规模降级。

### 1.2 首版完成定义

首版只有同时满足以下条件才算完成：

- 本机成功生成 x86_64 AppImage，直接执行 AppImage 能进入欢迎页和编辑器。
- 设置能保存并在重启后恢复，不能写入 AppImage 挂载目录。
- 现有编辑、文件、标签页、图片、Mermaid、KaTeX、PDF 导出和主题功能按第 13 节的收窄范围完成实测。
- 6 套主题的深色、浅色模式均完成本机截图对照，字体回退经人工确认。
- 无参数启动、带 `.md` 路径启动、已运行实例再次打开文件均正常。
- 至少验证一次真正的 AppImage，而不是只验证 `tauri dev` 或 release 裸二进制。

### 1.3 首版明确不做

- 不承诺 Ubuntu、Debian、Fedora、openSUSE 等其他发行版可运行。
- 不做 ARM64、32 位或 musl 版本。
- 不为旧 WebKitGTK 增加完整 CSS/JS 降级层。
- 不实现自动更新。当前产品本就没有此功能，不是 Linux 功能回退。
- 不追求 Mica 的 Linux 等价物。该效果在当前 Windows 前端中也已停用。
- 不承诺所有文件管理器都有统一的“右键新建 Markdown”入口。niri 是 Wayland 合成器，不是桌面环境，文件管理器集成没有统一接口。

## 2. 证据等级与当前验证状态

本文使用三种表述，实施时不应混淆：

- **源码事实**：直接由当前仓库代码得出。
- **本机探测**：在本机执行命令得到的结果。
- **待实测**：必须在生成并运行 AppImage 后确认，不能由编译成功代替。

已执行：

| 检查 | 结果 |
| --- | --- |
| `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` | 通过，只有 debug 配置未使用 `tauri-plugin-single-instance` 的既有警告 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 通过，7 个单元测试全部成功 |
| 本机系统与库探测 | Arch、x86_64、niri/Wayland、WebKitGTK 2.54.5、GTK 3.24.52、FUSE2 已安装 |
| 字体匹配 | `JetBrainsMonoNL NF` 精确存在；桌面中文默认链已加入 `Noto Serif CJK SC`，等宽链加入 `monospace` 兜底 |
| AppImage 构建 | 通过，已生成 x86_64 正式产物 |
| AppImage GUI 验收 | 通过第 13 节所列本机功能、外观、桌面集成和卸载恢复项目 |

注意：旧文档 `docs/Oblet-macOS-适配指南.md` 基于 v0.3.0，其中的版本号和部分平台结论已过时，不能直接照搬到本次实现。本文第 5 节列出了两个重要修正。

## 3. 本机环境与构建缺口

### 3.1 已具备

| 项目 | 本机结果 | 首版判断 |
| --- | --- | --- |
| OS | Arch Linux rolling | 目标环境 |
| 架构 | x86_64 | 构建一个架构即可 |
| 会话 | `XDG_SESSION_TYPE=wayland` | 必须测 Wayland 窗口与拖放 |
| 合成器 | `XDG_CURRENT_DESKTOP=niri` | 不测 GNOME/KDE 专属行为 |
| Rust | 1.100.1 | 满足当前依赖 |
| WebKitGTK | 2.54.5 | 首版前端基线 |
| GTK | 3.24.52 | 满足 Tauri 2 wry 路线 |
| FUSE | `fuse2 2.9.9`，`fusermount` 可用 | 可直接运行 AppImage |
| `xdg-open`、`xdg-mime` | 已安装 | 可验证外链和文件关联 |
| `desktop-file-validate` | 已安装 | 可校验桌面入口 |
| 图标 | 现有 32、128、256 PNG 等 | 可复用 |

### 3.2 本次已补齐的开发环境

| 项目 | 配置结果 | 验证方式 |
| --- | --- | --- |
| Node.js | 26.15.1 LTS（Lithium），npm 11.21.3 | 新 fish 会话中 `node --version`、`npm --version` 通过 |
| fnm | 1.39.0，Node 26.15.1 已设为 `lts-latest` 和默认版本 | `fnm ls` 通过 |
| fish 集成 | `~/.config/fish/conf.d/fnm.fish` | 新会话可直接找到 Node，无需手工设 PATH |
| patchelf | 0.19.3 | `patchelf --version` 通过 |
| 其余依赖 | base-devel、pkgconf、gcc-libs、WebKitGTK、GTK3、librsvg、FUSE2、libappindicator、xdg-utils 已具备 | pacman 与 `pkg-config` 检查通过 |

Node 通过 pacman 安装的 fnm 管理。以后在 fish 中执行 `fnm install --lts --use` 安装最新 LTS，再执行 `fnm default (fnm current)` 更新默认版本。CI 继续固定 Node 24 与本机使用最新 LTS 不冲突，但发版前应保证两边构建都通过。

### 3.3 建议的本机构建命令

```bash
# Node.js 与 patchelf 已安装，在仓库根目录执行
npm ci
npm run build
npm run tauri build -- --bundles appimage
```

`tauri.conf.json` 的 `beforeBuildCommand` 已包含 `npm run build`，实施时也可只保留最后一条完整构建命令。当前安全 HTML 白名单不包含音频和视频，首版保持 `bundleMediaFramework=false`，无需额外打包 GStreamer。

默认产物目录：

```text
src-tauri/target/release/bundle/appimage/
```

建议发布名称：

```text
Oblet-0.10.0-linux-x86_64.AppImage
```

Tauri 默认名称中的 `amd64` 与发布名称中的 `x86_64` 是同一架构。重命名后保留可执行权限：

```bash
chmod +x Oblet-0.10.0-linux-x86_64.AppImage
./Oblet-0.10.0-linux-x86_64.AppImage
```

不需要 root，不需要安装到 `/usr`，也不要用 `sudo` 运行编辑器。

## 4. 技术方案：AppImage 能解决什么，不能解决什么

AppImage type 2 由运行时和 SquashFS 组成。运行时通常通过 FUSE 把内容挂载到临时目录，再执行其中的 `AppRun`。该挂载内容是只读的。

对 Oblet 的含义：

| 能力 | AppImage 是否直接提供 | Oblet 需要做什么 |
| --- | --- | --- |
| 单文件分发 | 是 | 构建并重命名产物 |
| 前端、Rust 二进制和依赖组包 | 是 | 使用 Tauri bundler，检查最终包 |
| 设置文件可写 | 否 | 改到 XDG 配置目录或 AppImage portable config |
| 应用菜单图标 | 不一定 | 安装用户级 `.desktop` 和图标，或借助 AppImageLauncher |
| 双击 `.md` 打开 | 不一定 | `.desktop`、MIME 关联和 `%F` 参数共同完成 |
| 文件管理器右键新建 | 否 | 按文件管理器单独实现，首版可保留欢迎页和 `--new` 入口 |
| 所有发行版兼容 | 否 | 首版只验证本机 Arch |
| 统一浏览器内核 | 已包含（AppImage）；原生包用系统库 | AppImage 自带 WebKitGTK/GTK 运行时；Arch 原生包直接使用系统的 `webkit2gtk-4.1` |
| 统一字体栅格化效果 | 否 | FreeType 与 Windows DirectWrite 的观感不会完全一致 |

本机已有 FUSE2，因此首版以直接挂载运行为主。发布说明仍可附上无 FUSE 时的官方回退：

```bash
./Oblet-0.10.0-linux-x86_64.AppImage --appimage-extract-and-run
```

这属于启动回退，不应替代正常的 FUSE 路径验收。

## 5. 源码适配审计

以下保留实施前的审计过程和建议，便于理解改动原因；最终落地与实测状态以第 13 节为准。

### 5.1 P0：设置目录必须迁移

涉及：

- `src-tauri/src/settings.rs:81-98`
- `src-tauri/src/lib.rs:30-48`

当前桌面实现从 `current_exe()` 的同级目录读写 `data/settings.json`。开发时二进制位于 `target/`，通常可写，所以问题容易在开发模式中被掩盖。AppImage 中程序位于临时只读挂载目录，首次 `get_settings` 就会尝试创建默认值，可能使 `initTypography()` 失败并进入前端的“启动失败”页。

`read_allow_multi_window()` 又独立实现了一次相同路径规则，只改 `settings.rs` 会导致多窗口逻辑与设置读写不一致。

推荐设计：

```rust
#[cfg(target_os = "linux")]
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path()
        .app_config_dir()
        .map_err(|e| e.to_string())
}
```

在本机通常得到：

```text
$XDG_CONFIG_HOME/com.oblet.app/settings.json
```

若未设置 `XDG_CONFIG_HOME`，通常为：

```text
~/.config/com.oblet.app/settings.json
```

实施要求：

1. Windows 保留现有便携目录行为，避免影响老用户。
2. Linux 统一使用 `app_config_dir()`，不要分别硬编码 `~/.config`。
3. `read_allow_multi_window()` 与设置模块共用同一配置来源，不保留第二份路径拼接和字符串搜索逻辑。
4. 首次运行、配置目录不存在、配置损坏、磁盘只读等情况要有明确行为。
5. 用隔离的 `XDG_CONFIG_HOME` 做自动测试，不读取或改写开发者真实配置。

#### 保留便携能力

AppImage 官方支持 portable mode。如果 AppImage 同名旁存在 `<文件名>.config` 目录，运行时会把它设置为 `XDG_CONFIG_HOME`。使用 `app_config_dir()` 后，Oblet 无需再发明一套便携目录协议：

```bash
mkdir Oblet-0.10.0-linux-x86_64.AppImage.config
./Oblet-0.10.0-linux-x86_64.AppImage
```

设置将位于该目录下的 `com.oblet.app/settings.json`。默认仍使用 XDG 配置目录，用户显式创建该目录时才进入便携模式。

### 5.2 P1：窗口效果在 Linux 是运行时不支持，不是编译阻断

涉及：`src-tauri/src/commands.rs:298-323`。

初步静态审计容易认为 `apply_mica`、`clear_mica` 和 `clear_acrylic` 会使 Linux 编译失败。实际本机 `cargo check --all-targets` 已通过。`window-vibrancy 0.8.1` 为这些函数提供了非 Windows 分支，调用时返回 `Error::UnsupportedPlatform`。

当前前端已停止应用 Mica，所以首版不会因此失去一个仍在使用的功能。仍建议做防御性隔离：

- Windows 分支保留 Mica 清理逻辑。
- Linux 分支直接 `Ok(())`，不调用不支持的 API。
- 不为了保留外观而在首版默认启用实验性 KDE blur。
- 不在 Linux 设置页重新暴露材质选项。

### 5.3 P1：透明窗口应在 Linux 首版关闭

涉及：`src-tauri/src/lib.rs:110-118`、`264-273`。

两个建窗路径都设置了 `.transparent(true)`。透明效果依赖合成器、WebKitGTK 和显卡驱动组合，而当前 CSS 已是不透明背景，Mica 又处于停用状态，透明窗口没有实际视觉收益。

建议首版：

- Linux 使用不透明原生窗口。
- Windows 行为不变。
- 保留 `visible(false)`、前端双 rAF 后 `show()` 和 3 秒兜底，避免把首帧时序改动与平台适配混在一起。
- 若后续恢复材质效果，再单独评估透明窗口，不在首版同时引入两个变量。

### 5.4 P1：本机字体可以低改动处理

涉及：`src/settings/typography.ts:87-94`、`src/settings/ui.ts:83-90`、`src/styles/obsidian-base.css:7-12`。

本机实测：

| 配置名 | 匹配结果 | 结论 |
| --- | --- | --- |
| `华文中宋` | Noto Sans CJK SC | 字形由宋体意图变成黑体，视觉差异明显 |
| `JetBrainsMonoNL NF` | JetBrainsMonoNL Nerd Font / JetBrainsMonoNL NF | 本机精确存在，不需替换 |
| `Noto Serif CJK SC` | 精确存在 | 可作为本机中文宋体回退 |

首版推荐把桌面默认中文字体链写为：

```text
华文中宋, Noto Serif CJK SC, serif
```

这样 Windows 上存在华文中宋时仍优先使用原字体，本机则落到已安装的 Noto Serif CJK SC。界面字体和正文字体使用同一策略，等宽字体保持现状并补通用 `monospace` 兜底。

这不是像素级一致。即使字体文件相同，WebKitGTK/FreeType 与 WebView2/DirectWrite 的排版和抗锯齿也会不同。首版以“保留字体风格、字号层级和布局不漂移”为目标，以截图验收为准。

首版无需打包字体。若以后要求跨机器完全一致，再评估字体再分发许可，并通过 `@font-face` 携带完整字体。不能只对界面文案做子集，因为编辑器需要显示用户文档中的任意字符。

### 5.5 P1：文件关联需要打包配置和桌面安装两部分

涉及：`src-tauri/tauri.conf.json`、`src-tauri/src/lib.rs:137-167`。

Tauri 的 `bundle.fileAssociations` 可以把 MIME 类型写入生成的 `.desktop`。建议 Linux 专属配置声明：

```json
{
  "bundle": {
    "targets": ["appimage"],
    "category": "Utility",
    "fileAssociations": [
      {
        "name": "Markdown",
        "ext": ["md", "markdown", "mdown", "mkd"],
        "mimeType": "text/markdown",
        "role": "Editor"
      }
    ]
  }
}
```

配置示例只表达方向，落地时需确认 Linux 专属配置合并规则，不影响 Windows 和 Android 已有关联。

必须同时满足：

1. `.desktop` 的 `Exec` 带 `%F`，否则文件管理器不会把路径传给程序。
2. `MimeType=` 包含本机 `.md` 实际识别出的类型，可用 `xdg-mime query filetype sample.md` 核对。
3. 用户级桌面入口和图标已安装到 `~/.local/share`，或本机 AppImageLauncher 已完成集成。
4. `md_arg_from()` 接受的扩展名与文件对话框一致。当前只接受 `.md`，但文件对话框还接受 `.markdown`、`.mdown`、`.mkd`。
5. 冷启动和热启动都测试，热启动依靠现有 single-instance 插件转发参数。

AppImage 文件被移动后，写死绝对路径的 `.desktop` 会失效。首版本机方案可使用一个稳定路径，例如 `~/.local/share/oblet/Oblet.AppImage`，版本更新时替换该文件，桌面入口始终指向它。

首版维持“一次打开一个文件”的现有语义即可。`%F` 虽可传多个路径，批量多文件打开可作为后续增强，不在本次改变标签页逻辑。

### 5.6 P1：外部变更监听需要修正大小写归一

涉及：`src-tauri/src/lib.rs:186-191`。

监听回调中的 `norm` 会把 `/` 替换成 `\` 并转小写。由于事件路径和 tab 路径都经过同一转换，普通 Linux 文件仍能比较，不能简单判断为“监听完全失效”。

真正的问题是 Linux 文件系统通常区分大小写。`A.md` 和 `a.md` 会归一成同一个键，可能导致错误匹配和重载。

建议复用 `state.rs` 已有的 `canonical_key()` 思路：

- Windows 保留小写归一。
- Linux 保留路径大小写。
- 对文件刚被删除、无法 canonicalize 的事件保留一致的前缀归一回退。
- 增加同目录 `A.md` 与 `a.md`、外部原子保存、删除和改名测试。

### 5.7 P1：WebKitGTK 功能不能只靠编译判断

以下功能在当前 Windows/Chromium 路径可行，但在本机 WebKitGTK 上必须实际运行：

| 项目 | 当前实现 | 首版验收重点 |
| --- | --- | --- |
| PDF 导出 | `window.print()` | GTK 打印对话框、另存 PDF、深浅主题、背景色、代码高亮、Mermaid 完整输出 |
| Markdown 拖放 | Tauri `onDragDropEvent` | niri/Wayland 下从实际文件管理器拖入 |
| 图片粘贴和拖放 | Crepe `onUpload` + Rust 落盘 | `assets/` 创建、重开可显示、中文和空格路径 |
| 文件对话框 | `tauri-plugin-dialog` | 打开、取消、扩展名过滤、中文路径 |
| 外链 | `tauri-plugin-opener` | 从 AppImage 调起宿主默认浏览器 |
| 系统明暗 | `prefers-color-scheme` | 初次读取和运行中切换 |
| 置顶 | `setAlwaysOnTop` | niri 下按钮和 Alt+P |
| 本地图片 | asset protocol | 相对、绝对、空格、中文和 `%` 路径 |
| 现代 CSS | `color-mix()`、`:has()` | 6 主题、TOC、浮层、代码块和打印样式 |

若 `window.print()` 在本机不弹对话框或无输出，再考虑 Rust `WebviewWindow::print()` 或 GTK 打印路径。不要在没有复现的情况下重写 PDF 导出。

### 5.8 P2：两个旧跨平台结论需要修正

#### 不要在 Linux 上先删除目标再 rename

旧 macOS 指南称 Unix 上 `std::fs::rename()` 不能覆盖目标，并建议先删除。这个结论不适用于当前 Rust 官方语义。Rust `rename` 会替换已存在的目标文件，Unix 对应系统 `rename`。

当前临时文件与目标位于同一目录，Linux 上可继续走 rename 覆盖路径。先删除目标会破坏原子性，反而扩大崩溃时丢文件的风险。

#### 窗口材质 API 已能在 Linux 编译

旧指南基于较早 `window-vibrancy` 版本。当前锁定的 0.8.1 已提供非 Windows 的运行时错误分支，不能继续写成“Linux 编译必失败”。

### 5.9 P2：Linux 文件语义边界

以下不影响首版主路径，但适合补测试或后续修正：

- `rename_file()` 用全小写比较判断“同名”，会阻止 Linux 上仅改变文件名大小写的重命名。
- `get_desktop_dir()` 在非 Windows、非 Android 平台实际返回 `document_dir()`，而设置页提示“默认为用户桌面”。建议 Linux 保留用户 Documents 目录这一合理默认，只把提示改为“默认为用户文档目录”，避免 UI 与行为不一致。
- 原子保存通过临时文件替换原文件，可能不保留原文件的 Unix mode bits。可在替换前读取并应用 `std::fs::Permissions`。
- 前端为了兼容 Windows 输入会把反斜杠视为分隔符，而 POSIX 允许文件名包含反斜杠。首版可保留这一产品约定，但测试和文档不要声称支持所有合法 POSIX 文件名。
- `detect_newline()` 已在非 Windows 默认 LF，无需修改。
- `state.rs::canonical_key()` 已避免在 Linux 小写化，无需重复修正确逻辑。

## 6. 功能保留矩阵

| 功能 | 复用方式 | 首版要求 |
| --- | --- | --- |
| 所见即所得编辑 | 共享 Milkdown/Crepe 前端 | 必须 |
| 序列化保真 | 共享解析与序列化管线 | 必须，不能为 Linux 另建简化编辑器 |
| 标题、列表、任务、表格 | 共享前端 | 必须 |
| 代码高亮、KaTeX | 共享 CodeMirror/KaTeX | 必须 |
| Mermaid、Pele | 共享前端 | 必须，分别测试 |
| Frontmatter、Callout、高亮 | 共享前端 | 必须 |
| 安全 HTML | 共享白名单和清洗逻辑 | 必须 |
| 检索替换 | 共享前端 | 必须 |
| 自动保存、原子写入 | 共享 Rust 文件 IO | 必须 |
| 非 UTF-8 只读保护 | 共享 Rust 文件 IO | 必须 |
| 外部变更加载 | `notify` 的 Linux inotify 后端 | 必须，修正大小写匹配 |
| 单窗口多标签 | 共享状态与前端 | 必须 |
| 多窗口模式 | 共享桌面建窗逻辑 | 必须 |
| 单实例文件转发 | single-instance 的 D-Bus 实现 | 必须 |
| 欢迎页新建、打开、最近 | 共享前端与 Rust 设置 | 必须 |
| 命令行打开 `.md` | 现有 argv 解析 | 必须 |
| 双击打开 `.md` | `.desktop` + MIME + `%F` | 本机集成后必须 |
| 图片与附件 | 共享 asset protocol 和 Rust 命令 | 必须 |
| 保存至 Vault | 共享路径和文件 IO | 必须 |
| PDF 导出 | `window.print()` | 本机实测通过后保留 |
| 6 主题与深浅模式 | 共享 CSS | 必须 |
| TOC、窄屏、启动动画 | 共享前端 | 必须 |
| 置顶和快捷键 | Tauri 窗口 API、共享键位表 | 必须，注意 niri 与 Alt 键冲突 |
| 绿色便携设置 | AppImage `.config` portable mode | 建议保留 |
| Windows Mica | 当前已停用 | Linux 不做等价承诺 |
| Windows 资源管理器右键新建 | Windows 专属 | 首版不列为 Linux 阻断项 |

## 7. 推荐实施顺序

### 阶段 A：最小可运行

1. 准备最新 Node.js LTS（本机为 26.15.1，CI 可继续固定 24）和 patchelf。
2. Linux 设置目录改为 `app_config_dir()`，统一 `read_allow_multi_window()` 的配置来源。
3. Linux `set_window_effect` 做无操作分支，Linux 建窗改为不透明。
4. 保持其他编辑器逻辑不变，先构建并启动 AppImage。
5. 验证设置重启持久化和 AppImage portable config。

### 阶段 B：功能对齐

1. 修正监听路径大小写归一。
2. 对齐命令行扩展名和 `fileAssociations`。
3. 添加并验证本机 `.desktop`、图标和 MIME 关联。
4. 逐项完成文件、标签、图片、拖放、外链和 PDF 验收。
5. 只在实际失败处增加平台分支，不预先重写共享代码。

### 阶段 C：外观对齐

1. 添加中文 Noto Serif CJK SC 回退，保留本机已有等宽字体。
2. 对照 Windows 截图检查 6 主题深浅模式。
3. 检查设置、搜索、右键菜单、TOC、提示框和欢迎页。
4. 检查 960×720 默认窗口、窄窗口、不同 Wayland 缩放级别和置顶状态。
5. 验收打印/PDF 中的主题色、代码块和图表。

### 阶段 D：发布出口

1. 从干净目录重新构建，不带入个人 `settings.json` 或测试文档。
2. 检查 AppImage 可执行权限、文件名和架构。
3. 解包检查 `.desktop`、AppRun、图标和资源。
4. 用隔离配置执行完整 AppImage 验收。
5. 生成 SHA-256 校验值。
6. 发布前补齐第三方许可，见第 10 节。

## 8. 本机 Wayland/显卡故障处置

本机是 Intel + NVIDIA 双显卡，且使用 Wayland。Tauri 官方 issue `#13493` 记录了 WebKitGTK/NVIDIA 的 GBM buffer 空白问题。

处理顺序：

1. 首先使用默认环境运行，不预设全局禁用硬件加速。
2. 若出现空白、GBM 错误或 WebKit 进程异常，先用一次性环境变量诊断：

```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Oblet-0.10.0-linux-x86_64.AppImage
```

3. 若仍异常，再单独测试：

```bash
WEBKIT_DISABLE_COMPOSITING_MODE=1 ./Oblet-0.10.0-linux-x86_64.AppImage
```

4. 只有确认本机必须如此才能运行时，才把最小必要设置封装到 Linux 启动路径，并记录性能取舍。不要把诊断变量无差别写入所有平台或默认发布脚本。

透明窗口若引发残影或闪烁，优先确认第 5.3 节的不透明设置已生效，再排查驱动变量。

## 9. 完整回归候选清单

本节保留为后续完整回归清单，未勾选项目不因第 13 节的收窄范围验收通过而自动视为完成。

### 9.1 构建和启动

- [ ] `npm ci` 成功。
- [ ] `npm run build` 成功。
- [ ] `cargo check --manifest-path src-tauri/Cargo.toml --all-targets` 成功。
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml` 成功。
- [ ] `npm run tauri build -- --bundles appimage` 成功。
- [ ] AppImage 在本机 FUSE 路径直接启动。
- [ ] AppImage 无参数启动到欢迎页，无白屏、透屏或永久 splash。
- [ ] `--appimage-extract-and-run` 回退至少验证一次。
- [ ] 关闭后无残留 Oblet/WebKit 进程。

现有 `package.json` 的 `npm test` 指向 `scripts/test-*.mjs`，但当前干净仓库未包含这些脚本。它不是可靠的 Linux 验收入口。应恢复测试脚本后再纳入 CI，不能把它缺失造成的失败误判为 Linux 回归。

### 9.2 设置和便携

- [ ] 首次启动生成设置，无“启动失败”。
- [ ] 修改主题、字体、自动保存、路径和键位后重启仍保留。
- [ ] 配置只写 `$XDG_CONFIG_HOME/com.oblet.app/settings.json` 或 portable config，不写挂载目录。
- [ ] 多窗口开关与设置页一致。
- [ ] 损坏配置有可见错误，不静默覆盖用户配置。
- [ ] 同名 `.AppImage.config` 目录可携带设置。

### 9.3 文件与标签

- [ ] 新建、打开、最近打开、取消文件对话框。
- [ ] 打开含中文、空格和 `%` 的路径。
- [ ] `.md`、`.markdown`、`.mdown`、`.mkd` 的声明和行为一致。
- [ ] 拖入文件、追加标签、关闭标签、切换标签。
- [ ] 多窗口关闭和开启两种模式。
- [ ] 第二次带文件启动会转发给已有实例。
- [ ] 自动保存 500ms、Ctrl+S、关闭前保存。
- [ ] 外部普通保存和 rename 式原子保存均能重载。
- [ ] 未保存内容遇到外部修改时不会被静默覆盖。
- [ ] 非 UTF-8 文件只读。
- [ ] 重命名、另存 Vault、最近历史失效清理。

### 9.4 编辑与渲染

- [ ] 标题、列表、任务、表格、链接和行内格式往返不侵入原文。
- [ ] 代码块及视口外代码块高亮。
- [ ] KaTeX、frontmatter、Callout、`==高亮==`。
- [ ] Mermaid 和 Pele 分别出图，主题切换后配色正确。
- [ ] 安全 HTML、details/summary、危险协议阻断。
- [ ] 搜索、逐个替换、全部替换。
- [ ] 图片粘贴、拖入、相对/绝对路径、批量转 `assets/`。
- [ ] 外链调起系统默认浏览器。

### 9.5 外观和桌面行为

- [ ] 6 套主题逐一检查深色、浅色。
- [ ] 跟随系统首次读取和动态切换。
- [ ] 中文正文与界面使用预期的 Noto Serif 回退，代码使用 JetBrainsMonoNL NF。
- [ ] 默认字号、自定义字号、TOC、窄屏、启动动画。
- [ ] 设置、搜索、菜单、toast、确认框无布局漂移。
- [ ] 窗口置顶与 Alt+P。
- [ ] 所有现有快捷键，特别是可能被 niri 捕获的 Alt 组合。
- [ ] PDF 对话框可用，另存 PDF 非空，代码和 Mermaid 完整，背景符合当前主题。

### 9.6 桌面集成

- [ ] `desktop-file-validate` 通过。
- [ ] `.desktop` 的 `Exec` 含 `%F`，路径指向稳定 AppImage 位置。
- [ ] 应用菜单图标和名称正确。
- [ ] 冷启动双击 `.md` 可打开。
- [ ] 已运行时双击另一个 `.md` 可转发并追加标签。
- [ ] 移动或更新 AppImage 后关联不失效，或有明确重装步骤。

## 10. 发布、许可和后续更新

### 10.1 首版发布最小出口

现已在 `.github/workflows/release.yml` 增加独立 `linux` job。推送 `v*` 标签时，Linux 与 Windows/Android 并行构建并上传到同一个 Release，不改变既有两个 job 的构建与上传路径。Linux 使用 Ubuntu 22.04 和 Node 24，从同一次构建产出完整 AppImage 和 Arch 原生 tar.gz，分别生成并校验 `.sha256`；`stage:latest` 也会下载、校验并整理这 4 个资产。

发布资产：

```text
Oblet-x.y.z-linux-x86_64.AppImage
Oblet-x.y.z-linux-x86_64.AppImage.sha256
Oblet-x.y.z-linux-x86_64.tar.gz
Oblet-x.y.z-linux-x86_64.tar.gz.sha256
```

完整 AppImage 自带 WebKitGTK/GTK 运行时，适合未安装相应开发库的 x86_64 发行版；Arch 原生 tar.gz 直接链接系统的 `webkit2gtk-4.1`，体积约 8MB，内含原生二进制、桌面入口、MIME、图标、安装/卸载脚本、项目 GPL-3.0 和 npm 生产依赖许可。

现有 `.github/collect-licenses.mjs` 只遍历 npm 生产依赖。Rust 依赖及 AppImage 打包进去的 GTK/WebKit 等本地库，不能把生成的 `licenses/` 直接视为完整许可清单。公开发布前仍应补充：

- Cargo 依赖许可清单。
- 被打包原生库对应发行版的 copyright/notice。
- AppImage 内实际携带资源的许可证。
- 项目 GPL-3.0 与主题许可文本。

### 10.2 自动更新属于后续功能

Tauri v2 updater 支持 Linux AppImage，要求：

- `bundle.createUpdaterArtifacts = true`。
- 配置更新公钥和 HTTPS endpoint。
- 构建时通过 `TAURI_SIGNING_PRIVATE_KEY` 提供私钥。
- 发布 AppImage、`.sig` 和包含 `linux-x86_64` 条目的 `latest.json`。
- 妥善备份私钥，丢失后无法给既有用户继续签发更新。

首版不引入该插件。后续若要加，应单独设计密钥托管、Release 清单生成和更新回滚，不把校验和文件误当成 updater 签名。

## 11. 后续广泛兼容路线

以下不再是首版工作，仅在未来扩大支持范围时启用。

### 11.1 构建基线

Tauri 官方建议在最旧目标系统上构建，因为它同时需要 WebKitGTK 4.1 和足够旧的 glibc。Ubuntu 22.04 或 Debian 12 是官方示例。CI 正式产物以 Ubuntu 22.04 为基线，应明确其 glibc 2.35 下限，而不是声称“所有 Linux”。

本机 Arch rolling 构建产物用于本次本机验收，不应直接当成老发行版兼容构建；后续标签 Release 的 Linux 资产由上述 CI 基线生成。

### 11.2 测试矩阵

未来至少覆盖：

- Ubuntu 22.04 和当前 LTS。
- Debian 12 或当时 stable。
- Fedora 当前及前一版本。
- Arch/Arch 衍生发行版。
- X11 与 Wayland。
- GNOME 与 KDE，另保留 niri 本机回归。
- 无 FUSE 回退、NVIDIA 和 Intel/AMD 图形路径。

还要为旧 WebKitGTK 检查 `color-mix()` 等特性。Apple Safari 16.2 才加入 `color-mix()`，Tauri 官方版本表把 Ubuntu 22.04 初始 WebKitGTK 2.36 近似对应 Safari 16.0，因此不能只凭发行版名称推断 CSS 一定可用。

### 11.3 架构

AppImage 每个文件只携带一种架构。ARM64 需独立产物。Tauri 使用的 linuxdeploy 不支持直接交叉构建 ARM AppImage，需要 ARM 设备或模拟器。首版 x86_64 产物不能覆盖 ARM 设备。

### 11.4 字体一致性和安装包大小

跨平台像素级外观若成为硬要求，可评估完整字体的合法内嵌。Tauri 官方提示 AppImage 通常从数 MB 增至 70 MB 以上，完整 CJK 字体还会继续增大包体，需要与字体授权一起评估。

## 12. 最终建议

首版采用“小改动、真 AppImage 验收”的路线：

1. 只先改设置目录、Linux 窗口效果/透明策略和必要路径逻辑。
2. 复用全部编辑器与主题代码，不重写应用。
3. 本机中文字体用 Noto Serif CJK SC 回退，等宽字体沿用现有 JetBrainsMonoNL NF。
4. 文件关联同时处理 `.desktop`、MIME、`%F` 和 argv，不把生成 AppImage 当成系统集成的终点。
5. 以第 13 节实际运行结果作为本机发布门槛，编译成功和 dev 成功都不能替代。

按当前源码和本机条件看，首版技术风险可控，最大的工作量不在 AppImage 构建本身，而在设置持久化、WebKitGTK 功能回归和视觉验收。

## 13. 实施与本机验收结果（2026-12-19）

### 13.1 最终交付

**完整 AppImage（0.10.0）**

- 本机构建源：`src-tauri/target/release/bundle/appimage/Oblet_0.10.0_amd64.AppImage`；发布命名件：`release/Oblet-0.10.0-linux-x86_64.AppImage`。
- 大小：113,383,928 字节；SHA-256：`429b865d758092fb9153bfbeaafcbba0e8a321059fbd2961f03f11a8e43190a0`。
- 校验文件：`Oblet-0.10.0-linux-x86_64.AppImage.sha256`。
- 产物为 x86_64 可执行 AppImage，自带 WebKitGTK/GTK 运行时；0.10.0 重新构建后直接 FUSE 带文件启动回归通过，无警告。

**Arch 原生 tar.gz（0.10.0）**

- 产物：`release/Oblet-0.10.0-linux-x86_64.tar.gz`。
- 大小：8,191,356 字节；SHA-256：`1174f262e55dbd80ba33f2e22bb975049ea1a92677dc05d1ec3176768aa89d1b`。
- 校验文件：`Oblet-0.10.0-linux-x86_64.tar.gz.sha256`。
- 内含 `usr/bin/oblet`、原生桌面入口、Markdown MIME、32/128/256 图标、安装/卸载脚本、`README.md`、项目 GPL-3.0、npm 生产依赖许可；`ldd` 确认直接链接系统的 `webkit2gtk-4.1`、`gtk-3` 和 `javascriptcoregtk-4.1`，无缺失库。
- 在隔离 HOME/XDG 下完成解包带文件启动、用户级安装、桌面入口与默认关联校验、安装后稳定路径启动、卸载清理和文档/设置保留测试。

两种产物及 SHA-256 已放在 `~/Desktop/APPLICATIONS/` 供最终检查。

本机用户级安装与卸载不需要 root：

```bash
packaging/linux/install-desktop.sh <AppImage路径或解压后的原生包目录>
packaging/linux/uninstall-desktop.sh
```

安装脚本按类型把 `Oblet.AppImage` 或 `oblet` 放到 `$XDG_DATA_HOME/oblet/`，安装图标、`.desktop` 和 MIME 定义，并把 Markdown 默认入口指向稳定的用户级可执行路径；切换格式时清理旧格式文件。卸载清理 AppImage、原生二进制、入口、图标和 MIME，但保留文档和设置。

### 13.2 实测矩阵

| 类别 | 本机实测结果 |
| --- | --- |
| 构建 | 前端生产构建、`cargo fmt --check`、7 项 Rust 测试、0.10.0 AppImage 和原生 tar 打包均通过 |
| 依赖安全 | DOMPurify 3.5.1、Vite 8.3.7、semver 7.8.6 已修复对应高危、严重和中危公告；`npm audit` 仅剩 KaTeX 链 4 个低危项，未使用会升级编辑器的 `--force` |
| 首启与回退 | 全新隔离 HOME/XDG 下无参数进入欢迎页；带文件直接进入编辑器；`--appimage-extract-and-run` 同样进入欢迎页，无白屏或永久 splash |
| 启动与单实例 | 一次 agent-seat 冷启动到首窗约 3.49 秒；第二次带文件启动约 275ms 后退出，原窗口 PID 不变并打开新文件 |
| 设置重启 | AnuPpuccin 深色和最近文件在重启后恢复，设置落在隔离的 `$XDG_CONFIG_HOME/com.oblet.app/settings.json` |
| Portable | 同级 `Oblet.AppImage.config` 中的 Nord 浅色、19px 字号被读取，最近文件写回该目录，未写入外部 XDG 回退目录 |
| 中文路径 | 含中文、空格和字面 `%20` 的目录可打开、保存、监听和转发；`.md` 与 `.markdown` 均已实测 |
| 编辑保存 | Unicode 输入、加粗、Ctrl+S、自动保存、撤销/重做通过；磁盘 Markdown 保留 `**中文加粗**` 和相对图片路径 |
| 文件监听 | 外部修改无脏文件时自动刷新；`A.md` 与 `a.md` 可作为不同文件同时存在并分别打开，未发生 Linux 小写撞键 |
| 标签与快捷键 | Alt+Left/Right 切换标签；Ctrl+T、Ctrl+/、Ctrl+B、Ctrl+S、Ctrl+Z、Ctrl+Y、Ctrl+P 均执行了真实 UI 操作 |
| 渲染 | 中文宋体回退、JetBrainsMonoNL NF、代码高亮、KaTeX、Mermaid、Callout、frontmatter、安全 HTML 和本地相对图片均正常 |
| 主题 | AnuPpuccin、Atom、GitHub、Minimal、Nord、Things 的深色和浅色共 12 种组合均截图并目视检查 |
| PDF | GTK 打印对话框导出 A4 PDF，共 2 页、约 1.5MB；文本可提取，中文、代码、公式和 Mermaid 渲染正常 |
| 真实拖放 | 从普通用户 seat 的 Nautilus 以真实 uinput 相对轨迹拖入 `A.md`，Oblet 切换标题并打开对应标签 |
| 桌面关联 | 生成入口为 `Exec="…/Oblet.AppImage" %F`；`gio open` 打开 `.markdown` 时经 `oblet.desktop` 转发到现有实例 |
| 安装 | 32/128/256 图标、HiDPI 256px 来源、MIME XML、桌面校验和原子替换通过；重复安装不覆盖设置 |
| 卸载：无先前默认 | 删除 AppImage、入口、图标和 MIME，清除会失效的 Oblet 默认项，保留 `settings.json` 与文档 |
| 卸载：有先前默认 | 模拟先前默认 `org.gnome.Nautilus.desktop`，安装后记录、卸载后精确恢复该默认值 |
| 原生包运行 | 0.10.0 tar 解包后带中文文件直接启动进入运行状态；使用安装后的 `$XDG_DATA_HOME/oblet/oblet` 再次启动通过 |
| 原生包集成 | 隔离 HOME/XDG 下 `install-desktop.sh <目录>` 安装原生二进制、三类图标、MIME 和 `Exec="…/oblet" %F`；`desktop-file-validate` 与 `xdg-mime query default text/markdown` 通过 |
| 原生包切换卸载 | 重新安装时清理旧 `Oblet.AppImage`；卸载删除原生二进制、入口、图标和 MIME，保留设置哨兵文件与文档 |
| 0.10.0 回归 | 最终 AppImage 与原生包 SHA-256 校验通过；0.10.0 AppImage 隔离带文件启动无警告 |
| 清理 | 所有验收窗口和临时 `ydotoold` 均已关闭，无残留 Oblet、Nautilus 或输入守护进程 |

### 13.3 本机证据与边界

验收证据保存在本机未纳入版本库的目录：

```text
/home/rain/.jcode/scratch/oblet-acceptance/
├── screenshots/01-initial-dark.png
├── screenshots/02-initial-light.png
├── screenshots/themes-contact-sheet.png
├── screenshots/13-pdf-page1.png
├── screenshots/41-portable-nord-light.png
├── screenshots/42-welcome.png
├── screenshots/43-final-security-smoke.png
└── exports/Linux-Acceptance.pdf
```

本轮通过的是本请求收窄后的 Arch/niri/Wayland 首版范围，不把第 9 节所有候选项都声明为已回归。完整功能与主题截图证据来自 0.9.4 功能基线，0.10.0 重新构建后补做启动回归和原生包完整链路验收。其他发行版、ARM、自动更新、公开发布许可清单和完整测试矩阵仍按后续路线处理。Tauri 对 `com.oblet.app` 以 `.app` 结尾的 bundler 警告暂未改动，避免无必要地迁移既有配置目录。

## 参考资料

以下资料均于 2026-12-19 查阅，官方资料优先：

1. Tauri 2 AppImage：<https://v2.tauri.app/distribute/appimage/>
2. Tauri 2 配置与 `fileAssociations`：<https://v2.tauri.app/reference/config/>、<https://schema.tauri.app/config/2>
3. Tauri 2 路径 API：<https://docs.rs/tauri/latest/tauri/path/struct.PathResolver.html>
4. Tauri 2 WebView 版本：<https://v2.tauri.app/reference/webview-versions/>
5. Tauri single-instance 的 Linux D-Bus 行为：<https://v2.tauri.app/plugin/single-instance/>
6. Tauri updater：<https://v2.tauri.app/plugin/updater/>
7. Tauri WebKitGTK/NVIDIA 诊断 issue #13493：<https://github.com/tauri-apps/tauri/issues/13493>
8. AppImage 架构与只读挂载：<https://docs.appimage.org/reference/architecture.html>
9. AppImage FUSE 与 extract-and-run：<https://docs.appimage.org/user-guide/troubleshooting/fuse.html>
10. AppImage portable mode：<https://docs.appimage.org/user-guide/portable-mode.html>
11. AppImage 构建最佳实践：<https://docs.appimage.org/reference/best-practices.html>
12. AppImage 测试建议：<https://docs.appimage.org/packaging-guide/testing.html>
13. Rust `std::fs::rename` 官方语义：<https://doc.rust-lang.org/std/fs/fn.rename.html>
14. Safari 16.2 `color-mix()` 支持说明：<https://developer.apple.com/documentation/safari-release-notes/safari-16_2-release-notes>
