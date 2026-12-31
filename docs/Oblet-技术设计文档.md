# Oblet 技术设计文档

> 状态：当前架构说明，随实现同步维护。
>
> 支持平台：Windows 10/11 x64、Linux x86_64、Android 11+ arm64、macOS 11+ Apple Silicon 测试构建。
>
> 历史调研文档描述的是当时的方案，不应替代本文件和当前源码。

## 1. 产品边界

Oblet 是轻量、独立的 Markdown 编辑器，不是 Vault 管理器。核心目标是双击或拖入 `.md` 后即可编辑，并与 Obsidian 共同编辑同一文件。

不变量：

1. **序列化保真优先**：未编辑区域不能产生格式、转义、空行或换行符噪音。
2. **文件 IO 收口到 Rust**：前端通过 Tauri command 读写文件，不直接假设平台路径规则。
3. **失败不能静默损坏数据**：原子保存、只读防护、外部修改提示和监听降级必须可观察。
4. **不引入账户和 Vault 概念**：不扫描库，不依赖登录、同步、插件系统或运行时主题导入。
5. **轻量优先**：没有 UI 框架和微服务式拆分，模块按职责演进，不做大重写。

## 2. 总体架构

```text
Frontend: TypeScript + Vite
  Milkdown/Crepe + ProseMirror
  序列化、HTML 安全渲染、标签状态、设置、平台快捷键
                    |
               Tauri IPC
                    |
Rust: Tauri 2
  文件与设置 IO、窗口与单实例、Finder/CLI/Intent 入口
  文件监听、图片 assets、系统打印、系统外链
                    |
             Local filesystem
```

Node 24 和 Rust 1.101.0 分别由 `.nvmrc`、`rust-toolchain.toml` 约束。生产依赖由 `package-lock.json` 和 `Cargo.lock` 固定。

## 3. 目录地图

```text
src/
  main.ts                  应用入口与 CSS 顺序
  commands.ts              快捷键注册、覆盖和派发
  platform.ts              平台识别与默认快捷键
  user-path.ts             用户目录输入的纯函数规整
  editor/
    setup.ts               编辑器装配和文件生命周期协调
    frontmatter.ts         Markdown/frontmatter 序列化保真
    tabs.ts                标签缓存、切换和标题同步
    file-watcher.ts        监听注册及降级提示
    print.ts               打印预热、快照和原生 PDF 导出
    image-paths.ts         图片路径判定与纯路径操作
    html-*.ts              HTML 词法、转换、Schema、渲染和视图
  settings/                主题、排版、快捷键和设置面板
  styles/                  基座、打印、HTML、TOC 和静态主题
src-tauri/src/
  lib.rs                   启动、窗口、单实例和 Finder 文件入口
  commands.rs              文件、标签、Vault 和系统命令
  commands/images.rs       图片导入、探测和 assets 落盘
  state.rs                 窗口/标签状态、路径键和哈希
  settings.rs              设置模型、路径和串行化保存
  storage.rs               唯一临时文件与原子写入
tests/                     Node 回归、HTML 集成和 Release 测试
.github/workflows/ci.yml   PR/main 日常质量门禁
.github/workflows/release.yml  发版预检、构建和统一发布
docs/release.md            签名、发版和人工验收流程
```

主题 CSS 是当前维护的静态快照，不是每次构建都重新生成的产物。历史蒸馏脚本和调研只作为背景资料。

## 4. 文件与标签生命周期

### 打开

- Windows/Linux 桌面支持命令行路径、拖放和文件对话框。
- macOS Finder 通过 `RunEvent::Opened` 到达。Rust 先排队，前端准备好后取走，避免冷启动丢文件。
- Android 通过系统 Intent 和 SAF 进入同一标签模型。
- 默认单窗口多标签，可选多窗口。Rust 保存窗口到有序标签及活动索引的映射。

### 保存

1. 编辑器内部统一使用 LF。
2. 读取时记录原文件 LF/CRLF，非 UTF-8 或文件系统只读时禁止写回。
3. 自动保存 500ms 防抖，手动保存走平台快捷键。
4. Rust 在目标目录用进程 ID 和原子计数生成唯一临时文件，`create_new` 排他创建。
5. 写完并 `sync_all` 后 rename，失败时清理临时文件且不直接覆盖原文件。
6. 内容哈希过滤自身保存产生的监听事件。

设置写入复用同一原子保存，并由进程内互斥锁串行化。多个窗口共享设置变更事件。

### 外部修改

每个窗口监听标签所在目录，按实际标签路径过滤事件。新增目录监听失败不会登记为成功，下次切换可重试；前端保留编辑能力并提示自动刷新不可用。

## 5. 序列化与 HTML 安全

`frontmatter.ts` 集中处理 Obsidian 相关序列化规则：frontmatter 围栏、紧凑列表、任务项、硬换行、链接、表格和必要转义。修改此模块必须运行全部 round-trip 测试，不能只验证构建成功。

HTML 渲染分层：

- `html-lexer.ts`：标签、属性和 URL 白名单。
- `html-transform.ts`：Markdown/HTML 混合结构转换。
- `html-schema.ts`：ProseMirror 模型和源码事务。
- `html-render.ts`：DOMPurify 清理、图片 URL 改写和链接分派。
- `html-views.ts`：编辑器视图集成。

脚本、iframe、表单、危险协议和内联事件不进入可执行 DOM。系统外链在 Rust 再限制为 HTTP/HTTPS。

## 6. 平台差异

- 快捷键由 `platform.ts` 给出 macOS 与 Windows/Linux 默认值，用户覆盖保持不变。
- 桌面用户路径原样交给 Rust，避免破坏 POSIX 文件名中的反斜杠。
- Android 的文件管理器伪路径、`sdcard/` 和相对目录由 `user-path.ts` 规整。
- macOS 使用原生 WKWebView 打印入口和可选 Vibrancy，当前为 ad-hoc 测试签名。
- Windows 设置存于 exe 同级 `data/`，Linux 使用 XDG，macOS 使用 Application Support，Android 使用应用数据目录。

## 7. 测试与质量门禁

日常命令：

```bash
npm ci
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm audit --audit-level=high
```

`npm run build` 的 prebuild 会生成 `public/licenses/`。该目录和 `dist/` 都是可再生产物，不入库。

CI 分为：

- `quality`：前端测试、生产构建、Rust fmt/Clippy/test、npm 高危审计和 shell 语法。
- `desktop-compile`：Windows 和 Apple Silicon macOS 无安装包编译。
- `android-compile`：固定 JDK/NDK 的 arm64 APK 构建。
- `cargo-audit`：Rust 依赖安全公告检查。

单元测试覆盖纯函数和 Rust 文件行为，HTML 集成测试使用 jsdom 与真实 Milkdown 管线。平台签名、窗口激活、Finder、系统打印和 Android 文件选择器仍需按 `CONTRIBUTING.md` 做真机验收。

## 8. Release

Release 只由 semver 形式的 annotated tag 触发，不能由普通 PR 自动发布：

1. 校验 tag、所有版本文件和 CHANGELOG，运行测试。
2. Windows、Linux、Android、macOS 并行构建并上传短期工件。
3. 所有平台成功后，最终 job 下载工件，验证 12 项预期资产和全部 SHA-256。
4. `release` environment 统一创建完整 Release，避免部分平台失败留下残缺发行版。

详见 `docs/release.md`。没有最终人工验收时不得打 tag 或发布。

## 9. 当前明确不做

- 文件树、Vault 扫描、双链图谱、账户同步和插件系统。
- 任意 Obsidian 社区主题运行时导入。
- Intel 或 Universal macOS 发行包。
- 非 UTF-8 文档直接编辑。
- 将 CI 编译成功等同于各平台真机验收。

历史方案见 Android、Linux、macOS 和多主题调研文档。遇到冲突时，以当前源码、本文件和测试为准。
