# Nori-Agent Operations — local OpenClaw plugin

The native plugin is separate from `vendor/openclaw` and imports only the public `openclaw/plugin-sdk/plugin-entry` seam. `rein_status` reports the development state. `rein_simulate_proposal` checks synthetic fields without granting approval; `rein_simulate_vote` runs a synthetic round with explicitly supplied rules and ballots. An explicitly configured, single-platform proposal bridge can additionally register `rein_proposal_create`, `rein_proposal_revise`, `rein_proposal_confirm` and `rein_proposal_submit`. It takes the account from OpenClaw's trusted v2 tool context and writes to a local proposal ledger. No registrar, payment, Board-vote or external publication tool is enabled. Real platform and registry adapters remain pending.

### Local activity rehearsal

Set `activityRehearsal: true` in the development plugin config to register
`rein_simulate_activity`. Omit it to disable the tool. Governance and agent profiles never
expose it. Run `node --test tests/activity-rehearsal.test.mjs` for executable examples.
Each call starts with a fresh synthetic provider. Pass invented identifiers, UTC timestamps
(`YYYY-MM-DDTHH:mm:ssZ`), an explicit time zone, local quiet hours (equal endpoints disable
them), preparation tasks with offsets in hours before the event, and chronological steps.

Within one call, `approve` permits `provision`. A retry looks up the same activity key before
creating. Only `tick` evaluates reminders. Outstanding tasks are grouped once per schedule
and lead unless explicitly snoozed. A pending handoff pauses reminders until the nominated
active Contributor accepts. Cancellation stops preparation and flags settlement for review.
The result shows projected changes and outstanding work. All identities, approvals and provider
outcomes are hypothetical. No state persists between calls and no scheduler or delivery runs.

### Activity reminder service

The optional `activityReminders` service runs separately from the simulator. It needs an
internal Slack profile, a dedicated backend caller with `activity.reminders` scope, and
a private activity that the backend has enrolled in the same pilot. It registers no chat
tool. Both the service and backend must be explicitly enabled. No production settings
are included here.

Example plugin config fragment with invented identifiers, disabled by default.

```json
{
  "activityReminders": {
    "enabled": false,
    "profileId": "main",
    "workspaceId": "T_FIXTURE",
    "pilotId": "pilot",
    "activityIds": ["00000000-0000-4000-8000-000000000001"]
  }
}
```

The gateway owns the polling lifecycle. It stores schedules and receipts under
`stateDir/rein-operations/activity-reminders.sqlite`. Keep this private directory across
restarts. To stop polling, disable the block and preserve the ledger. Previously accepted
work still requires the backend's dispatch-time permission and cancellation checks.
See the [service contract](../../docs/agent/requirements/integration-contracts.md#activity-reminder-pilot)
before enabling. Intake alone does not post to Slack.

The separate `activityReminders.slackDelivery` block defaults off. An operator must explicitly
enable it and bind `activityId` (one enrolled lowercase UUID), `botUserId`, `leadId` and
`spaceId` (an existing one-to-one IM). The [delivery contract](../../docs/agent/requirements/integration-contracts.md#optional-private-slack-delivery)
defines the separate grant, environment variables, provider checks and recovery limits.
A missing or ambiguous receipt never triggers another write. Disable this block and retain
the private ledger for review. Neither example config nor synthetic evidence enables delivery.
Run `node --test tests/activity-{reminders,delivery}-native.test.mjs` in Bash for synthetic coverage.

### Governance tools

An explicit `foundationDb` config block registers twelve database-backed tools instead of the
simulators and the proposal bridge: the reads `rein_member_status`, `rein_funds`,
`rein_poll_candidates` and `rein_vote_type_resolve`, the writes `rein_governance_proposal_submit`,
`rein_poll_open`, `rein_poll_vote` and `rein_poll_result`, the read-only field-collection tool
`rein_proposal_collect`, and the post-result feedback tools `rein_proposal_comment_suggest`,
`rein_revision_approve` and `rein_revision_apply`. The block names server environment variables for
the Supabase URL and key,
plus one for the proposal confirmation signature; no credential, project URL, Slack team ID or
private contact identifier reaches a result. Every tool reaches the database through the server-only
key over PostgREST, no tool posts a Slack message, and no tool authorizes, reserves or pays money.

The longer interface names live in the database as `<env>_rein_proposals`, `<env>_rein_polls`,
`<env>_rein_ballots`, `<env>_rein_vote_types` and `<env>_rein_proposal_revisions` with the
`<env>_rein_finalize_poll` and `<env>_rein_approve_revision` RPCs. The stable names arrived through
the committed forward migration `20260927110000_rein_governance_names.sql`, ordered after the
committed `20260927103000` migration.
That migration is **applied** to the linked project as of 2026-09-28, so the long-term names resolve
there. The transition compatibility views and RPC wrappers were removed by the later
`20260929045543_remove_stage_compatibility_objects.sql`, so only the long-term names remain. Applied
schema is not live code use: no end-to-end run has exercised these names against a real project.

`rein_governance_proposal_submit` stores a proposal only after its author has confirmed the exact version.
The first call prepares: it writes nothing and returns the canonical proposal text plus a
short-lived, server-signed `confirmationToken`. The Agent reads that text back to the proposer, and
only a second call carrying the unchanged token together with `confirmPronouncedByAuthor: true`
writes the row. The token binds the proposer and every proposal field, so an altered payload
(`proposal_confirmation_mismatch`), an expired token (`proposal_confirmation_expired`), a missing
statement or token (`proposal_confirmation_required`) and a token the server did not mint
(`proposal_confirmation_invalid`) all refuse before the database is touched. The proposal identifier
is derived from the confirmed text, so re-confirming the same version addresses the same record
instead of inserting a second proposal. The signing secret is the server-only environment variable
named by `proposalConfirmationKeyEnvVar`; it never appears in a token, a result or a log.

Slack sender identity follows D13 and is opt-in. `identityEmailMatch` is `"disabled"` by default, and
while it is disabled the reader resolves senders through the retained identity-link table and
`slackBotTokenEnvVar` is never read. Enabling it needs the governance app's bot scopes `users:read`
and `users:read.email` plus that app's bot token in the named server environment variable; a missing
or hidden profile email, an email that matches no `<env>_contact_identities` row or more than one,
and a revoked or conflicting retained link row all fail closed. The lookup ships in
`slack-email-lookup.ts` with local tests. The scopes and token are not installed or configured
today, no Slack workspace is connected, and nothing here is verified against a live workspace.

Post-result feedback follows one confirmed rule with two sides. An **ordinary** revision, one that
moves only the title or the summary, is accepted and made effective by the Agent itself: the Agent
may apply a reasonable ordinary suggestion in the caller's turn through `rein_revision_apply`,
with no separate Board approval. A **material** revision — budget, location, schedule, personnel or
the major event flow, with schedule material in the current implementation — cannot take effect
until a current director records an approval through `rein_revision_approve`; the database
trigger refuses it by name (`revision_not_approved`) until then. The tool layer limits all three
feedback calls to the approved Board channel and to a sender whose linked community record is a
current director, because the voters are the Board. The database row additionally permits an
**active Contributor** as the revision author (`author_contact_id`); that wider author set is a
database-level allowance that the registered tools do not currently expose. A comment applies
nothing. Nothing here is verified against a live Slack workspace or a live database: the tests are
local, synthetic or explicitly injected.

Manifest: `openclaw.plugin.json`. Runtime entry: `index.ts`. Artwork: `assets/icon.png` (approved Bot Icon). The source TypeScript entry is for local development; before publishing, build JavaScript, change the entry to `dist/index.js`, remove `private`, and verify the packed install. Do not publish the development package as-is.

The local `openclaw` development link uses this repository's pinned host; the peer dependency deliberately does not promise compatibility with untested future versions. Update it after compatibility verification. Plugin APIs are experimental.

New business tools belong here or in additional Nori-Agent-owned packages, never in upstream `src/` or `extensions/`. Use deterministic authorization and durable records, optional tools for side effects, and names prefixed `rein_`. A prompt, manifest declaration or user-supplied actor ID is not an authorization check. See [deployment and ten test cases](../../docs/agent/verification/implementation-and-deployment-zh.md).

See [setup](../../docs/agent/reference/setup.md) and [updating OpenClaw](../../docs/human/upstream.md).

## Event review pilot / 活动审批分流试点

Off by default. For one authorized intake window, the operator may set
`plugins.entries.rein-operations.config.proposalReviewPilot` alongside `agentProfiles` or `foundationDb`.
It requires `enabled: true`, the enrolled Slack `workspaceId`, a newly reserved Foundation `voteType`,
and UTC `opensAt` (inclusive) and `closesAt` (exclusive) with a Z suffix. The operator sets
`exceptionReviewer` to `owner` or `authorized_proxy` only for verified coverage. Absence or
`unavailable` pauses exceptions. These settings grant no role. Closing blocks further submissions
of that type in the selected workspace until Board review and a separately configured new window.
The website must separately enable the same caller, channel, workspace, round and intake window.
Intake ends no later than 24 elapsed hours before voting opens. Keep both sides disabled until
authorized. Never reuse the reserved type for ordinary submissions, including during rollback.

The collect and submit tools take `eventMaterials` for that type. Supply audience-safe facts each
time, including explicit cost, risk and endorsement declarations. Never infer a negative answer
from silence. Clarify contradictions and keep sensitive details out of the shared summary.
The draft carries only the ordinary fields. Show the full prepared facts and review destination
to the author, then repeat the original inputs and token only after explicit confirmation in a
later Slack turn from the same linked, active Contributor in the same approved channel.
Never show the token. The website stores a temporary binding on prepare and commits the proposal
and receipt together on submit. Only the dedicated `/api/agent/events-review` path handles the pilot.
It uses the existing caller, current ingress assertion and `governance.propose`. A change in facts,
assignment, route or window invalidates the preparation.

After a timeout or mismatched receipt, stop. Use `rein_governance_proposal_submit` with only
`action: "status"` and the original `proposalId`, even after restart or intake closure. This requires
`governance.read` and the author's current binding. Share only with the author in the approved
audience. Missing evidence means unknown. Never retry automatically, switch to ordinary submission
or infer a decision. Only `approved` records independent non-budget approval. Board selection
requires a released result. Nothing here authorizes payment, opens a round or sends a notification.

默认关闭。在插件配置的 `agentProfiles` 或 `foundationDb` 同级设置 `proposalReviewPilot`。
仅在获授权的窗口填写 `enabled: true`、已登记的 Slack 工作区、网站新预留的提案类型及带 Z 的起止时刻，
含开始、不含结束。仅在已核实负责人或获授权代理可处理时设置 `exceptionReviewer` 为
`owner` 或 `authorized_proxy`。缺省或 `unavailable` 暂停例外。配置不授予角色。
网站须另行核实调用方、频道、工作区、轮次和相同的收件窗口，最迟提前 24 小时截止。
逾期经董事会复核后另开新轮。授权前两端保持关闭，回退时也不得将预留类型改走普通提交。

收集和提交都需重新提供 `eventMaterials`，草稿只携带常规字段。费用、风险、背书须明确，
有矛盾先澄清，不从沉默推断，不在共享摘要中写敏感细节。向作者展示完整材料和分流去向，
待仍有贡献者资格的同一绑定作者在原频道后续明确确认后，用原输入及令牌提交。不得展示令牌。
试点仅用 `/api/agent/events-review`，凭当前 Slack 断言和原有 `governance.propose` 权限准备及提交。
准备只建立临时绑定，提交时由网站一并保存提案和回执。材料、指派、去向或窗口变化须重新准备。

超时或回执不符时停下，仅用 `action: "status"` 和原 `proposalId` 调用 `rein_governance_proposal_submit`。
重启或截止后仍可凭原作者当前绑定与 `governance.read` 查单。仅在获准范围向原作者报告。
缺回执表示未知，不自动重试、不降级提交。仅 `approved` 表示无预算提案已独立获批。
董事会入选须有获准发布的结果。上述状态均不授权支出，不开票或发送通知。
