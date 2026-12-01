# Plugin architecture / 插件架构

🧭 [Handbook / 维护手册](README.md)

📍 **Trace a feature / 追踪一个功能**

1. Find the package below and open its entry point. / 在下表找到对应的包并打开入口。
2. Follow `register` to the tool, hook or service. Check its configuration in `openclaw.plugin.json`. / 从 `register` 追踪到工具、钩子或服务，核对清单中的配置。
3. Check callers and tests before changing a contract. Shared libraries live in `packages/`; Slack and Discord use the native OpenClaw channel plugins. / 修改接口前检查调用方和测试。共享库在 `packages/` 下；Slack 和 Discord 使用 OpenClaw 原生渠道插件。

| Package / 代码入口 | Responsibility and review boundary | 职责与审查重点 |
| --- | --- | --- |
| [rein-operations](../../plugins/rein-operations/index.ts) | Registers proposal, governance, identity and community tools. Check backend authority, channel scope and simulator configuration. | 注册提案、治理、身份和社区工具。核对后端授权、频道范围和模拟配置。 |
| [rein-router](../../plugins/rein-router/index.ts) | Routes models through Magpie and applies scoped selection and fallback policy. An opt-in (`larkDevelopmentGroup`, off in production) lets one internal Lark group delegate to the `nori-development` sandbox. Check channel context and provider billing declarations. | 通过 Magpie 路由模型，按上下文选模与回退。可选开启 `larkDevelopmentGroup`（线上未开启），让一个内部 Lark 群委派任务给 `nori-development` 沙箱。核对频道上下文及供应商计费声明。 |
| [rein-acp](../../plugins/rein-acp/index.ts) | Provides trusted Slack task controls and the legacy bounded ACP controller. Continuation reaches Flow storage, owner wakes and native run control only through `flow-store.mjs`, `waker.mjs` and `run-control.mjs`. Check caller, task ownership and restart recovery. | 提供受信 Slack 任务控制及旧版受限 ACP 控制器。continuation 只通过 `flow-store.mjs`、`waker.mjs` 和 `run-control.mjs` 访问 Flow 存储、owner 唤醒和原生 run 控制。核对调用者、任务归属和重启恢复。 |
| [isolation-core](../../packages/isolation-core/) | Library, not a plugin: scoped sessions, member notes and turn control kept for a future native-hook implementation. No gateway loads it today. Check `tests/isolation-core.test.mjs` when changing scope keys or stored notes. | 库，不是插件：保留会话隔离、成员笔记和对话轮次控制，供以后基于原生 hook 重新实现隔离。目前没有网关加载它。修改隔离键或笔记存储时检查 `tests/isolation-core.test.mjs`。 |
| [rein-host-guard](../../plugins/rein-host-guard/index.ts) | Blocks literal deletions of protected host paths before `exec` and `apply_patch` run (`before_tool_call` only). Its optional `readProtection` also refuses reads, listings and copies of runtime state, credentials and plugin source outside exempt sessions (development channel, operator main session). Slack operations guidance is native channel `systemPrompt` from [the template](../../templates/trusted-slack-operations.md). Review protected paths and guard scope. | 仅通过 `before_tool_call` 在 `exec` 和 `apply_patch` 执行前拦截对受保护主机路径的字面删除；可选的 `readProtection` 还会在豁免会话（开发频道、运维主会话）之外拒绝读取、列出或复制运行状态、凭据和插件源码；Slack 运维指引改由[模板](../../templates/trusted-slack-operations.md)写入原生频道 `systemPrompt`。核对受保护路径及防护范围。 |
| [rein-run-stop](../../plugins/rein-run-stop/index.ts) | Lets admitted channel participants stop the active run of their own thread with a native stop word (`before_dispatch` only); grants no other command. Check session scope and that command-authorized senders keep native fast abort. See [run stop](../agent/reference/run-stop.md). | 让已获准入的频道成员用原生停止词中止自己所在 thread 正在运行的任务（仅 `before_dispatch`），不授予其他命令。核对会话范围，以及命令授权用户仍走原生快速中止。见 [run stop](../agent/reference/run-stop.md)。 |
| [rein-cron-alert-format](../../plugins/rein-cron-alert-format/index.mjs) | Formats native cron failure and recovery messages for the configured Slack destination. Check destination matching and ordinary message delivery. | 为指定 Slack 目标格式化定时任务失败与恢复通知。核对目标匹配和普通消息投递。 |
| [rein-slack-acknowledgements](../../plugins/rein-slack-acknowledgements/index.mjs) | Records expected Slack acknowledgements and observed receipts. Review workspace filtering and evidence recorded in the ledger. | 记录预期的 Slack 确认及观测到的回执。检查工作区过滤与台账证据。 |
| [rein-lark-workspace](../../plugins/rein-lark-workspace/index.mjs) | Adds Lark Base, Sheets, Calendar and Tasks tools for `main` in allowlisted internal Lark groups, and gates native `feishu_*` tools to the same groups and senders (`before_tool_call`, priority 900). The host loads an installed copy from `/opt/nori-lark-workspace`, so merging does not update it. Check group and sender admission, the `lark-internal` account boundary and path-parameter validation. | 为内部 Lark 白名单群中的 `main` 增加多维表格、表格、日历和任务工具，并把原生 `feishu_*` 工具限制在同样的群和发送者（`before_tool_call`，优先级 900）。主机从 `/opt/nori-lark-workspace` 的安装副本加载，合并不会更新它。检查群和发送者准入、`lark-internal` 账号边界及路径参数校验。 |
| [rein-member-introductions](../../plugins/rein-member-introductions/index.ts) | Recalls public introductions collected by the daily onboarding job for current members. Usage rules live in the tool description and the `member-introduction-recall` skill; it registers no prompt hook. Check membership and visibility. | 为当前成员检索每日入群任务收集的公开自我介绍。使用规则写在工具描述和 `member-introduction-recall` skill 中，不注册提示词 hook。检查成员资格和内容可见性。 |
| [rein-partnership](../../plugins/rein-partnership/index.ts) | Coordinates Lobster approval of an exact draft and mail to a designated test recipient. Review approval binding, retries and receipts. | 协调 Lobster 对指定草稿的人工审批及向指定测试收件人的发信。检查审批绑定、重试与回执。 |

## Shared paths / 共用目录

| Path / 路径 | How to review / 审查方法 |
| --- | --- |
| `vendor/openclaw/` | Pinned read-only runtime. Review a pin update against affected SDK consumers. / 固定版本的只读运行时。更新指针时检查使用相应 SDK 的插件。 |
| `workspace/`, `workspace/skills/` | Runtime guidance and channel-independent skills. Check what enters prompts or memory and which tools can act. / 运行指引及跨频道技能。检查进入提示词或记忆的内容，以及实际可执行的工具。 |
| `templates/community-agents.md` | Community `AGENTS.md`, including the always-on public facts and reply voice. Merging does not update the live copy: the root-owned seed is replaced manually under the updater lock. / 社区 `AGENTS.md`，含始终生效的公开事实和回复语气。合并不会更新线上副本：root 所有的 seed 需在更新器锁内手动替换。 |
| `config/`, `templates/`, `scripts/`, `deploy/` | Trace example settings through setup and deployment to the package that reads them. / 从示例配置沿初始化和部署流程追踪到读取配置的插件。 |
| `tests/`, `evals/`, `.github/` | Identify exercised packages and inspect skipped checks. / 确认覆盖的插件并检查跳过的验证。 |
| `web/dashboard/` | Trace dashboard actions through their backing service to the relevant runtime or plugin. / 从管理面板操作沿后端服务追踪到相应运行时或插件。 |

For example, a PR changing only `packages/isolation-core/scope.mjs` directly modifies one package. No plugin imports it today, so review its unit tests and any new caller before approving. A configuration-only PR can affect a plugin even when the direct list is empty.

例如，只修改 `packages/isolation-core/scope.mjs` 的 PR 直接改动一个包。目前没有插件引用它，审查时核对它的单元测试和新增的调用方。仅修改配置的 PR 即使直接改动列表为空，也可能改变插件行为。
