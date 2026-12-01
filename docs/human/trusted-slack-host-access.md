# 🔐 Review Slack host access

1. **Identify the caller.** Check Slack account and channel admission and the agent using the trusted development profile.
2. **Inspect protected paths and guidance.** Review host permissions and the accident guard configuration. The guard catches a limited set of accidental operations: deletions everywhere, and, with `readProtection`, reads or copies of runtime state, credentials and plugin source outside the development channel and the operator main session. The operating guidance is native Slack channel `systemPrompt`; `--check` lists channels that would miss it.
3. **Verify recovery.** Run the local regression and confirm the private configuration backup is available before changing the profile.

```sh
node --test tests/host-guard.test.mjs tests/host-guard-read.test.mjs tests/trusted-slack-guidance.test.mjs
node scripts/configure-trusted-slack-guidance.mjs --config <private openclaw.json> --check
```

[English](trusted-slack-host-access.md) · [中文](trusted-slack-host-access-zh.md) · [Configuration and scope / 配置与适用范围](../agent/runbooks/trusted-slack-host-access.md)
