# Slack assignment registration / Slack 交办登记

This optional action belongs to the existing `rein-acp` task loop. It leaves [operator-approved GitHub creation](task-pairing.md) and native execution controls unchanged. The parent drafts a goal, observable criteria, constraints if known and the next step from a fresh direct assignment. It calls `rein_task` with `action=register_assignment` even when the request does not mention a ticket. The action cannot choose accounts, destinations, roles, assignees or dates. Registration alone grants no permission to execute.

这是 `rein-acp` 任务循环的可选动作，保留[已授权的 GitHub 建单入口](task-pairing.md)和原生执行控制。收到新的明确交办后，即使用户未提建单，主模型也从当条消息拟定目标、可验证的完成条件、已有约束和下一步，调用 `rein_task` 的 `register_assignment`。工具参数不能指定账号、目的地、身份、负责人或日期。登记不授予执行权限。

## Operator scope / 操作范围

Only enable for a dedicated private task channel whose audience may see the project and whose messages may undergo the configured Jev review. Verify the official Linear team to public GitHub repository mapping and the mirror attribution mode and author ID first. Keep the project limited to authorized work. Use a Linear API key and a read-only GitHub credential in server environment variables. Keep both identities and the following configuration private. The example is synthetic. Add the block under the enabled task loop's `plugins.entries.rein-acp.config` with `taskLoop: true` and `rein_task` available. The channel must be the primary or an additional task channel. The existing router switch `decision.allowPaidJev` must already permit review.

只为获准查看项目和使用现有 Jev 审核的专用私有任务频道开启。先核对 Linear 团队到公开 GitHub 仓库的官方同步关系及镜像归属方式和作者 ID，项目仅包含已授权工作。服务端环境变量提供 Linear API 密钥和只读 GitHub 凭据，账号和配置保密。以下均为合成示例。在 `plugins.entries.rein-acp.config` 已启用 `taskLoop: true` 和 `rein_task` 的前提下加入该配置块。频道须为主任务频道或附加任务频道，路由器的 `decision.allowPaidJev` 须已允许审核。

```json
{
  "assignmentIntake": {
    "channelId": "CDEMO001",
    "senders": ["UDEMO001"],
    "publicSyncApproved": true,
    "publicTerms": ["add", "date", "column", "to", "weekly", "report", "export", "sample", "includes", "by", "Friday", "prepare", "a", "周报", "导出", "增加", "日期列", "样例", "包含", "准备", "周五前"],
    "workspaceSlug": "demo",
    "teamId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
    "teamKey": "DEM",
    "projectId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000002",
    "linearActorId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000003",
    "repository": "demo/public",
    "repositoryId": "55",
    "githubActorId": "12",
    "syncBotId": "34",
    "linearTokenEnv": "NORI_LINEAR_KEY",
    "githubTokenEnv": "NORI_GITHUB_READ"
  }
}
```

### Mirror attribution / 镜像归属

Choose exactly one private setting. Keep `syncBotId` for an existing GitHub `Bot`. For [Linear sync through a connected account](https://linear.app/docs/github-to-linear), **replace** that field with `"syncLinearAppAuthorId": "56"` (synthetic). Supply the expected GitHub author's numeric ID as a decimal string. The reader `githubActorId` does not authorize a mirror. Both the [issue and repository list](https://docs.github.com/en/rest/issues/issues) must show `user.type=User`, that author ID and `performed_via_github_app` with numeric ID `1658531` and slug `linear-code`. Missing or inconsistent attribution cannot confirm sync. Do not infer it from the login or title. Changing modes or authors invalidates prior progress authorization. To roll back, restore the original setting and preserve the ledger.

私有配置二选一。原有 GitHub `Bot` 继续用 `syncBotId`。若 Linear 通过已关联的账号同步，把该字段**替换**为 `"syncLinearAppAuthorId": "56"`（合成示例），填入预期 GitHub 作者的十进制数字 ID 字符串。只读账号 `githubActorId` 不能证明镜像归属。工单详情和仓库列表均须返回 `user.type=User` 和预期作者 ID，且 `performed_via_github_app` 的数字 ID 为 `1658531`、slug 为 `linear-code`。归属字段缺失或不一致时不得确认同步，不能凭登录名或标题认定。切换归属方式或作者后不能沿用旧进展授权。回退时恢复原配置，保留账本。

The sender grant applies only to current members of that workspace and channel. Public terms are a project vocabulary, not ticket templates. Each field uses 2–120 characters from approved English words or Chinese terms, spaces, commas and Chinese stops. Unknown wording needs clarification. A Jev check can veto intent, accuracy or public suitability (each needs ≥0.90). No chat transcript is sent to the trackers. The private trigger must match the host's current written Slack message ID, at most ten minutes old. Queued turns without that proof, stale traffic, references, private material, questions and discussion must not open tickets.

发送者授权仅适用于该工作区和频道的当前成员。公开词表按项目配置，无需预设单据。每个字段为 2–120 字符，仅使用获准英文单词或中文词语、空格、逗号和中文句号。无法表述时应追问。Jev 分别核对交办意图、内容忠实性和可公开性，三项均须达到 0.90。不会把聊天记录提交到工单系统。触发消息必须与宿主当前写入的 Slack 消息 ID 一致，且不超过十分钟。缺少凭据的排队消息、历史消息、既有引用、私密材料、问答和讨论均不应建单。

## Find the original / 查找原单

For a follow-up, call `rein_task` with only `action=resolve_assignment`. The fresh Slack message may contain one Linear ID, a workspace issue link or an official GitHub issue link. A GitHub match requires a unique Linear attachment and the verified mirror author and origin. Conflicting event and thread bindings require clarification. Only a fresh choice such as `DEM-7` binds the selected source to an ambiguous thread. This action only reads the trackers. Return the link in the current thread. For closed or archived work, report the state and approved `Result: ` line first, or say the result is unavailable. Never infer acceptance, reopen or resume from a match.

续办时只传 `action=resolve_assignment` 给 `rein_task`。当前 Slack 消息可带一个 Linear 编号、工作区工单链接或官方 GitHub 链接。GitHub 引用必须核实唯一的 Linear 附件、镜像来源和作者。事件和线程绑定冲突时追问。多单难以区分时，等用户用新消息选定编号（如 `DEM-7`）后再绑定。此动作只读两端，在当前线程回复链接。已关闭或归档时先报告状态和词表允许的 `Result: ` 行，缺结果则说明。匹配不代表已验收或获准重开、执行。

Without a reference or binding, Jev compares the current message with approved goal, acceptance, constraints and result fields in batches of up to 64. A single clear match (≥0.90) with all others clearly different is reusable. Otherwise ask for an ID, showing at most five verified choices. Registration still checks exact drafts first and checks paraphrases before a new write. Missing approved goals or criteria, incomplete scans (over 500 issues including archived work), or uncertain comparisons block a negative finding. Authorize this additional review only for suitable projects.

无引用和绑定时，Jev 每批最多比较 64 张单，只使用当前消息和词表允许的目标、验收、约束和结果。仅唯一明确匹配（≥0.90）且其余明确无关时复用。否则请用户给出编号，最多列五个已核实候选。登记先查精确草稿，新写入前再核对改写。缺少获准目标或验收字段、含归档单超过五百张、判断存疑时均不能断定无重复。仅在允许追加审核的项目启用。

## Optional decision and worker limits / 可选的决策和主回复限额

Both options default to absent. For new mentioned text in the approved main/default room,
`assignmentIntake.decisionWindow` requires `startsAt` and `expiresAt` (epoch milliseconds,
start inclusive, end exclusive, up to 15 minutes), `model` (the existing hosted
`typesafe/jev-1.13.0` or `typesafe/jev-1.16.0`) and `maxDecisions` (1–12). Keep the existing paid
decision switch, project, mirror, private audience and sender checks. Never change a shared model
to qualify. Registration review, each comparison batch and each progress review spend one slot
before evaluation. A registration with 65 comparable candidates needs three slots. Exact resolution
can still skip comparison. The private intent database records operation and policy hashes and
window times. Overlapping changes, duplicates, missing preflight, expiry and storage failures deny
the call or result. Unknown outcomes consume their slot. Preserve the database across reloads and rollback.

With this window set, each evaluation keeps the earlier of its native timeout and the remaining
window. A deadline signal supplements caller cancellation. It can interrupt a pending connection
or retry. A late result is rejected even if cancellation fails. Each slot allows up to 32 SDK
`assertCurrent` callbacks. The transport can [resend between callbacks](../verification/acceptance-evidence.md#assignment-decision-deadlines),
and cancellation cannot undo a send. Never use these counts to approve spending. A fixed budget
requires a separate cap covering retries or a verified cost bound enforced before every send.

两个选项默认均不配置。只对获准频道中 main/default 收到的新提及文字使用
`assignmentIntake.decisionWindow`。起止为毫秒时间戳，含开始不含结束，最长 15 分钟。沿用上述
固定托管版本、付费决策开关及项目、镜像、私有受众和发送者授权，不切换共享模型。共用
1–12 次额度，登记审核、每批比较、每次进度审核在调用前各占一次。65 个可比较候选加登记审核
共需三次，精确定位仍可跳过比较。私有登记库记录操作与策略摘要和窗口时间，重载或回退时保留。
窗口重叠且策略变动、重复操作、缺少预检、过期或存储异常都会拒绝调用或结果。未知结果也占用名额。

仅配置该窗口时，每次决策取原生超时与窗口剩余时间中的较短值，同时保留调用方取消信号，
并在窗口截止时请求取消。这能中断部分等待中的连接或重试。即使取消未生效，也会拒绝过期结果。
每个名额最多允许 SDK 调用 32 次 `assertCurrent`。传输层可能在[两次检查之间重发](../verification/acceptance-evidence.md#assignment-decision-deadlines)，
已发请求无法撤回。不可据名额或检查次数放行。固定预算需要覆盖重试的独立硬限额，
或在每次发送及重发前强制执行已核实的费用上限。

To restrict the worker too, copy those four fields into `rein-router.config.slackAssignmentWindow`
and add `workspaceId`, `channelId`, `senderIds` (exact assignment sender list, all in the room's
explicit users) and `maxGatewayRequestsPerDay` (1–32, shared main UTC day, window within one day).
Require native mentions, the verified single-model `general` subscription and no fallback.
Use this instead of `slackTextWindow`. Only a fresh dispatch matched to the native user write can
start a guarded run. The original task loop still authorizes registration, resolution and enabled
progress actions. Other tools, nested dispatch and background wakes in scope are blocked.
A missing assignment tool surface fails closed. Leave both settings in place until runs settle,
then restore prior settings together and retain both ledgers. Never replay an old event.

若同时约束主回复，在 `rein-router.config.slackAssignmentWindow` 复制以上四项，添加
`workspaceId`、`channelId`、与派单授权完全一致且列入频道名单的 `senderIds` 及
`maxGatewayRequestsPerDay`（1–32，main 按 UTC 日共享，窗口不可跨日）。须开启原生提及要求，
沿用已核验的单模型 general 订阅且无回退。与 `slackTextWindow` 互斥。只接受新入站与原生用户写入
匹配的请求。登记、定位及已开启的进度动作仍由原任务循环授权。范围内其他工具、嵌套分发和后台
唤醒均拒绝，派单工具缺失也会拒绝。等运行结束后一起恢复原设置，保留两份账本，不重放旧事件。

These limits count evaluations and gateway invocations. Verify [provider terms, transport retries and uncovered paths](slack-participation.md)
independently before any funded trial. Preprocessing, untagged completions, independent plugins,
execution and subsequent review need separate coverage. A restricted run cannot prove those scenarios.

这里限制的是决策和网关调用次数。实测前须另核对[供应商条款、传输重试与未覆盖路径](slack-participation.md)。
预处理、无来源补全、独立插件、实际执行及后续审阅均须另有费用保障，不能据此验收这些场景。

### Dedicated review during a trial / 测试窗口独立审核

If main uses a floating model, opt in with the same `reviewAgentId` in **both** assignment
windows. OpenClaw resolves the decision owner's `decisionModel` through the public
`decisions.evaluate` API. Only registration, comparison and enabled progress reviews use this
owner. Slack identity, execution authority, tool calls and replies stay with main. Omit the field
from both windows to keep the original main pin check. Passive classification is unchanged.

For an existing explicit `agents.entries` roster with canonical IDs, merge the synthetic entry below
alongside main. Leave it unbound with no skills, tools, schedules or other work. Do not repurpose
another agent. In the first example remove `syncBotId` and merge the example intake fields under
`rein-acp.config.assignmentIntake`. Put the worker window under `rein-router.config.slackAssignmentWindow`.
Replace both expired intervals together. Verify the installed provider supports the pin.
A missing role, model drift or a lost paired window stops review without retrying on main.
After settlement restore both plugins and remove only the trial entry. Keep both ledgers.

共享模型为浮动版本时，可在两个派单窗口同时指定下列专用审核代理。仅登记、候选比较和已授权的
进度审核使用该代理。Slack 身份、执行权限、工具调用及回复仍归 main。不填该字段时沿用 main
的定版检查，不影响被动分类。角色缺失、版本变化或配对失效时拒绝审核，不回退到 main。

以下为合成增量。仅在已有显式归属且 ID 规范的 `agents.entries` 中追加专用条目，不替换 main，
不绑定频道、不启用技能、工具、定时任务或其他工作。首例去掉 `syncBotId`，将同名字段分别并入
ACP 的交办设置与路由器的派单窗口。同步替换两处已过期的时间，核对已安装提供方的固定版本。
待调用结束后恢复两项配置、移除本次专用条目并保留账本。

```json
{
  "agents": { "entries": {
    "nori-assignment-review": { "decisionModel": "typesafe/jev-1.13.0", "skills": [], "tools": { "deny": ["*"] } }
  } },
  "assignmentIntake": {
    "syncLinearAppAuthorId": "56",
    "publicTerms": ["add","date","column","to","weekly","report","export","sample","includes","by","Friday","prepare","a","Test","assignment","links","One","matching","issue","for","Nori","only","Check"],
    "decisionWindow": {
      "startsAt": 1780000000000, "expiresAt": 1780000060000,
      "model": "typesafe/jev-1.13.0", "maxDecisions": 2, "reviewAgentId": "nori-assignment-review"
    }
  },
  "slackAssignmentWindow": {
    "startsAt": 1780000000000, "expiresAt": 1780000060000,
    "model": "typesafe/jev-1.13.0", "maxDecisions": 2, "reviewAgentId": "nori-assignment-review",
    "workspaceId": "TSAMPLE1", "channelId": "CDEMO001", "senderIds": ["UDEMO001"], "maxGatewayRequestsPerDay": 3
  }
}
```

Two slots cover one draft review and one comparison batch. The vocabulary must cover the goal and
acceptance of closed candidates too. Missing approved evidence requires clarification.
两次额度可供一次拟单审核和一批比较。公开词表还要覆盖已关闭候选的目标和验收条件。
若缺少获准证据，须先澄清。

## Evidence and recovery / 证据与恢复

Share the persistent private `assignment-intake/intents.sqlite` across workers. Preserve it on restart and rollback. It stores hashed bindings, source UUIDs, mirror references and reply claims. Until the latest creation is confirmed and visible in the project scan, a different draft cannot create another issue.

工作进程共用持久私有库 `assignment-intake/intents.sqlite`，重启和回退时保留绑定哈希、源单 UUID、镜像引用和回执占位。最近建单未确认或尚未出现在项目查询中时，其他草稿也不能新建。

A committed claim precedes the single Linear write. For `write_unknown`, use an authorized fresh request to reconcile the original intent. Do not delete claims, replay Slack messages or create GitHub copies. The native adapter returns the Linear link to the original thread. Without a delivery receipt, report the link in the ordinary reply. At most three checks look for the one canonical attachment and the corresponding verified mirror in the target repository. Only `paired` verifies synchronization. For `sync_pending` or `conflict`, keep the source and inspect official sync. Disable by removing `assignmentIntake`. This does not delete existing issues.

持久化建单意图后只向 Linear 写一次。遇到 `write_unknown`，仅凭新授权请求核对原意图。不得删除占位、重放 Slack 消息或手工补建 GitHub 工单。原生适配器在原线程回传 Linear 链接，无送达回执时通过正常回复给出链接。最多三次核对唯一官方附件和目标仓库中的已验证镜像。仅 `paired` 表示已验证同步。遇到 `sync_pending` 或 `conflict`，保留源单，核查官方同步。移除 `assignmentIntake` 即可关闭，不删除已有工单。

## Record a blocker across sessions / 跨会话记录阻塞

Leave `assignmentIntake.progressComments` off unless the operator approves public progress comments, the enrolled Foundation backend covers this Slack workspace and both senders have project access. The flag adds two `rein_task` actions. Each takes only `action`, `detail` and `nextStep`. The same public vocabulary and Jev review apply. Never include private evidence.

仅在操作方批准公开进展评论、Foundation 后端已绑定此 Slack 工作区且两名发送者均有项目权限时开启 `assignmentIntake.progressComments`。默认关闭。两个新增动作仅接收 `action`、`detail` 和 `nextStep`，沿用公开词表和 Jev 审核，禁止填入私有证据。

1. On a newly created, verified pair, the original interactive run can call `record_blocker` when it discovers a missing input. State what the administrator must supply and what to do next. Wait for a new request.
2. In a different session, resolve the original ticket from the new message. Check the current goal, acceptance, available result, blocker and previous next step. If the sender explicitly supplies the missing input and requests continuation, use `record_unblock`. This checks current backend administrator status and the official mirror. Only a confirmed `unblocked` result supports proceeding with separately authorized work in the current turn.
3. Both comments carry opaque run references. In the private SQLite ledger, match each reference to `progress.comment` and check `source`, `run` and `phase` against the Linear UUID and native parent runs. A row proves an attempted write. Verify the actual comments too. No child task, old run, issue field or GitHub write is controlled by these actions.

1. 新建且已核对双端关联后，首次交互运行发现缺失信息时调用 `record_blocker`，说明需要管理员补充什么、下一步做什么，等待新请求。
2. 在另一会话用新消息定位原单。核对最新目标、验收条件、可见成果、阻塞与上次下一步。发送者明确补充所缺信息并要求继续时，调用 `record_unblock`，重新校验后端管理员角色和官方镜像。仅在确认 `unblocked` 后，按本轮另有的授权继续工作。
3. 用评论中的随机引用对照私有 SQLite 库的 `progress.comment`，按 `source`、`run`、`phase` 核实 Linear UUID 和两次原生主运行。占位仅证明尝试写入，还须核对实际评论。动作不控制子任务、旧运行、工单字段或 GitHub 写入。

One blocker and one response per new source are supported. Incomplete comment history (more than 100), edits to the blocker, changed task identity, conflicting snapshots or uncertain writes require manual reconciliation. Appends preserve human edits even if they race the final check. Stop on conflict and inspect both facts. Disable the flag without deleting the ledger or comments.

每张新源单支持一次阻塞及一次补充。评论超过一百条、原阻塞被编辑、任务身份变化、快照冲突或写入不确定时须人工核对。只追加评论，即使最后一次检查与人工修改并发也会保留人工内容。发生冲突时停止并核对双方事实。停用开关时保留私有库和评论。

For a fresh review, confirm the resolved pair and follow the [private review and retest procedure](task-links.md). A Slack reply alone cannot authorize sign-off. / 新送审时核对原单双端编号，按[私有验收与复测流程](task-links.md)操作。仅凭 Slack 回复不能签核。

## Execution records across private threads / 私有频道跨线程执行记录

For a settled, explicitly linked run, ask in a different thread of the same approved room
“Show the execution record for DEM-7” or “请查一下 DEM-7 的执行记录”. One Linear identifier,
Linear issue URL or configured GitHub issue URL is required. No run ID is accepted.
The host matches the fresh written message. The parent uses only `rein_task` with
`action=resolve_assignment`. The execution branch never calls Jev, records a selection,
registers work, sends a message or resumes a run. Normal Slack processing may still use a model.
The standard session-only status and control tools keep their existing scope.

在同一获准私有频道的另一线程，用一个 Linear 编号、工单链接或已配置仓库的 GitHub 工单链接询问。
识别“执行记录”“运行记录”和英文 execution/run 加 record/history/reference。此查询只认当次用户消息，
不接受模型指定的工单、运行号或身份。缺少证据时拒绝，不得转为派单、持久化选择或恢复任务。
普通 Slack 对话仍可能调用模型，查询本身不调用 Jev。

The optional `assignmentIntake.executionGrants` array belongs in private operator configuration.
Each grant authorizes exactly one project contact and the entire named Slack audience to see
the ticket references and terminal run metadata. Confirm the existing original assignment,
requester and exact managed attempt independently before granting. Never derive a link from
a timestamp, thread proximity, user claim or a single candidate. Example using synthetic values
only (expiry in Unix milliseconds, Slack timestamps as strings):

```json
[{
  "workspaceId": "TSAMPLE1", "channelId": "CDEMO001",
  "senderId": "UDEMO001", "audience": ["UDEMO001", "UBOT0001"],
  "contactId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000004",
  "projectId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000002",
  "identifier": "DEM-7", "issueId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000005",
  "githubIssue": 42, "event": "1780000000.123456", "thread": "1780000000.123456",
  "flowId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000007",
  "runId": "aaaaaaaa-bbbb-4ccc-8ddd-000000000006", "expiresAt": 1780000060000
}]
```

Require a live Foundation contact match and the full private, unshared roster including the bot
(one complete page, up to 64 IDs). The grant is the project disclosure authorization. Invalidate
it on any project access change. Both provider actors, project, source and official mirror must
still match. Only paired Nori-created registrations with original event, thread and acceptance
bindings qualify. A plugin-owned terminal SQLite Flow and its settled native spawn receipt must
agree on the owner, sender, attempt, child, runtime, scope revision and verdict. Native RunControl
uses the run ID as the task ID. Flow retention limits availability even for longer grants.
Only the ticket identifiers, canonical GitHub URL, run ID and execution status are returned.
No review verdict is inferred. Remove the grant to revoke, or remove the array to disable access.
Keep both stores intact. Remote checks and subsequent Slack delivery are not atomic.

授权前独立确认原派单、发起人和明确关联的执行。仅将上例结构放入私有配置，禁止按时间或同线程推断。
授权明确限定项目、已绑定联系人和完整频道受众（含机器人）。项目权限变化时及时撤销。
查询现场复核身份、成员、项目、官方镜像和原生执行凭据。原记录过期、授权冲突、成员变化、
选择冲突或任何验证失败均不披露。运行状态不代表验收通过。删除授权即可撤销，保留原账本。
远程核验与随后 Slack 交付之间仍有时间差。
