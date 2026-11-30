# 🔐 审查 Slack 主机工具权限

1. **确认调用范围。** 核对 Slack 账号、频道准入以及受信开发配置对应的 Agent。
2. **检查受保护路径和指引。** 核对主机工具权限和防误操作插件的配置。该插件只能拦截部分误操作。运维指引是原生 Slack 频道 `systemPrompt`；`--check` 会列出遗漏指引的频道。
3. **验证与回退。** 运行本地测试，变更前确认私有配置备份可用。

```sh
node --test tests/host-guard.test.mjs tests/trusted-slack-guidance.test.mjs
node scripts/configure-trusted-slack-guidance.mjs --config <私有 openclaw.json> --check
```

[English](trusted-slack-host-access.md) · [中文](trusted-slack-host-access-zh.md) · [Configuration and scope / 配置与适用范围](../agent/runbooks/trusted-slack-host-access-zh.md)
