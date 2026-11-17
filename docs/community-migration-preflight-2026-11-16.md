# 社区入口迁移：预检、真实入口与阻塞证据（2026-11-16）

追踪 #57 / SA-M0-01–09；负责人 Codex（运行时核实 GPT-6 Astra High）。
**状态：迁移未完成，未切换拓扑。** 已执行真实 Slack、Discord 用户入口基线、
受限生产备份与隔离恢复检查。未把服务健康、Bot 确认表情、API 调用或合成探针冒充迁移验收。
本文时间为 America/Los_Angeles（PST），备份目录名使用 UTC。

## 授权与当前版本

本任务明确授权必要部署、切换、重启、备份/回滚及少量标记测试消息；没有沿用旧任务的
“无部署/发送授权”限制。停止切换的原因是已复现的产品/SDK 缺口，不是缺少例行批准。
保留自动记忆、原生渠道和已有功能、不修改 vendor、不重写记忆引擎的要求仍然适用。

开始时线上为 `64d0ff1649844916ee4006edeb00574110e0cf33`，checkout 干净。
期间另一个已授权流程合并 #92，现有 updater 自动部署了仅文档提交
`bbba1faca24642f701003a7d7fcc34620bac52b5`，03:28:21 完成健康检查。
这不是本迁移的部署，也不是共享 Gateway 切换。OpenClaw 前后均为
`4a11f89e840b2bb3eedcad2820ab25b8520905b6`。
03:26:26–03:27:42 的服务排空/停止影响了首条 Slack 测试的延迟；03:28:25 Socket Mode 重连。
排空日志还记录一个既有 Cron 被中断；本任务未重放它，也未操作其业务状态。

共享本地 checkout 被任务续接对话推进至 `0366b1f`、分支 `codex/task-continuation-controls`。
本任务未提交、合并、部署该续接修改，亦未清理已有 PRD、新闻技能和调查改动。
仅新增本记录并在四份跟踪文件中添加独立条目。

| 项目 | 实际线上基线及结束拓扑 |
| --- | --- |
| Slack | `nori-slack`，18791，`runtime/openclaw/openclaw.json`；main 显示 Nori · Slack 主助手 |
| 开发绑定 | `[redacted-channel-or-user]` 优先绑定 `nori-development`，显示 Nori · 开发沙箱；SSH sandbox 保留 |
| Discord | `nori-discord`，18793，`runtime/discord-catalog-prod/openclaw.json`；仍为隐式 main，尚非 nori-community |
| 工作区 | 两个主入口仍指向同一 `workspace`；不能把双进程或该路径说成隐私边界 |
| DM | 两平台当前 `dmPolicy: disabled`，`session.dmScope` 未设置；未开放 DM 来完成测试 |
| 内部记忆路径 | 两配置均含全局 `memory.search.extraPaths` 内部运维文档；Community 的空数组不能覆盖该继承 |
| Router | 两配置未启用 scopedPolicies；general/quick/research 指向 DeepSeek Flash High；未擅自修改路由/额度 |

## 已执行的真实用户入口基线

从 Chrome 中已登录的真实用户界面触发，随后读回 Bot 回复，并只按合成测试标识查原生存储。
Discord 初始登录过期，用户重新登录后由本 agent 继续发送和核验，没有让用户代测。

| 用例 | 实际结果与可核对证据 | 验收边界 |
| --- | --- | --- |
| Slack 主助手 `COMMUNITY-20261116-S1` | 03:26:30 发出；03:31:41 回复 `17×19=323`。原生 main store 记录 `exec` 执行 `python3 -c 'print(17*19)'`，toolResult 非错误。[输入]([redacted-source])、[回复]([redacted-source])。 | 普通聊天及只读工具基线通过。回复在原频道顶层；虽然提示要求在线程，原消息线程没有回复，不能宣称逐线程交付通过。未测后台委派。 |
| Slack 开发绑定 `COMMUNITY-20261116-DEV` | 03:30:56 发出；03:31:28 收到原线程 `23×29=667`。原生 nori-development store 记录 exec 和非错误 toolResult。[测试线程]([redacted-source])。 | 独立开发绑定及本次线程目的地通过；不是完整 ACP 开发验收。 |
| Discord 社区 `COMMUNITY-20261116-D1` | 03:31 发出并回复。原生 Discord main store 记录 `openclaw:rein-operations:rein_resources_search`、`rein_events_search`；回复提供三个学习入口，明确本次未匹配未来活动。[Bot 回复]([redacted-source])。 | 正常社区问答与目录调用已观察。管理员身份不能替代不合格用户拒绝测试；不据此证明所有 backend 字段权限。 |
| Discord 原生交互/公开附件 | 同一问题明确询问公开来历资料。Bot 回复称按钮/表单未开、无法发送文件附件，未交付附件。配置 guild 工具表保留 message，却无 read。 | 本场景未通过交付验收；Bot 自述不是实际 attachment transport 失败证明，未将原生发送能力判为不可用。 |
| 有效模型/用量 | 三项测试的实际 assistant 记录均为 `rein-magpie` → `bailian-token-plan/deepseek-v4.1-flash:high`，存在 input/output/cache/usage 记录。Discord session_windows 仍显示旧 Qwen，说明必须看实际调用。 | Community Qwen-first、thinking-off、一次受限升级并恢复未满足；原生 usage 存在不等于 Axiom 对账、配置额度或 80% 告警通过。 |

每个测试只发送一次，观察到各一份最终结果；两个独立 systemd consumer 各负责原有渠道，
本任务没有启动额外 Bot。该观察不构成所有并发/恢复场景下 exactly-once 的证明。
没有向公共频道发送攻击性请求、凭据或私密 canary。截图仅存本机临时目录，不提交真实频道内容到仓库。

## 迁移停止条件：私有记忆缺口仍存在

实际运行 `.toolchain/node_modules/.bin/node scripts/probe-native-owner-scope.mjs`，exit 0。
这是**成功复现缺口**：DM A/B、DM/public、不同 bot account 的 session key 分开；
同一 public room/thread 共享历史符合已确认范围。可是同一个合成 `source: memory` hit 在
`visibility: self` 下，对 A DM、B DM、public 均原样返回。
输出 `workspaceMemoryHitsFilteredBySenderOrAudience:false`、
`privateRecallWithExplicitDmScope:false`、`sharedGatewayCutoverReady:false`。
未读取或投放真实私人记忆；不声称发生了真实数据泄漏。

固定 pin 的具体边界：

- `extensions/memory-core/src/session-search-visibility.ts` 仅对 transcript hit 应用 session 可见性，
  普通 workspace memory 不具备 sender/audience ACL。
- `src/plugins/registry-contribution-types.ts` 的 MemoryFlushPlanResolver 只有 cfg、时间和窗口；
  `extensions/memory-core/src/flush-plan.ts` 统一写 `memory/YYYY-MM-DD.md`。
- 原生直接记忆读取同样缺调用者 audience；旁挂 corpus supplement 不能限制已有 recall/flush。
  只隔离 session、改 prompt、关闭自动记忆或复制个人 workspace 均不能满足本次要求。

官方最新已只读核实至 `97427b800378e88d1f58de00a7af6ddad1172440`
（提交时间 2026-11-16T11:25:17Z）：
[MemoryAudience](https://github.com/openclaw/openclaw/blob/97427b800378e88d1f58de00a7af6ddad1172440/src/plugins/memory-provider-types.ts)、
[Knowledge 自动 flush](https://github.com/openclaw/openclaw/blob/97427b800378e88d1f58de00a7af6ddad1172440/extensions/knowledge/src/memory-flush.ts)
已存在；但 [memory-runtime](https://github.com/openclaw/openclaw/blob/97427b800378e88d1f58de00a7af6ddad1172440/src/plugins/memory-runtime.ts)
仍解析单个全局 `plugins.slots.memory`，没有按 agent 选 provider 的现成接口。
直接选择 Knowledge 会改变 main 的 memory-core 功能，不是透明升级。最新源码未构建或部署。

窄上游路径是按可信 agent 配置解析 memory provider，并统一覆盖工具、自动 recall/flush、
维护/生命周期和 CLI/Gateway 查询，让 main 保持 memory-core、Community 使用 audience-aware provider。
随后还须验证非 owner DM、public、reset/restart 与授权连续性。未实现或发布该上游扩展，
也未以自制全局 multiplexer 接管记忆集成。#55 保持阻塞。

## 备份与恢复演练

首次两次预检备份因 updater 的非阻塞锁拒绝而退出，无源数据修改。
诊断确认锁由正在完成 #92 部署及回滚材料清理的进程持有；未强停、删锁或删事务。
进程结束后，在同一更新锁内完成受限备份：

- `/home/ubuntu/nori-releases/community-preflight-20261116T113251Z`，root-only 0700。
- 备份两套 config/launcher、host updater/Caddy/service 配置，以及 7 个原生全局/agent 数据库。
  使用 SQLite online backup，不复制活动 WAL 文件；7/7 `integrity_check=ok`。
- 恢复到全新 `community-preflight-20261116T113251Z-restore-rehearsal`，22 个文件字节一致，
  7/7 数据库完整性与声明的历史/任务行数一致。未把恢复目录激活，未启动其 Bot。
- Slack 全局快照：74 task_runs、33 task_delivery_state、26 flow_runs、10 Cron；
  task 状态为 cancelled 11 / failed 4 / running 1 / succeeded 57 / timed_out 1。
  Discord 全局：0 task/flow、2 Cron。Slack main 52 session_windows、development 22；Discord main 4。

**范围限制**：这是在线逐库预检快照，不是跨数据库原子切换恢复点；未包含完整凭据、
所有 workspace 文件或媒体资产，不能据此宣称生产灾难恢复完成。服务运行中 session 数量会随原生
维护/新测试变化；未据计数差异推断丢失，也未改归属。原生 portable backup 会清除 delivery queue，
因此它也不能直接冒充无重复交付的迁移续接点。

实际切换前仍须：在持锁且无未知执行结果时排空两个入口、保存完整停服状态与配置，
验证 owner/source/destination 映射及所有状态资源；停旧 Discord consumer 后才启动共享 consumer。
若配置校验、隐私 canary、实际入口、目的地或 consumer 唯一性失败，立即停止共享 consumer，
保留失败后状态，恢复经验证的旧配置/服务与对应未转换状态；对测试期间新增结果先对账，
不能用旧快照覆盖新结果或重放未知副作用。完整切换/回滚尚未执行，因为前置隐私门槛未通过。

## 检查、剩余范围与下一步

- 55 个定向测试通过：community tools/workspace/scoped router 47 + usage/admission 8；0 失败、0 跳过。
- 原生 owner-scope 诊断通过，结果明确为 cutoverReady=false。公共 seed 已准备到本机临时目录，
  8 个公开资产，`activationReady:false`；没有投放到线上。
- #54 已由负责人按当前范围关闭，不恢复严格 deadline 或 Community 并发子代理要求。
- #56 的 scoped policy 仍主动拒绝 attachments/auxiliary simple completion；#67 的一次受限动态升级
  还不能由旧确定性 scoped 路由替代；#68 的渠道归属/Axiom/告警也不能由已有日报自动推定。
- 未执行：共享 Gateway 后的双账号 DM/public/跨 Agent/任务结果权限、受限用户 backend 拒绝、
  链接身份跨平台隔离、完整附件/后台能力、手动选模保持、额度耗尽及重启、全量用量对账、
  停服迁移历史/任务归属与实际回滚。上述均保持 pending，不勾选通过。

下一步先解决保持主助手能力的原生记忆隔离接口，再实现/核验附件、后台与 Qwen 升级路径和额度，
基于新的精确版本刷新停服备份与候选配置，随后继续由 agent 完成真实双账号验收和切换。
无需用户重新批准既有迁移范围；如需第二个真实非特权测试身份，在实际使用前确定可用登录。
