# Slack assignment registration / Slack 交办登记

This optional action belongs to the existing `rein-acp` task loop. It leaves [operator-approved GitHub creation](task-pairing.md) and native execution controls unchanged. The parent drafts a goal, observable criteria, constraints if known and the next step from a fresh direct assignment. It calls `rein_task` with `action=register_assignment` even when the request does not mention a ticket. The action cannot choose accounts, destinations, roles, assignees or dates. Registration alone grants no permission to execute.

这是 `rein-acp` 任务循环的可选动作，保留[已授权的 GitHub 建单入口](task-pairing.md)和原生执行控制。收到新的明确交办后，即使用户未提建单，主模型也从当条消息拟定目标、可验证的完成条件、已有约束和下一步，调用 `rein_task` 的 `register_assignment`。工具参数不能指定账号、目的地、身份、负责人或日期。登记不授予执行权限。

## Operator scope / 操作范围

Only enable for a dedicated private task channel whose audience may see the project and whose messages may undergo the configured Jev review. Verify the official Linear team to public GitHub repository mapping and its actual mirror bot ID first. Keep the project limited to authorized work. Use a Linear API key and a read-only GitHub credential in server environment variables. Keep both identities and the following configuration private. The example is synthetic. Add the block under the enabled task loop's `plugins.entries.rein-acp.config` with `taskLoop: true` and `rein_task` available. The channel must be the primary or an additional task channel. The existing router switch `decision.allowPaidJev` must already permit review.

只为获准查看项目和使用现有 Jev 审核的专用私有任务频道开启。先核对 Linear 团队到公开 GitHub 仓库的官方同步关系和实际镜像机器人 ID，项目仅包含已授权工作。服务端环境变量提供 Linear API 密钥和只读 GitHub 凭据，账号和配置保密。以下均为合成示例。在 `plugins.entries.rein-acp.config` 已启用 `taskLoop: true` 和 `rein_task` 的前提下加入该配置块。频道须为主任务频道或附加任务频道，路由器的 `decision.allowPaidJev` 须已允许审核。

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

The sender grant applies only to current members of that workspace and channel. Public terms are a project vocabulary, not ticket templates. Each field uses 2–120 characters from approved English words or Chinese terms, spaces, commas and Chinese stops. Unknown wording needs clarification. A Jev check can veto intent, accuracy or public suitability (each needs ≥0.90). No chat transcript is sent to the trackers. The private trigger must match the host's current written Slack message ID, at most ten minutes old. Queued turns without that proof, stale traffic, references, private material, questions and discussion must not open tickets.

发送者授权仅适用于该工作区和频道的当前成员。公开词表按项目配置，无需预设单据。每个字段为 2–120 字符，仅使用获准英文单词或中文词语、空格、逗号和中文句号。无法表述时应追问。Jev 分别核对交办意图、内容忠实性和可公开性，三项均须达到 0.90。不会把聊天记录提交到工单系统。触发消息必须与宿主当前写入的 Slack 消息 ID 一致，且不超过十分钟。缺少凭据的排队消息、历史消息、既有引用、私密材料、问答和讨论均不应建单。

## Evidence and recovery / 证据与恢复

Share one persistent private state directory across workers. Preserve `assignment-intake/intents.sqlite` on restarts and rollback. It stores hashed bindings, source UUIDs, mirror references and reply claims. The lookup checks the authorized team and project, including archived issues. Only one exact normalized draft is reused. Conflicting event, thread, request, goal or acceptance bindings require clarification. This conservative match does not resolve arbitrary paraphrases. A lookup exceeding five pages of 100 cannot establish uniqueness.

所有工作进程共用持久私有状态目录。重启或回退时保留 `assignment-intake/intents.sqlite`，其中记录绑定哈希、源单 UUID、镜像引用及回执占位。查重范围为授权团队和项目，包含归档工单。仅复用规范化后唯一匹配的草稿。消息、线程、请求、目标或验收绑定冲突时需澄清，不能保证任意改写均可匹配。超过五页、每页一百条的查询无法证明唯一性。

A committed claim precedes the single Linear write. For `write_unknown`, use an authorized fresh request to reconcile the original intent. Do not delete claims, replay Slack messages or create GitHub copies. The native adapter returns the Linear link to the original thread. Without a delivery receipt, report the link in the ordinary reply. At most three checks look for the one canonical attachment and the corresponding bot-created issue in the target repository. Only `paired` verifies synchronization. For `sync_pending` or `conflict`, keep the source and inspect official sync. Disable by removing `assignmentIntake`. This does not delete existing issues.

持久化建单意图后只向 Linear 写一次。遇到 `write_unknown`，仅凭新授权请求核对原意图。不得删除占位、重放 Slack 消息或手工补建 GitHub 工单。原生适配器在原线程回传 Linear 链接，无送达回执时通过正常回复给出链接。最多三次核对唯一官方附件和目标仓库中的机器人镜像。仅 `paired` 表示已验证同步。遇到 `sync_pending` 或 `conflict`，保留源单，核查官方同步。移除 `assignmentIntake` 即可关闭，不删除已有工单。
