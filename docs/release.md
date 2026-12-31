# 发版与签名

## 发版原则

- 只有维护者最终验收通过后才能打 tag 或创建 Release。
- 使用 annotated tag，名称必须为 `vX.Y.Z`，并与 Tauri、npm、Cargo 版本一致。
- 不用 lightweight tag，不通过修改旧 Release 来绕过失败的预检。
- CI 平台工件全部成功前，最终 Release job 不会发布任何资产。

## 发版前检查

1. `main` 的 CI 全部通过，受影响平台已完成 `CONTRIBUTING.md` 的真机验收。
2. 同步更新 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 和 `src-tauri/tauri.conf.json` 的版本。
3. 把 `CHANGELOG.md` 的 `Unreleased` 整理为带日期的版本章节。
4. 本地执行：

```bash
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
node .github/preflight-release.mjs vX.Y.Z
```

5. 确认 Android 使用预期签名方式，macOS 资产仍明确属于 ad-hoc 测试构建。
6. 维护者最终确认后创建并推送 annotated tag：

```bash
git tag -a vX.Y.Z -m "Oblet vX.Y.Z"
git push origin vX.Y.Z
```

Release 工作流会预检、并行构建、验证 12 项资产及 SHA-256，最后通过 `release` environment 统一发布。可在 GitHub environment 中为 `release` 配置人工审批。

## Android 持久化签名

未配置 secrets 时，工作流会发出警告并生成临时测试密钥。此模式的 APK 不保证跨版本覆盖安装。

正式发布应配置以下 repository secrets：

- `ANDROID_KEYSTORE_BASE64`：keystore 文件的 Base64 内容。
- `ANDROID_KEYSTORE_PASSWORD`：keystore 密码。
- `ANDROID_KEY_ALIAS`：密钥别名。
- `ANDROID_KEY_PASSWORD`：密钥密码。

本地准备 Base64，不要把 `.jks` 或 `.keystore` 文件提交到仓库：

```bash
base64 -w 0 release-keystore.jks
```

四个 secrets 必须同时存在且匹配。工作流只在签名步骤读取它们，签名完成后删除临时 keystore。更换密钥会影响覆盖升级，必须提前评估迁移方案。

## macOS 签名状态

当前 `signingIdentity` 为 `-`，即 ad-hoc 签名。CI 会检查 arm64 架构、最低系统版本、许可资源和 codesign 完整性，但这不等于 Developer ID 信任或 Apple 公证。

在具备真实证书和公证凭据前：

- 资产继续标注为 Apple Silicon 测试构建。
- 不宣称 Gatekeeper 已信任。
- 不通过关闭安全检查或批量清除 quarantine 来伪装正式发布。

未来接入 Developer ID 和 notarization 时，应在单独 PR 中完成证书导入、签名、公证、staple 和真机验收。

## 失败处理

- 预检失败：修正版本、tag 或 CHANGELOG，重新创建正确 tag，不直接上传资产。
- 单平台构建失败：最终发布不会运行；修复后重新运行同一 tag 的 Release 工作流。
- 校验失败：不要删除校验文件绕过。重新构建损坏资产并核对来源。
- 已发布资产发现缺陷：优先发布修正版本，不静默替换同名二进制。
