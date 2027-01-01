# Nori-Agent implementation roadmap

Refs #68 · SA-OBS-02 · 2027-01-01 PST · Codex. [Native usage counters](acceptance-evidence.md#native-usage-counters) passed offline checks. Live acceptance remains open. / 原生用量缺项及冲突的离线验证通过，真实验收仍开放。

Refs #68 · SA-OBS-02 · 2027-01-01 PST · Codex. [Image usage conflicts](acceptance-evidence.md#image-usage-conflicts) passed synthetic checks. Live image and retry evidence remains open. / 图片计量冲突通过合成验证，真实图片和重试仍待验收。

Refs #193 · SA2-TASK · 2027-01-01 PST · Codex. [Pair changes](acceptance-evidence.md#linked-issue-attachment-changes) now block ambiguous status writes in synthetic tests. Preservation awaits a new environment. / 配对变化的合成回归通过，双方状态保留仍待新环境验收。

Refs #216 · SA2.1 · 2026-12-31 PST · Codex · [Linear review reads](acceptance-evidence.md#linear-review-reads) passed on four synthetic pairs with the corrected candidate. Scenario 6 remains open. / 修正后的候选客户端通过四组合成工单只读核验。场景 6 仍开放。

Refs #193 · SA2-TASK · 2026-12-30 PST · Codex. [Concurrent edits](acceptance-evidence.md#concurrent-edits-on-a-linked-pair) exposed a missed conflict. Local regression passed. Fresh acceptance remains open. / 实测发现并发冲突漏报，本地回归通过，待新测试对验收。

Refs #196 #199 · 2026-12-30 PST · Codex. [Passive Slack decision owner](acceptance-evidence.md#passive-slack-decision-owner) passed synthetic checks. Cost and live delivery remain open. / 被动参与独立分类角色已通过合成验证，费用和真实投递仍待核实。

SA2.1 / #212 · 2026-12-29 PST · Codex. [Window-scoped review owner](acceptance-evidence.md#assignment-review-owner) passed synthetic checks. Live cost and assignment evidence pending. / 派单窗口独立审核角色通过合成验证，待实测费用与派单链路。

R28 / Discovery · 2026-12-28 PST · Codex. Resolve CMO tool aliases at dispatch, require a completed search and surface silent failures. Local checks passed. Verify native dispatch in CI and observe the next scheduled run.

SA-OBS-02 · 2026-12-27 PST · Codex. [Daily API estimates](acceptance-evidence.md#daily-api-estimates) validated locally. Live image counters pending. / 日报官方 API 估价已本地验证，待真实生图回执验收。

Refs #190 · SA2 scenario 1 · 2026-12-26 PST · Codex. [Authorized execution lookup](acceptance-evidence.md#authorized-slack-execution-lookup) passed synthetic checks. Ordinary Slack acceptance remains open. / 已合成验证跨线程授权查询，普通用户真实验收仍开放。

Refs #154 · AC05–07 · 2026-12-26 PST · Codex. [Events pilot preflight](acceptance-evidence.md#events-pilot-policy) passed locally. [Foundation #74](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/pull/74) shipped disabled. [Private ingress](../requirements/integration-contracts.md#private-events-ingress-remains-blocked) and live acceptance remain blocked. / 后端已上线，试点关闭。私信缺原始签名和入队前隔离，真实验收未通过。

v2 / #196 · 2026-12-26 PST · Codex. Scenarios 5–6 remain open. [Native text spending limits](acceptance-evidence.md#slack-text-window) passed synthetic tests. End-to-end cost controls and multilingual Slack evidence pending. / 场景 5–6 仍开放。原生文字调用限额通过合成测试，待补全链费用控制和多语言实测。

SA2 scenario 7 · Refs #197 · 2026-12-26 PST · Codex. [Thread binding and attachment checks](acceptance-evidence.md#slack-thread-attachment-receipt) added. Live acceptance remains open. / 新增线程绑定和附件检查，线上验收仍开放。

SA-M3 / Refs #237 · 2026-12-29 PST · Codex. [Administrator test thread](../reference/partnership-workflow.md#isolated-administrator-test) passed synthetic isolation and rollback checks. Native CI and administrator clicks pending.

SA-M3 / Refs #237 · 2026-12-26 PST · Codex. [Fixed Slack test draft](../reference/partnership-workflow.md#optional-fixed-draft-in-a-test-thread) passed local synthetic checks. Native CI passed on 30cb4a45. Three human clicks remain pending.
固定测试草稿已通过本地合成验证和 30cb4a45 原生 CI，仍待三次本人点击。

#153 · AC01–07 · 2026-12-25 PST · Codex. [Isolated identity checks passed](acceptance-evidence.md#slack-identity-and-proposal-decisions). Missing budget fields and failed poll lookups block release. / 身份隔离验证通过，金额和币种缺失、轮次读取失败，暂不放行。

SA2.1 / #217 · December 25, 2026 (PST) · Codex. Scenario 7 passed [synthetic publication checks](../../../tests/assignment-privacy.test.mjs). Live Slack and tracker evidence pending. / 场景 7 通过合成公开范围测试，待真实 Slack 和双端工单验收。

SA-M0-04/07 · #224 · 2026-12-25 PST · Codex. Added a synthetic [deletion probe](../../../scripts/probe-community-session-memory.mjs). Native explicit forget passed on 3a7d24af. Passive replacement indexing remains open. Two independent people still required for linked identity and private task acceptance. / 新增合成删除探针，3a7d24af 原生显式遗忘验证通过，新会话自动索引待验。跨平台身份和私人任务仍待两人独立验收。

SA2.1 / #216 · December 25, 2026 (PST) · Codex. [Original-ticket review](../reference/task-links.md) passed synthetic tests. Scenario 6 still needs the assigned human reviewer and live pair. / 原单验收通过合成测试。场景 6 仍待指定真人与真实双端工单验收。

SA2.1 / #215 · December 25, 2026 (PST) · Codex. [Cross-session blocker comments](../reference/assignment-intake.md) passed synthetic checks. Scenario 5 awaits authorized live acceptance. / 跨会话阻塞评论通过合成验证，场景 5 待授权实测。

SA2.1 / #214 · December 25, 2026 (PST) · Codex. Scenario 4 passed [synthetic recovery checks](../../../tests/assignment-recovery.test.mjs). Authorized live acceptance remains open. / 场景 4 通过合成恢复测试，仍待授权实测。

SA2.1 / #213 · December 25, 2026 (PST) · Codex. [Original ticket lookup](../reference/assignment-intake.md) passed synthetic checks. Scenario 3 awaits authorized live acceptance. / 原单查找通过合成验证，场景 3 仍待授权实测。

SA2.1 / #212 · December 25, 2026 (PST) · Codex. [Linear app attribution](../reference/assignment-intake.md) passed synthetic checks. Live pairing remains open. / 官方应用代用户同步已通过合成验证，真实配对待验收。

SA2.1 / #212 · December 25, 2026 (PST) · Codex. Opt-in [Slack assignment registration](../reference/assignment-intake.md) passed synthetic checks. Live scenario 2 pending. / 可选 Slack 交办登记通过合成验证，场景 2 待真实验收。

SA-M0-05/06/07 · SA-OPS-01 / #56 · December 25, 2026 (PST) · Codex. Added [native cancellation checks](acceptance-evidence.md#auxiliary-inference-and-run-ownership) for #229. Community activation remains open. / 新增原生取消顺序检查，供 #229 核对。社区开放验收尚未完成。

SA-M0-05/06/07 · SA-OPS-01 / #56 · December 25, 2026 (PST) · Codex. Partial. Auxiliary route restrictions and foreground receipts passed offline checks. A late first dispatch without cancellation still needs trusted run attribution. See [evidence](acceptance-evidence.md#auxiliary-inference-and-run-ownership). / 部分通过。辅助路由限制及前台请求归属已离线验证。未取消的迟到首次调用仍缺可信运行标识。

SA-S07 / #221 · December 25, 2026 (PST) · Codex. Scoped media admission, late Cron results and model budgets passed [offline regression tests](../../../tests/scoped-router.test.mjs). Keep open for native memory maintenance, permitted media and provider evidence alongside #55, #56 and #67.

SA-ROUTE-01/02 · SA-COST-01 / #67 · December 25, 2026 (PST) · Codex. Flash-only Community and Slack manual selection passed offline checks. Keep open for current channel and independent quota evidence. / Community 仅用 Flash、Slack 手选通过离线验证。仍缺当前渠道及分层额度证据。

NORI-BRANDING / Refs #174 · 2026-12-26 PST · Codex. [Partnership notices](../reference/partnership-workflow.md) passed synthetic checks. Native Slack branding and live recipient evidence remain open.
合作邮件审批通知已通过合成检查。原生 Slack 拒绝提示与真实收件端验收仍待完成。

NORI-BRANDING / #174 · December 25, 2026 (PST) · Codex. [Project-owned notices](../reference/nori-branding.md) updated. Native Slack refusal and direct task failure copy remain upstream. Real-channel acceptance pending. / 项目自有通知文案已更新，上游直发及真实频道验收仍未完成。

SA-M1/M2 / #235 · December 30, 2026 (PST) · Codex. An explicit stop after access returns passed [offline checks](../../../tests/task-continuation.test.mjs) for due retries and deadline reports. Missing run records and mixed restart hints also passed [native adapter checks](../../../tests/run-control-native.test.mjs). Keep open for two-account acceptance with bounded native cancellation. / 恢复权限后明确停止的重试、超时报告、等待记录丢失和同一会话多任务重启均已通过离线验证。仍需可限时取消的原生路径及双账号实测。

SA-M1/M2 / #235 · December 25, 2026 (PST) · Codex. [ACP recovery](../../../tests/acp-recovery.test.mjs) passed isolated crash and legacy checks. Second-account revocation with a late result remains open. / ACP 强停恢复和旧运行边界通过隔离验证，第二个真实账号撤权后结果迟到仍待验收。

SA-M1 / #236 · December 25, 2026 (PST) · Codex. [Isolated tool reuse](../../../tests/fixtures/combined-tools.mjs) passed across three continuation modes. Tool choice was scripted. / 三种任务续接配置均通过隔离工具复用验收。测试脚本指定工具，不评估模型自主选用。

SA2 / #200 · December 26, 2026 (PST) · Codex. Scoped rollout after #603 passed synthetic registration, restoration and budget conflict checks. Authorized Slack acceptance remains open. / #603 后的分范围注册、恢复及费用保护冲突测试通过，真实 Slack 验收仍开放。

SA2 / #200 · December 25, 2026 (PST) · Codex. [Rollout verification](../reference/slack-participation.md#verify-each-rollout-phase) passed with synthetic inputs. Authorized Slack acceptance remains open. / 三阶段策略核验通过合成测试，仍待授权 Slack 真实验收。

SA2 / #199 · December 25, 2026 (PST) · Codex. [Source dispatcher correlation](../reference/slack-participation.md#private-evidence-and-operator-reviewed-replay) passed synthetic checks. A controlled Slack turn and terminal worker silence remain open. / 来源消息与调度回执的关联已通过合成测试。仍需受控 Slack 回合和执行后静默的终态证据。

D02 / #539 · December 25, 2026 (PST) · Codex. [Offline Lark help evaluation](../../../evals/lark-action-help.md) complete. Repeated queries exceeded baseline cost. Keep current descriptions pending evidence on model choices. 飞书帮助离线评测完成。重复查询成本超过基线，缺少模型选择证据，保留原说明。

D04 / #541 · December 24, 2026 (PST) · Codex. Opt-in task-link failure diagnostics passed synthetic CLI and caller checks. CI pending. / 任务链接失败诊断默认关闭，合成 CLI 和调用方回归通过，待 CI。

R03 / #532 · December 24, 2026 (PST) · Codex. Development review file views passed synthetic checks in all three continuation modes. Native CI pending. / 开发审阅文件分段读取通过三种模式的合成验证，待原生 CI。

R05 / #534 · December 24, 2026 (PST) · Codex. Scoped goal change history passed synthetic restart, cancellation, replay and access checks. Native CI pending. / 目标变更原因仅在授权详情展示。合成重启、取消、重放和访问检查通过，待原生 CI。

R02 / #531 · December 24, 2026 (PST) · Codex. Optional skill paging and legacy truncation markers passed synthetic checks. Native CI pending. / 可选技能分页与旧概览截断标记已通过合成验证，待原生 CI。

R06 / #535 · December 24, 2026 (PST) · Codex. Read-only acceptance round tracing passed signed synthetic checks. CI pending. / 按验收轮次只读反查执行已通过合成签名测试，待 CI。

A07 / #529 · December 24, 2026 (PST) · Codex. Optional REST object and array leaf selection passed synthetic and legacy checks. Native CI pending. / REST 对象和数组可按配置选择叶子字段，合成与旧版兼容验证通过，待原生 CI。

A04 / #526 · December 24, 2026 (PST) · Codex. Optional Lark task summaries passed synthetic pagination, byte and access checks. Native CI pending. / 飞书可选任务摘要已通过合成分页、字节和准入验证，待原生 CI。

E02 / #537 · December 24, 2026 (PST) · Codex. Optional single-pass GitHub and Linear sync observation passed synthetic checks. Native CI pending. / 可选单次只读同步观察已通过合成验证，原生检查待 CI。

R04 / #533 · December 24, 2026 (PST) · Codex. Optional retained summary index passed synthetic authorization, pagination and compatibility checks. Native CI pending. / 已结束任务的可选摘要索引通过合成授权、分页和兼容性检查，原生检查待 CI。

R01 / #530 · December 24, 2026 (PST) · Codex. Authorized startup overview and full lookup compatibility verified on synthetic fixtures. Native checks pending in CI. / 启动摘要只统计已授权任务，合成测试验证完整查询兼容性。原生检查待 CI。

A06 / #528 · December 24, 2026 (PST) · Codex. Partnership status now reflects the approval deadline on both read paths. Synthetic boundary and restart tests passed. Native CI pending. Live Slack clicks remain under #237.

A05 / #527 · December 24, 2026 (PST) · Codex. Authorized REST bridge failures now carry optional, local recovery guidance. Synthetic checks passed. Native integration pending in CI. / 只读桥接工具仅为已授权调用附加本地纠错建议。合成验证通过，原生集成待 CI 核验。

E01 / #536 · December 24, 2026 (PST) · Codex. Recover pending ACP reviews within the original scope and deadline. Local synthetic recovery and compatibility tests passed. Pinned source CI pending.

A03 / #525 · December 24, 2026 (PST) · Codex. [Verified Sheets edits](../../../plugins/rein-lark-workspace/README.md) are opt-in. Synthetic comparison, single write and readback passed. Native checks await CI. Verify the installed version separately during authorized rollout.

A02 / #524 · December 24, 2026 (PST) · Codex. Lark task creation validates the title and list references before authentication and requires a provider task GUID for success. Synthetic checks passed. Native caller checks await CI. Verify the installed copy separately during authorized rollout.

A01 / #523 · December 24, 2026 (PST) · Codex. Recheck internal Lark workspace access before returning data. Synthetic checks passed. Pinned SDK CI passed on 89e5743c. Recheck after syncing main. Verify the separately installed plugin during an authorized rollout.

#343 · December 24, 2026 (PST) · Codex. Restrict the 25 internal Lark actions to their own query and body keys and enforce the same access checks across dispatcher aliases. Synthetic checks passed. Native CI passed on 4553666d, rerun after main sync pending. / 25 个 Lark 操作按各自约定校验查询参数和请求体，分发别名执行相同准入检查。合成验证通过，原生 CI 已通过，待同步主线后重验。

D01 / #538 · December 24, 2026 (PST) · Codex. Added a [synthetic discovery benchmark](../../../evals/tool-discovery.md) with separate development and evaluation cases. Reuse the paired prompts for future comparisons. No change to production tools. / 工具发现离线评测已通过本地验证，开发集与评测集分开。后续可复用同文异权用例，生产工具不变。

SA-M2 / #551 · December 24, 2026 (PST) · Codex. Isolate new Slack root questions from automatic room context at the Magpie provider boundary. Verify the two assignments, answer, and same-thread follow-ups after rollout.

SA-M2 / #549 · December 24, 2026 (PST) · Codex. Verify the embedded runner can supply the member question to Main without a shared dispatch span. Check assignments and one combined reply in a fresh Slack thread after rollout.

SA-M2 / #546 · December 24, 2026 (PST) · Codex. Keep the initiating Slack message available to Main when independent workers return. Verify that nearby unrelated threads cannot supply assumptions. Local checks passed. Live follow-up pending.

R28 / CMO · December 24, 2026 (PST) · Codex. Reuse the latest matching Slack card after a new review. Local tests passed. Check the next naturally occurring revision after deployment.

SA-M2 / #545 follow-up · December 24, 2026 (PST) · Codex. Assign each independent perspective directly and correct incomplete review requests before delivery. Local verification passed. Repeat the two-assistant Slack case after deployment.

SA-M2 / #543 follow-up · December 24, 2026 (PST) · Codex. Verify silent waits and one confirmed answer across read-only reviews. Local checks passed. Repeat the two-perspective Slack case in a new thread after rollout.

SA-OBS-02 / #68 · December 24, 2026 PST · Codex. Local direct CMO metering and receipt gap reporting passed synthetic checks. Keep open for source registration and full-day reconciliation. Channel attribution and allowance alerts remain in #228.

R28 / Discovery · December 24, 2026 (PST) · Codex. Guide enabled Discovery runs through keyword search and one complete manual reply submission. Local verification passed. Check first attempts after rollout.

SA-M2 / CMO · December 24, 2026 (PST) · Codex. Return one answer to the initiating question and attach reviewed images in the requesting thread. Ready for CI and hosted Slack verification.

CMO marketing standards · December 24, 2026 (PST) · Codex. Owner delegation, versioned edits and restricted-term checks are ready for CI. Verify the saved revision and subsequent copy in an authorized Slack thread.

R28 · December 23, 2026 (PST) · Codex. Add non-X, quota-limited video research to the existing Monday and Friday briefs and review owner-registered YouTube results. Pending CI and host activation.

R28 / Search · December 23, 2026 (PST) · Codex. Shared search guidance is ready for native checks. Verify each configured agent after deployment, including the isolated CMO workspace.

CMO native delivery · PR #519 · December 23, 2026 (PST) · Codex. The native CMO fixture now verifies the complete saved draft, source, retry summary and a separate sandbox failure response in the original threads. Both passed locally. Next confirm source-build CI and authorized channel receipts.

Delegated results · PR #519 · December 23, 2026 (PST) · Codex. Addressed interrupted development notices and same-kind batch preview loss. Standalone regression checks passed. Aligned the Slack refusal contract with safe partial delivery. Next verify the new head in native CI and test provider receipts in an authorized thread.

Delegated results · December 23, 2026 (PST) · Codex. Added bounded native restart recovery and partner deliverable checks. Local contracts passed. Next verify source-based CI and authorized thread delivery. See the [audit](../reference/delegated-results.md).

Delegated results · December 23, 2026 (PST) · Codex. Local implementation and synthetic contract checks passed for shared synthesis, CMO, ACP and native return hooks. See the [audit and acceptance plan](../reference/delegated-results.md). Pending pinned-source CI, authorized channel acceptance and assessment of restart recovery for ordinary native jobs.

CMO partner replies · December 23, 2026 (PST) · Codex. Local fix and synthetic verification complete. Pending native Slack acceptance of a partner reply, companion post and recommendations.

R28 · December 23, 2026 (PST) · Codex. Replace the logged-in X growth read with one daily public API Direct profile lookup. Local validation passed. Pending CI, key provisioning and host acceptance.

NORI-AI-NEWS · December 22, 2026 (PST) · Codex. Scheduled daily and weekly skill implemented locally. Native CI, private installation and clock-triggered acceptance pending.

R28 / Lark quotes · December 23, 2026 (PST) · Codex. Restore sender-scoped roots in ordinary groups without provider thread history. Local checks passed. Native CI and live quote acceptance pending.

R28 / Conversation context · December 22, 2026 (PST) · Codex. In progress. Preserve the original Slack review and reminder destination on queued turns. Check Slack, Discord and Lark reply routes against the current run. Local fixtures passed. Native SDK CI and deployment verification pending.

R28 · December 22, 2026 (PST) · Codex. Private marketing thread scheduling, files, search, offline Python, analysis children and isolated Codex ACP. Synthetic verification passed. Pending CI and member acceptance.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Share one English update on Discord, Slack and Lark. WeChat remains a manual Chinese forward. Local checks passed. Host sync and live approval pending.

R28 · December 21, 2026 (PST) · Codex. Check daily X growth receipts from 11:22 Los Angeles time in the independent Slack monitor. 18 monitor tests and four offline collector tests passed, including interrupted delivery, missed runs and recovery. No live X read or test message. Pending CI, installation of the host monitor and first real sample on December 22.

Development credential access · December 21, 2026 (PST) · Codex. General local credential use for verified interactive main development turns. Added transcript and delivery screening plus stage-specific alerts. Pending native CI, monitor installation and deployment.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Added per-platform community posts and manual WeChat forwarding to the existing weekly approval. Local checks passed. Pending CI and host configuration.

Development host access · December 21, 2026 (PST) · Codex. Fixed GitHub query and checkout inspection refusals for main in trusted Slack development sessions. Pending native CI, deployment and Slack acceptance.

R28 · December 21, 2026 (PST) · Codex. Added an optional paired search trial for actual discovery queries. Pending hosted checks and rollout.

R28 / Slack weekly email status · December 21, 2026 (PST) · Codex. Routed delivery questions before social supervision and restricted aggregate receipts to the verified private marketing owner. Scaffold passed. After integrating video planning and community publishing, both Slack hooks now share the #476 classifier and ledger. Corrected merge syntax, missing-store expectations and a replay assertion that mistook uncertainty for confirmation. 289 local tests passed with one Linux-only skip. Verified community posts cannot use email receipts and subscriber emails reviewed in Slack retain email lookup. Reproduced both review findings and verified routing for newsletter promotions on X and unsupported dates, including in approval threads. All 38 synthetic channel and thread replays passed. Local Slack participation tests require the OpenClaw SDK, unavailable in this checkout. Pending native CI and production verification with captured replies. No live test posts or mail.

R28 · December 21, 2026 (PST) · Codex. Owner authorized the isolated growth timer only. One self-account GET per Los Angeles date, fail closed on interruption or incomplete response. Model jobs read stored counts. Scaffold and 149 tests passed, one Linux-only skip. Installed CLI with synthetic data and network disabled passed after correcting the test working directory. Pending native CI, operator installation and the first scheduled observation. No live X test.

R28 · December 21, 2026 (PST) · Codex. Folded Shuorenhua editing guidance into the two existing writing skills. Main covers everyday follow-ups and CMO preserves the author's voice in X drafts. Scaffold and 159 local tests passed, one Linux-only skip. Pending native CI, deployment and live tone checks.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Scoped Slack queue replacement, verified scheduled report provenance and separated subscriber copy from review evidence. Checked Slack entity handling and unchanged approval gates. Scaffold passed. Reproduced the legacy summary overflow and verified five full summaries through Slack review and simulated delivery. CMO tests passed 132 with one Linux-only skip after moving Node to a path without spaces. Full local run improved from 107 to 97 failures (1,879 passed, 32 skipped), including missing native OpenClaw and sqlite-vec dependencies. Private writing guide backed up and updated. Both requested Slack corrections verified, no subscriber send. Native CI caught a missed colloquial Chinese queue question. Reproduced locally and added a paired origin question to guard against unrelated queue replies. All 132 local CMO checks passed again with one skip. Native checks passed on a6db69a. Integrated the Foundation layout and admin preview from main. Verified subscriber copy and review-only links with 134 local CMO passes and one Linux-only skip. All seven checks passed on 9a81a68. After integrating the writing changes on main, the CMO and workspace index tests passed 139 with one Linux-only skip. Pending refreshed CI, deployment and scheduled report verification.

CMO Weekly Updates · December 20, 2026 (PST) · Codex. Mandatory per-edition Slack approval by the designated Slack admin account replaces the CLI digest. Community consent, historical exclusions, per-recipient recheck and one-click unsubscribe are covered in the [runbook](../reference/cmo-weekly-updates.md). Cloudflare forwarding created and read back. Resend domain verified and send-only credential provisioned. 157 Nori cases passed, one Linux-only skip. Website 513 passed, one pre-existing admin layout assertion failed on both branches. 40 Go render cases passed. Website deployed and opt-out verified with a synthetic address. Resend hosted welcome template opt-out published and verified. Native CI passed before main advanced. Pending refreshed CI, OCI activation, live approval and delivery checks. No email sent.

R28 / CMO · 2026-12-21 PST · Codex. Marketing status questions now read the review queue, current proposal or weekly delivery ledger directly. Live Slack acceptance follows deployment.

Cron reliability · December 21, 2026 (PST) · Codex. Weekly drafting, Slack approval matching and alert deduplication implemented. Production verification and the Lark community app upload grant remain pending.

CMO Weekly Updates · December 21, 2026 (PST) · Codex. Pin the Rein gallery layout from website PR #65 and include the resulting HTML in the Slack approval digest. Live inspection found an unedited card with Slack-escaped sender brackets and no delivery. Verify exact encoded text as in the concurrent receipt fixes. After integrating #466, scaffold, 171 Node tests and 12 Python tests passed with one Linux-only skip. The narrative sample matched the admin preview byte for byte. Pending CI, deployment and a fresh owner decision. No community mail sent.

CMO weekly revisions · December 21, 2026 (PST) · Codex. Thread revisions now replace the subscriber subject and body and invalidate stale approvals. CI and production verification remain pending. The designated Slack administrator must review the new card. Scaffold and 177 tests passed, Linux UID case skipped on macOS.

CMO issue date · December 21, 2026 (PST) · Codex. Use the LA batch date and keep last week as the evidence window. Cover confirmed plans and the reviewed program link. After integrating the main branch, 182 tests passed, including delayed approval, and the Linux UID test was skipped on macOS. Verified both unsubscribe paths and removed two synthetic fixtures. Pending deployment and new card verification before admin approval.

CMO same-thread approval · December 21, 2026 (PST) · Codex. Revisions accept a standalone administrator decision in the original Slack thread. Verify the exact draft, audience and decision again before claiming. Scaffold and 187 tests passed, including immediate approval, deletion and audience changes. Linux UID test skipped on macOS. After CI and deployment confirm the inline notice and restore the timer. No administrator decision was made on their behalf.

CMO weekly CI · December 21, 2026 (PST) · Codex. The synthetic partnership cancellation fixture on f4ea217 lacked a second pending draft status. Added stage diagnostics without draft or approval data and retained the assertion. Scaffold and 85 related local tests passed after merging main. Native verification remains with CI.

CMO weekly delivery · December 21, 2026 (PST) · Codex. A reserved address caused a provider rejection before the original completion notice. Reconciled receipts and verified the existing approval, audience and content before continuing only untouched eligible addresses. Reported the outcome in the original thread. Filter reserved domains and queue Slack completion or interruption counts without retrying email. Scaffold and 192 tests passed. Linux UID test skipped on macOS. CI and deployment pending.

R28 · December 20, 2026 (PST). Codex implemented search-only reply discovery and Slack owner mentions. Hosted checks, activation and live acceptance pending.

R28 · December 20, 2026 (PST) · Codex. Slack updates use conversational prose. Review cards separate the copy, a future Los Angeles posting suggestion, a member-facing reason and the manual posting request. No recommendation comes from delivery time or internal notes. After resolving the isolated plugin dependency, native CI failed on an obsolete pause phrase in the simulated model. Reproduced locally and verified the actual confirmation, with native checks for the original thread, persistent pause and blocked follow-up. Merged indexed reply discovery, preserving the owner mention, original link and single delivery without inventing a posting time. Trimmed oversized workspace instructions. Scaffold and 154 local tests passed. One Linux UID test skipped on macOS. Pending native CI and deployment, then refresh private CMO instructions and existing job prompts without changing job enablement or publication permissions.

SA-M2 · December 19, 2026 (PST) · Codex. Scoped follow-ups use an active goal index and per-flow status. Synthetic 100-turn restart and authority checks passed across three backends. 308 passed, 26 skipped in the local selection after excluding unavailable native SDK cases and resolving twitter-text. Pending CI, deployment and live Slack context measurement.

R28 · December 19, 2026 (PST). Codex removed the Slack approval command for new marketing originals. Local checks passed. After native CI and deployment enable only the new originals schedule and verify the manual handoff.

R28 · December 18, 2026 (PST). Codex paused reply discovery on OCI and added a disabled priority reference. The default-off host guard awaits CI and rollout.

R28 · December 18, 2026 (PST). Codex made Slack queue replies action-first, with selected copy and evidence available on demand. Local checks passed. Verify native Slack and sync existing workspace and cron prompts after rollout.

Tool Bridge · December 19, 2026 (PST) · Codex. Optional scoped HTTPS reads, disabled by default. Eight checks, scaffold and local MCP fixture passed. Native CI, rollout and live service configuration pending.

R28 · December 17, 2026 (PST). Codex added approved Slack cards and thread-bound owner receipts. Hosted checks, rollout and a real owner handoff remain open.

R28 · December 17, 2026 (PST). Codex verified the Slack planning handoff. Scheduled copy hit an isolated reviewer failure after deployment. Packaged review and a one-draft limit passed local tests. Recheck on the gateway after rollout.

R28 · December 17, 2026 (PST). Codex updated the LA event series and recurring sponsor research guidance. Local checks passed. Hosted checks and private workspace sync remain open.

R28 · December 17, 2026 (PST). Codex switched the CMO operating plan to primary-source web research and owner-posted Slack drafts. The first online and local campaign plan reached marketing. Confirm the merged worker and its first reviewed draft.

R28 · December 17, 2026 (PST). Codex added a supervised X profile and pin workflow. Local checks passed. Hosted checks and a live profile readback remain open.

R28 · December 16, 2026 (PST). Codex verified the restored host identity and added account safety guidance. Pending CI, private workspace sync and first authorized publication.

R28 · December 15, 2026 (PST). Codex fixed mixed draft batch accounting locally. Confirm the plan and five drafts in a single Slack delegation after deployment.

SA-OBS-02 · December 15, 2026 (PST). Codex restored development access to receipt evidence. Verify member inspection of operator jobs after deployment.

R28 · December 14, 2026 (PST). Codex found incomplete event delivery. Verify the plan and five unscheduled drafts together after deployment.

R28 · December 14, 2026 (PST). Codex implemented independent voice and evidence review, scheduled X collection and automatic publishing. Production acceptance awaits deployment, restored X authentication and the first authorized receipt.

R28 · December 14, 2026 (PST). The owner selected an existing non-Google writing route and local Codex artwork. Cross-host generation and review passed. The one authorized Slack retest remains pending.

R28 · December 14, 2026 (PST). Codex verified deployment of #436. Live illustration acceptance is blocked by the provider spending cap. A follow-up prevents a failed assignment from returning unrelated queue entries.

NORI-AI-NEWS · December 14, 2026 (PST). Codex verified a single ranked bilingual lead and 1:2 feature previews. Hosted checks, private runtime installation and scheduled attachment readback remain open.

NORI-AI-NEWS · December 14, 2026 (PST). Codex verified offline bilingual rendering and simulated attachment recovery in PR #431. Hosted checks, runtime activation and first scheduled delivery remain open. [Evidence](acceptance-evidence.md#nori-ai-news--offline-posters--december-14-2026-pst)

NORI-AI-NEWS · December 13, 2026 (PST). Codex verified both poster previews and the browser render test on the updated PR #431 branch. [Samples and checks](acceptance-evidence.md#nori-ai-news--daily-posters--december-13-2026-pst)

R28 · December 13, 2026 (PST). Codex verified live CMO search and added optional reviewed draft images. Hosted checks and Slack image acceptance remain open.

R28 · December 13, 2026 (PST). Codex added scoped sandbox search, multi-draft delivery and separate X profile copy. Follow-up tests cover supplemental batches, Articles and threads. Hosted integration and live acceptance remain open.

SA2 · December 13, 2026 (PST). Codex. Development ACP file receipts and PR review gates passed synthetic tests. Live Slack file acceptance and hosted verification pending.

## NORI-AI-NEWS · Daily posters · December 12, 2026 (PST)

Codex verified opt-in Chinese and English posters in the development checkout. Native media dry runs passed for both text platforms. Activation is pending separate approval. [Verification](acceptance-evidence.md#nori-ai-news--daily-posters--december-12-2026-pst)

R28 · December 11, 2026 (PST). The pinned OpenClaw Gateway accepted CMO delegation and supervision from a synthetic private marketing channel, enforced pause, and ran a scheduled revision of the delegated draft. Two-channel tests passed for membership and revocation. OCI verified membership lookup in both Foundation channels and read back an existing X post under the confirmed account. PR #415 deployed and completed a production measurement run on December 11 at 11:37 PST. Acceptance remains open for an authorized member in each live channel, the active dashboard and the first new publication with its measurement windows. [Evidence](acceptance-evidence.md#r28--cmo-nori--december-11-2026-pst)

SA2 · December 7, 2026 (PST). Owner Codex. Slack development-channel status answers (#380, #394, #395) failed live acceptance. A repository fix has synthetic coverage. Rollout and client re-acceptance remain pending.

SA2 · December 1, 2026 (PST). Owner Codex. Three-channel reply formatting has synthetic provider evidence. Mobile and desktop acceptance remains open. [Verification](acceptance-evidence.md#native-reply-formatting)

R01 / UC09 · December 1, 2026 (PST). Owner Codex. The community event description and newcomer guidance passed local verification. The current plan covers Zoom guest talks, in-person talks and Q&As, and informal coffee chats. Live acceptance is pending. [Evidence](acceptance-evidence.md#community-event-formats)

Photon iMessage routing · December 1, 2026. Owner Codex. Sender-scoped community DMs passed synthetic admission checks. Live reply verification is pending.

SA2 · November 29, 2026. Owner Codex. [PR #255](https://github.com/rein-protocol-foundation/nori-agent/pull/255) adds opt-in, explicit-mention-only Lark development delegation. Synthetic verification passed; rollout and manual acceptance remain pending. This configuration repair does not advance the product milestone. [Evidence](acceptance-evidence.md#lark-internal-development--november-29-2026)

SA2 · November 27, 2026. Owner Codex. Persistent OpenClaw agent creation from the private development channel passed local verification. Production acceptance remains open. [Evidence](acceptance-evidence.md#development-channel-agent-creation--november-27-2026)

US14/US15 · December 1, 2026 (PST). Owner Codex. Cron diagnosis now carries its tool receipt into the selected Slack final. Production acceptance follows deployment. The #386 Slack readback failed. Follow-up verification targets the actual outgoing final text.

US14/US15 · November 25, 2026. Owner Codex. **Production diagnosis passed.** In a new private development thread, the native Slack owner received verified failure reasons and latest run status for both daily jobs. [Incident and acceptance criteria](acceptance-evidence.md#development-channel-cron-diagnosis--november-25-2026)

SA2 · November 23, 2026. Lark group OK acknowledgements complete. Live verification confirmed each bot added an OK to its original mention. [Evidence](acceptance-evidence.md#lark-group-acknowledgements--november-22-2026)

SA2 · November 21, 2026 (Los Angeles). Owner Codex. #199 links available worker facts and has five real decision-to-thread readbacks. A fresh combined turn and native per-run delivery evidence remain open. All nine retained issues await their product observations. [Checks and remaining inputs](acceptance-evidence.md#sa2-retained-issues--november-21-2026).

SA2 · November 21, 2026. Owner Codex. The [November 20 status review](../../archive/agent/super-agent-status-2026-11-20.md) distinguishes completed Gateway migration and Slack participation from remaining evidence gaps. This documentation update leaves product milestones at their previously verified status.

Discord onboarding UC09 · Owner Codex. Chinese organization explainer and evidence follow-up passed in the live #ask-nori channel on OCI release `a2b3bca`. [Evidence](acceptance-evidence.md#discord-onboarding-uc09--november-21-2026-utc).

Rein’s community roadmap, version 2: [English](../requirements/foundation-community-roadmap.md) · [中文](../requirements/foundation-community-roadmap-zh.md).

## 2026-11-20 UTC — Lark routing

Owner Codex. Connect approved Lark community groups to the existing `nori-community` agent and approved internal groups to `main`. The candidate passed local routing checks. Production routing and same-group delivery require live acceptance. [Current evidence](acceptance-evidence.md#2026-11-20-utc--lark-routing).

## 2026-11-20 UTC — SA2 Slack participation

Owner Codex. Live readback confirmed a positive decision with five prior messages and a threaded reply on `fcf0b69`. The missing acknowledgement is a separate delivery defect. The receipt repair passed production acceptance on `0bdc8be` with Tempest’s manual confirmation and a matching Slack readback. [Acceptance evidence](acceptance-evidence.md)

## 2026-11-20 UTC — SA-M1 / SA-M2 — Slack development follow-up acceptance

Owner Codex. The original-thread initial and follow-up development, retained-summary readback and scoped deletion passed on OCI release `227e8a7`. Both parent reviews completed without reminders. Post-deletion checks preserved Slack message IDs and text, project and review-file hashes, and native records. The earlier failed follow-up remains in its recorded state. [Acceptance evidence](acceptance-evidence.md) · [Release PR #139](https://github.com/rein-protocol-foundation/nori-agent/pull/139).


## Completed task scope — November 19, 2026

The requested task lifecycle, indefinite server-side summaries with explicit deletion, and autonomous development acceptance are complete within the recorded scope. Owner Codex. Issues #58 and #60 are closed as completed. Production evidence covers same-owner restart recovery, reviewed continuation and bounded supplements, indefinite summary retrieval, deletion tombstones preventing resurrection after restart, and real Codex development with original-thread results and summary readback.

See [lifecycle and deletion acceptance](../../archive/agent/task-lifecycle-closeout-2026-11-17.md), [restart acceptance](../../archive/agent/task-continuation-live-2026-11-15.md), and [formal development-channel acceptance](../reference/slack-scheduler-compatibility.md#production-acceptance-on-november-19-2026). The earlier dated statuses below describe their original checkpoints. Broader product boundaries remain tracked in #65. Subsequent report-file access and blocked-result review shipped in #132.


## 2026-11-19 — Independent Super Agent v2

SA2; implementation owner Codex; reviewer Tempest. Real two-way Issue Sync and recovery on two new synthetic pairs passed. The OCI private report links to its real issue pair and awaits review. The dedicated inbound gateway verified unmentioned help, chatter, clarification and admitted-worker silence. The genuine desktop sender resolves as a Director with the website administrator flag false. Tempest accepted the scoped reopen retest. Staging verified the administrator positive. Production activation is complete in #nori-development. The production bot passed the attachment readback in the test channel. Tempest waived independent human acceptance. Plugin-bound dispatch, automatic delivery correlation, live passive concurrency and production administrator evidence remain open. [All 16 scenarios and next checks](super-agent-v2-verification.md).

## 2026-11-19 — Discord welcome and reminder copy

COMMUNITY-ONBOARDING-01; owner Codex. The daily invitation and Sunday reminder ask
members to write a short self-introduction. Local verification passed. Production rollout is pending.
[Verification](acceptance-evidence.md#2026-11-19--discord-welcome-and-reminder-copy).

## 2026-11-19 — Development ACP text review

SA-M1 / SA-M2, owner Codex. The deployed parent read the complete ACP report,
replied in the requesting Slack thread and archived the Flow after one GTM
request. The blocked-result wake passed the native Gateway probe.
[Verification record](acceptance-evidence.md#development-acp-text-review).

## 2026-11-18 — Discord daily archive active; public reminders blocked

COMMUNITY-ONBOARDING-01; owner Codex. PR #117 deployed as `faaa9d0`. The daily native
08:00 fixed-PST task is enabled in **archive-only mode** because Nori cannot send in
`#welcome` and cannot change channel permissions. Source/reader and daily/Sunday
notification logic are deployed; no public welcome/reminder acceptance is claimed.
Historical collection, private state, native plugin loading and Gateway health passed;
14 prior task definitions and existing Community access configuration were retained.
Next: administrator allows Nori Send Messages in welcome, verify it, then remove the
collector-only flag from the existing job and observe scheduled public delivery.
[Activation evidence and limitations](../reference/daily-discord-onboarding.md).

## 2026-11-18 — Daily Discord onboarding

COMMUNITY-ONBOARDING-01; owner Codex; **local verified, activation pending**.
Daily fixed PST 08:00 welcomes and unmentioned introduction collection now have an
optional deterministic runner, private durable evidence store and same-guild current
member recall tool. 25 focused checks, 34 compatibility regressions and native plugin
loading passed. Next: confirm channel destination, coordinate release/native job
activation and verify actual scheduled delivery/recall. No product milestone advanced;
verified canonical cross-platform profile retrieval remains future work.
[Scope, checks and blockers](../reference/daily-discord-onboarding.md).


## 2026-11-18 — Discord member onboarding access

SA-M0 / #57; owner Codex; **requested restoration passed real acceptance**. PR #113 deployed
`cbb76c9`; #115 clarified pending email status and deployed `0e7a0f2`. Open DMs, current-member
self-check, email binding, resource queries, public web search/fetch and shared job-matching skill
were exercised in real Discord. The test account was unlinked, rebound through its actual received
email, and verified against the original member. Final restart preserved all compared histories and
main/Slack settings; real Slack task/summary reads passed. Event search was empty and detail tested
not_found, so positive event-detail acceptance remains unproven. No vendor changes or broader
roadmap completion claimed. [Evidence, boundaries and recovery](../../archive/agent/discord-onboarding-access-2026-11-18.md).

## 2026-11-18：ACP 结算证据修复（首轮真实验收通过）

SA-M1/SA-M2；Owner Codex。PR #111 七项 CI 通过（1496 插件测试通过、4 既有跳过），
已部署 b944c4c。真实 ACP 仅执行一次，父助手尚未 review 时 native_acp_lifecycle 凭据已落盘；
05:38 UTC 重启共享 Gateway 后凭据保留，父助手独立 23 测试通过并完成 review complete。
维护侧沙箱内另行 23 测试通过；摘要实际持久化且 expiresAt=null；原历史与45个私有文件保留。
另补父 status/review 与凭据保存并发时的限定一次重算，发布验收待完成。
旧 run 无可信记录不能追补，强杀前未持久化的原子窗口仍需上游 durable receipt；不宣称完整 PRD 完成。
[根因、边界及验收证据](../../archive/agent/acp-settlement-recovery-2026-11-18.md)。


## 2026-11-17：正式任务发布与自主开发闭环

SA-M1/SA-M2/SA-M2-06；Owner Codex。PR #98最终候选a56081a七项CI通过（插件1486通过/4既有跳过），
合并2aed6422并健康部署。rein-acp已从私有副本切回正式源码路径，共享Gateway与双Agent权限保持；
5个Agent原历史行、82个私有文件保留。Nori新单次ACP完成--min-count开发，先失败、实现、父助手审阅，
父助手和维护侧各23测试通过；native_wait/complete、无期限摘要真实回读、跨owner拒绝与缺失产物边界通过。
旧ACP缺失结算的历史问题仍保留，不宣称完整PRD验收；[完整证据、调用失败及重启记录](../../archive/agent/task-lifecycle-closeout-2026-11-17.md)。


## Development-channel Cron repair — November 17, 2026

SA-OPS-01 / #66 follow-up; owner Codex. **LIVE ACCEPTANCE PASSED; SCHEMA DEFAULT REGRESSION CORRECTED.**
PR #106 merged/deployed after seven green checks. Its thread compatibility fix alone did not
resolve production: native schema defaults manufactured an empty trusted-channel list, and
shared-Gateway A2A defaults allowed public-to-internal reachability. Explicit existing-channel
trust and internal-only A2A configuration restored Router while preserving sandbox isolation.
Actual Slack creation, clock-triggered SSH execution (37 × 41 = 1517), and original-thread
announce passed at 23:54 UTC; all 13 existing task definitions were unchanged. The one-line
manifest correction now has native default-loader and scheduler regression coverage, plus
78 focused Node passes and scaffold checks. No product milestone advancement.
[Evidence, failed attempts, actual receipts and rollback](../../archive/agent/slack-development-cron-live-2026-11-16.md).

Final release: PR #107 passed all seven checks and deployed `d5cb3d3a` at 00:22:05 UTC
on November 18 (November 17 PST). The same job ran automatically again at 00:25:15 UTC
and delivered 1517 to the original thread. A native update/get output-schema warning for
`state.scheduleErrorCount` remains a separate upstream limitation; persisted update and
both scheduled executions/deliveries were independently verified. See the linked evidence.


## 2026-11-17 — Shared Gateway migration completed

SA-M0 / #57; owner Codex; **LIVE ACCEPTANCE PASSED**. PR #103 passed all seven CI checks and
merged/deployed as `496b9d30eaa1`. One Gateway now serves Slack and Discord, and the authenticated
Dashboard has one “打开 Nori” entry. All original Slack rows/configuration, four existing agent roles,
12 original Cron definitions and SEO files were preserved; all 4,990 old Discord profile files remain.
Real Slack tool/retained-summary checks and Discord resource/reset/restart/private-memory/public-scope
checks passed. The standalone Discord service is disabled and automatic updates resumed.
[Full evidence, limitations and recovery](../../archive/agent/shared-gateway-acceptance-2026-11-17.md).
This supersedes earlier pending/hold entries below and completes this cutover scope, not the full roadmap.

## 2026-11-17 — Shared Gateway cutover resumed

SA-M0 / #57; owner Codex. The owner lifted the migration hold and authorized deployment,
restarts and real Slack/Discord acceptance. The other deployment chat released its window.
All Slack state/capabilities must remain; Community starts with a fresh agent database while
retaining the old Discord profile and local files for recovery. PR #101 is deployed, but its
single-entry UI still requires the actual topology/configuration cutover.

Native rehearsal exposed legacy Slack governance fields in the standalone Discord backend config.
The candidate now creates a Discord-only query/identity profile without governance channels or
signing-key dependency. Community registration skips governance initialization; internal profiles
retain strict validation and existing tool registration. Focused profile/config/router tests:
18 passed; scaffold and native candidate schema validation passed. Live cutover and acceptance
remain pending; this entry does not claim production completion. Next: reviewed source delivery,
locked backup/cutover, data-preservation checks and actual channel/Dashboard verification.

## NORI-SEO-DATA — November 17, 2026

Owner: Codex. **LIVE CONNECTED / SCHEDULED; both native rehearsals verified.**
[PR #102](https://github.com/rein-protocol-foundation/nori-agent/pull/102) passed all seven
CI checks and deployed as `8aebca51a41775eb28d4a7cfe87356d9c3d6b6ef` at
21:51:40 UTC. Google service account uses `siteRestrictedUser` and read-only OAuth;
Bing's account-wide key is restricted to read methods in the collector. Both providers
successfully returned sitemap inventory and empty performance datasets from the OCI host.
Empty metrics remain unavailable, not zero. The native daily command rehearsal succeeded
in 2.257 seconds. Native main-agent skill discovery and private file modes passed.
The first weekly review wrote private files but misinterpreted rolling-window overlap and
the next Monday's date; it also speculated about permissions without an API error.
Those shortcomings were retained and the review prompt corrected. The second review succeeded
in 50.871 seconds, explicitly corrected the earlier claims and preserved the original. Daily
07:00 and Monday 07:15 PT jobs are enabled with delivery/failure alerts disabled. First
clock-triggered execution is future evidence. [Runbook](../reference/seo-data.md). No product milestone advanced.

## 2026-11-17 — PR #101 integration review

SA-M0 / #57; owner Codex. Resolved four documentation-only conflicts against `b2bab84`, retaining
both tasks’ evidence. 39 focused integration regressions passed. Review found that standalone
Community could retain global identity aliases despite sender-scoped DMs. The common memory
configuration boundary now rejects nonempty aliases without modifying the input or internal aliases;
8 focused configuration tests pass, covering standalone rejection and empty-map compatibility.
CI and final merge verification are tracked on PR #101. Shared migration/deployment remains on hold.

## 2026-11-17 — Shared Gateway Dashboard entry prepared

SA-M0 / #57; owner Codex; **implemented locally, not deployed**. The owner requires one Admin
Dashboard entry after Gateway consolidation. The landing page now shows one “打开 Nori” action
for a single configured Gateway and retains instance navigation for split deployments. The shared
candidate optionally generates a Dashboard config matched to the retained main port/basePath,
preserving authentication settings; native main display metadata becomes “Nori · 主助手”. Agent IDs,
Slack state, other agent capabilities and vendor source are unchanged. Channel labels remain useful
inside native sessions/settings; they are not separate management entrypoints.

Validation: 10 focused Dashboard/candidate tests pass, including login, persistent cookie restart,
proxy identity, WebSocket revocation and split/single navigation. Desktop/mobile synthetic previews
pass with one action and no mobile horizontal overflow. An initial test incorrectly expected unknown
paths to return 404; the existing Router fallback is outside this change, and that assertion was
removed. Shared live UI/channel acceptance is pending the blocked migration; no milestone advances.
Next: apply the candidate only with the actual shared cutover, then verify native Agents, WebSocket
and all retained Slack data. [Configuration and recovery](../../human/dashboard-zh.md).

## 2026-11-17 — Discord retention exception; draft PR publication authorized

SA-M0 private-memory boundary / #57; owner Codex; scope decision: project owner.
Shared-Gateway migration remains **BLOCKED/on hold** as requested. The owner permits discarding
Discord history/data when needed for consolidation, while preserving local files where feasible.
**All Slack data must be preserved.** Lossless Discord history import is therefore no longer a
mandatory gate; the November 16 SDK finding remains historical evidence, not a requirement to wait
for upstream before considering fresh Discord state. The current planner remains read-only and
shared activation remains disabled. Next, when migration resumes: prepare fresh Discord state,
inventory/backup local files, prove Slack data preservation and revalidate the shared topology.

This update authorizes branch push and a draft PR only, with no merge or production deletion/cutover.
Documentation/scaffold and diff checks cover this scope update; prior runtime evidence and its
limitations remain unchanged. No product milestone advances. See [current scope and evidence](../reference/community-private-memory.md).

## 2026-11-16 — Private Community memory activated; shared history migration blocked

SA-M0 private-memory boundary / #57; owner Codex. Deployed native owner/audience-scoped
session memory and approved request limits to the existing Discord Gateway, retaining its `main`
database owner. Root-owned public seed prevents unclassified history from writing into shared files;
main Slack configuration and running processes were preserved. A narrow model-free `rein_status`
health compatibility fix was deployed only in Discord's private router artifact; failed health cutovers
automatically restored configuration without deleting history. Corrected the existing backend's
308 bare-domain redirect to its canonical origin and rebuilt the native keyword index.

Real Discord passed DM reset recall, restart + reset recall, public-scope negative lookup, recovered
catalog retrieval and post-rebuild `memory_search`; real Slack executed the requested calculation
and returned 1147. Original 5 windows / 388 transcript event identities remain present. 71 focused
regressions passed; native memory and offline migration fixtures passed. An initial local regression
attempt lacked localhost permission; rerunning with permitted loopback passed. Real two-human-account
DM isolation and application-command reset remain unproven (text `/reset` passed); synthetic legacy
rotated-window `memory_search` can remain stale, so native `sessions_search` is required continuity.

Shared-Gateway migration remains **BLOCKED**: this OpenClaw pin exposes no supported lossless
cross-agent raw-history import. No vendor patch, ownership rewrite or history deletion was performed.
Configuration activation does not complete #57 or the wider product milestone. Next: upstream atomic
raw history export/import seam; preserve current isolated topology and coordinate releases.
See [implementation, evidence, limitations and recovery](../reference/community-private-memory.md).

## NORI-AI-NEWS bilingual and formatting correction — November 16, 2026

Owner Codex. **LIVE VERIFIED**. User requests Chinese and English editions in the same
Slack/Discord channels, without pagination and with concise local issuance timestamps.
Original 14 Chinese messages corrected in place; original delivery ledgers retained.
SchemaVersion 2 pairs both languages per event and preserves legacy receipt verification.
English supplements require exact original Chinese content/routes and complete receipts.
39 focused tests, scaffold, whitespace and 60 native fallback checks pass. Existing native
jobs now use the bilingual prompt. All 20 English supplement receipts confirmed; repeated
publication creates no duplicates. API readback matches all 34 messages; native clients show
rendered cards and concise times. A native Nori preview-only run generated and validated
two bilingual stories in 35 seconds, with no delivery; its disabled temporary job was removed.
Merge/rollout evidence is tracked in [PR #100](https://github.com/rein-protocol-foundation/nori-agent/pull/100).
The next scheduled bilingual run remains future evidence. [Runbook and evidence](../reference/ai-news.md). No unrelated milestone advanced.


## 2026-11-16：真实任务与无期限摘要验收收尾

SA-M1/SA-M2/SA-M2-06；Owner Codex。限定频道配置及bubblewrap定向修复已生效，仅重启Slack。Nori自行完成stdin开发，18测试通过；新独立ACP复验单次执行、native_wait、complete及摘要跨重启回读均通过。KEEP/CHANGE无期限保留、STOP删除防复活、同人跨owner拒绝实际通过。终态关联与capture后端身份修复见PR #98，75定向通过；正式main未合并，运行版本d90578704cfe。旧ACP缺失结算、真实撤权/迟到竞争等缺口保留，不标记整个里程碑完成。 [完整证据与限制](../../archive/agent/task-lifecycle-activation-2026-11-16.md)。

## 获批启用与真实任务验收 — 2026-11-16

SA-M1/SA-M2/SA-M2-06；Owner Codex。已按明确授权启用私有测试频道任务与无期限摘要配置，仅重启Slack；定向bubblewrap修复的写入/网络隔离探针通过。真实摘要写入/用户回读、运行改向、停止/副本删除、跨原生owner拒绝已观察；原文与原生记录保留。Nori经ACP完成stdin功能并独立18测试通过，但发现终态后置Flow关联拒绝，修复及重启保留验收仍进行中，不宣称全部完成。[证据](../../archive/agent/task-lifecycle-activation-2026-11-16.md)。

## 任务摘要无期限保留与真实任务验收 — 2026-11-16

用户选择服务器摘要无期限保留、默认不删除，Slack原文保留。可选摘要薄适配已实现并本地验证；
仅新任务opt-in，公开native SQLite worker、自有私有库、当前owner/audience授权、分页、重启、
删除副本及防复活tombstone。1436 tests pass / 4 existing skips；70 focused pass；真实loader通过。
原生七天cleanup仅fixture模拟，真实保留/删除尚待Slack验收，不推进产品完成。
任务控制PR #94已合并并部署66700d0；研究交付/后台聊天/实际进度已观察，勘误已补充。
真实编码产物独立13测试通过，但ACP两次blocked，完整自主验收未通过；配置与沙箱修复待批准。
详见[摘要契约](../reference/task-summary-retention.md)与[真实验收记录](../../archive/agent/task-lifecycle-live-2026-11-16.md)。
负责人Codex；下一步完成实际入口验证。


发布跟进：#97已合并并健康部署9ed4cb2，七项CI通过；69个静态保留文件校验一致。功能开关仍关闭，配置批准与真实摘要/自主开发验收仍待完成。

## Task stop/change and recovery follow-up — November 16, 2026

#58 / SA-M2-01–05; owner Codex (runtime-verified Astra Medium).
**IMPLEMENTED / LOCAL VERIFIED; new live race acceptance pending.** Reconciled the stale checkout
with `332cdf0` and retained prior PRD/planning/runtime edits. #87–#91 already establish scoped live
restart/supplement/merged-delivery acceptance; do not redo that development. New changes preserve
explicit cancellation outcomes, release known-unlaunched reservations, reconcile all-owner status,
reject foreign settlement receipts and retain concrete gaps on budget exhaustion.
[Contract, failures and checks](../reference/task-continuation-controls.md): 53 targeted checks pass; full suite
1418 pass / 4 conditional skips / 0 failures on the final version. Native two-process seam
passes; policy-disabled M1 probe failed its ACP report wait once and passed standalone unchanged.
No new deployment/live acceptance. Retention/delete and ACP hard deadline remain unsupported;
#54's accepted Community scope does not waive internal controls. Next: authorized real-entry
stop/change acceptance; product retention/SDK decision separately. Existing unrelated work retained.

## NORI-AI-NEWS — November 16, 2026

Owner: Codex. **ENABLED / FIRST SCHEDULED DELIVERY VERIFIED**. Nine public feeds and
native daily 09:00 / Monday 09:15 jobs (America/Los_Angeles). On November 16 the daily
job started at 09:00:00.020 and sent nine stories as three messages per platform by
09:03:21; the 09:15 weekly run reused all eight original receipts without re-sending.
Slack desktop and Discord browser rendering verified, together with both native channel
payloads. Nine original-link buttons and no exposed Markdown or duplicate bodies observed.
28 focused Python and eight CI-scope tests pass; Python news tests now run in scaffold CI.
First interrupted weekly rehearsal is retained as failed evidence. No private runtime data or
unrelated shared-worktree changes included. [Exact evidence and recovery](../reference/ai-news.md).
Repository rollout: [PR #96](https://github.com/rein-protocol-foundation/nori-agent/pull/96).
Recovery: retain the native jobs and per-edition receipts across deployments.
No unrelated product milestone advanced.

## Partnership production follow-up — November 16, 2026

SA-M3-01–05 / #59; Codex. **AUTHORIZED LIVE TEST PASSED**: exact Slack draft, administrator
approval, one designated-recipient email, provider `delivered` reconciliation and duplicate
approval retaining the same receipt verified on November 16. PR #95 fixed lowercase command
identity; a leading space avoids Slack's client slash-command interception. Preview guidance
is corrected in source; see the [dated evidence](implementation-and-deployment.md).
No broader milestone or real-partner outreach authority is inferred.

## 2026-11-15 — Community runtime ticket accepted and closed

#54 / SA-M0-06; scope owner: project owner; record owner: Codex.
**COMPLETED under the owner-confirmed current scope.** The owner accepts existing
OpenClaw time controls and Rein admission/concurrency/daily-request budgets as
sufficient for Community. Concurrent Community subagent calls are not required.
Strict whole-chain deadlines, uncooperative-tool settlement guarantees and full
Gateway cancellation/reload/restart verification are deferred enhancements, not
completion gates for this ticket. Earlier BLOCKED entries are historical and
superseded for ticket status; their technical evidence remains valid.
GitHub #54 was updated with a scope note and closed as completed. No new runtime
implementation, deployment or live acceptance is claimed; other migration/privacy
gates remain unchanged. Existing evidence: 20/20 admission/routing regressions and
native diagnostic passed in the prior investigation. Next: no further implementation
for this scope; revisit only if stricter execution or concurrent child work is needed.

### Community runtime limits — November 14, 2026

#54 / SA-M0-06; owner Codex; **BLOCKED, native gaps reproduced locally**.
[Native inventory and reproduction](community-runtime-limits.md) on `4a11f89e`:
Community-only run timeout/concurrency configuration rejected; native timeout queue
can admit a successor before held work settles. Existing admission/routing 20/20
passed. No product milestone advanced. Model/tool/fallback deadline integration,
Gateway reload/restart and live acceptance remain pending. Next: review the narrow
host-owned deadline and actual-settlement lease contract; retain #52 admission/budgets.

## #58 scoped live acceptance — November 15, 2026

Owner: Codex / Sol High. PASS: real same-owner two-task OCI restart, automatic supplements, recoverable invalid parameters, succeeded/complete closure and actual merged Slack delivery. PRs #87–#90 merged; final tested code ca5a384. Configuration restored; no active tasks. [Evidence](../../archive/agent/task-continuation-live-2026-11-15.md). Native delivery/retention limits remain; no broader product milestone implied.

## #58 successful-drain recovery — November 15, 2026

Owner: Codex. PR #89 live test exposed successful child completion before parent review/restart, leaving wait cache absent. Native successful terminal authority verified; narrow durable-success fallback and closure retest in progress. Earlier cancelled-run supplements and actual research delivery remain verified.

## #58 delivery observed; closure correction — November 15, 2026

Owner: Codex. Two-task restart and actual merged Slack delivery VERIFIED on #88. Flow closure still needs correcting invalid complete/gaps input.40 focused tests pass; final closure retest pending. [Evidence](../../archive/agent/task-continuation-live-2026-11-15.md).

## #58 final-review follow-up — November 15, 2026

Owner: Codex. PR #87 deployed: two-task restart supplement VERIFIED live; final delivery NOT ACCEPTED. Follow-up repairs successful terminal receipts accompanied by stale working liveness. [Evidence and next test](../../archive/agent/task-continuation-live-2026-11-15.md).

## #58 restart repair — November 15, 2026

Owner: Codex / Sol High. IN PROGRESS: invalid-handle recovery, durable cancellation settlement and managed completion review. 29 focused checks and aggregate 1401 repository cases pass (4 skips, dependency repaired); PR #87 merge and Slack/OCI restart acceptance pending; previous failed observation retained. See [live evidence](../../archive/agent/task-continuation-live-2026-11-14.md).

## NORI-BRANDING / Slack reply coverage — November 14, 2026

Owner: Codex. Configuration-only live fix: all 17 visible active Slack channels are
allowlisted; only the missing deployment channel was added. Router/host-guard naming
updated locally; native denial branding remains blocked on an upstream presentation
API. No product milestone advancement. [Scope and next steps](../reference/nori-branding.md).




## Current plan — November 15, 2026

Owner: product owner (scope), Codex (documentation); implementation owners pending.
**SCOPE UPDATED; NO NEW PRODUCT ACCEPTANCE.** [Remaining development and acceptance](../../archive/agent/super-agent-delivery-plan.md)
is the current task order and acceptance contract under [PRD v0.7](../requirements/super-agent-nori-prd-en.md).
Use OpenClaw native/community tools; preserve delivered task, mail and Rein internal capabilities.
Complete general coordination and an isolated development-to-acceptance exercise before Nori-led
internal business-tool expansion. Optional mail is not a core completion gate. Community rollout,
shared-Gateway migration and operations remain separately tracked with their existing gates.
The November 15 owner decision accepts existing Community runtime controls (#54); stricter
whole-chain limits are deferred. Preserve the separate uncommitted investigation evidence. Retention and other recorded
native limitations remain open. Earlier dated next-step statements below are historical, not current
sequencing. Local documents only; remote tickets remain unsynchronized.


## Slack reaction permission maintenance / #77 / C02 support — November 13, 2026

Owner: Codex. **LIVE API VERIFIED; configuration-only**. Existing Nori reauthorized with only
`reactions:write` added. Reproduced `missing_scope` before repair; same deployed credential then
passed add/read-back/remove/cleanup on an existing message. No restart or deployment.
Automatic acknowledgement/model-selected reaction acceptance remains untested; observe the next
normal mention. No milestone advancement. [Evidence](implementation-and-deployment.md).


## PR #83 CI compatibility follow-up — November 13, 2026

SA-M1-01–05 / #60; owner Codex. Prompt-before-admission cancellation guard corrected;
21 targeted tests and full suite 1393 pass / 4 skips / 0 failures. Native probes
`bQmAto` / `VDTCWA` pass; latest-head CI/review pending; no product milestone advancement. [Dated evidence](implementation-and-deployment.md).

## SA-M3-01–05 / #59 — November 16, 2026 production follow-up

Owner: Codex. **DEPLOYED / AUTHORIZED LIVE TEST PASSED**. PR #95 passed seven CI checks
and review; owner-authorized merge deployed `e2c4083`. Acceptance on successor `9ed4cb2`
verified the original Slack draft/checkpoint across restart, exact approval, Resend acceptance,
`delivered` reconciliation and duplicate approval returning the same receipt. Connector-added
attribution and Slack's bare-slash interception explain the earlier failures. The original leading-space guidance is superseded by the button interaction work below. [Dated evidence](implementation-and-deployment.md).

## SA-M3-01–05 / #59 — Slack button interaction, November 16, 2026

Owner: Codex. **IMPLEMENTED / LOCAL VERIFIED; live button acceptance pending.** PR #99
replaces copy/paste approval commands with native approve/send, cancel and delivery-refresh
buttons. 27 focused tests and the pinned Gateway restart/interactive-dispatch fixture pass.
One synthetic POST, no model decision calls, persisted card scope and legacy compatibility.
Next: CI/review, deployment and actual Slack button acceptance. Existing command-based delivery
evidence remains valid but does not verify this new UI. [Dated evidence](implementation-and-deployment.md).

## SA-M3-01–05 / #59 — November 13, 2026

Owner: Codex Astra Medium with verified Sol High implementation. **IMPLEMENTED / LOCAL VERIFIED;
product acceptance pending**. [Runbook, failures and evidence](../reference/partnership-workflow.md): optional
fixed Lobster workflow, exact native preview, host-bound human Slack approval, designated test
recipients, durable send claim and read-only receipt reconciliation. Native checkpoint/template
survives actual Gateway restart; stale/duplicate/cancelled/unauthorized decisions do not send.
21 targeted tests pass; full suite 1390 passed / 4 conditional skips / 0 failed; actual pinned
loader/ingress/command/restart fixture `nori-partnership-qS7WYp` passes with synthetic transports.
M1 PR #74 is merged. M2 #58 is owner-closed but its final delivery evidence remains unverified;
separate uncommitted M2 work was preserved. No M1/M2 live acceptance is inferred. Next: review
local source and separately authorize deployed-profile/live Slack/designated-test-recipient
acceptance. No publication, merge, deployment or real send; M0 and AC01–AC20 unchanged.
## #58 live observation — November 14, 2026

Owner: Codex. PARTIAL / NOT ACCEPTED: authorized Slack/OCI restart produced an automatic
A/B status reply, but B launch was unknown, A interrupted and same-owner coverage was invalidated
by thread follow-ups. Stop intents saved and original config restored. Next: diagnose launch,
settlement and uncertainty reporting before another scoped test. [Evidence](../../archive/agent/task-continuation-live-2026-11-14.md).

## #82 / SA-M2 compatibility review — November 13, 2026

Owner: Codex. Fixed unmanaged M1 change/replacement admission while continuation is enabled,
using an internal confirmed predecessor receipt and preserving managed-flow restrictions.
Static checks only; no product milestone advancement. Next: PR review/CI, no deployment.

## SA-M2-01–06 / #58 native continuation core — November 13, 2026

**CORE IMPLEMENTED / STATIC CHECKS ONLY; product acceptance open.** Owner: Codex
orchestrator / runtime-verified Sol High implementation worker. The opt-in managed Flow
controller now stores full goals/criteria, durable scope/stop intent and bounds, accepted run
links, current-owner inventory, native recovery wakes and criteria review/supplements. Same-owner,
same-audience combined replies retain every pending flow. M1 remains the default.

[Implementation and limits](../reference/task-continuation.md): native seven-day cleanup does not satisfy
SA-M2-06 selected retention/deletion; atomic launch/stop, hard ACP deadlines and exactly-once
parent delivery are not established. Static syntax/JSON/scaffold/diff checks only; no new tests,
probes, acceptance, live operations or publication. Product boxes and M3 remain unchanged.
Next: parent static review and explicit handoff of these native limitations.


## SA-M2-01–06 / #58 native seams — November 12, 2026

Owner: Codex orchestrator / verified Sol High CLI worker. **BLOCKED; PRODUCT NOT IMPLEMENTED**.
Base `1280a75` includes independently merged PR #74 (all head checks passed); native pin `4a11f89`.
[Reproducible evidence and minimal upstream contracts](../reference/task-continuation.md): actual two-process
Gateway restart, persisted managed flow, senderless native wake, fresh/active completion supplement,
canonical run linkage and original-thread delivery pass for one known synthetic owner/task.
Local-plugin keyed state is refused; two flows sharing an owner session but different threads
coalesce into one delivery route and fail the destination assertion. No workaround scheduler,
sidecar history store, vendor patch or product plugin/config/skill change was added.
61 targeted decoder/M1/ACP/#66/Router tests pass. Product cancellation/budget/retention and live
Slack/research/Codex acceptance remain untested. Retention duration remains undecided; the actual
SDK gaps, not that parameter, blocked implementation. Next: review the native storage and
per-event reply contracts, then resume #58; no M3, external publication or deployment.

## Slack task-loop functional naming — November 12, 2026

Owner: Codex orchestrator and verified Sol High worker. **IMPLEMENTED / LOCAL VERIFIED**.
Six task-loop files, decoder symbols, fixture IDs/markers/env, imports, links and the
`verify:slack-task-loop` command now use functional names. AGENTS.md records the naming rule.
PRD SA-M1-01–05 and historical evidence paths remain for traceability; no milestone advancement.
The first renamed native run (`nori-task-loop-8Q0JNO`) failed because an explicitly skipped
pre-execution tool call counted as completed in the synthetic model. The fixture now excludes
only that exact skip marker, while counting errors with uncertain effects to prevent blind retry.
Production task-control logic is unchanged. Final checks: 20 targeted tests, scaffold/diff checks,
and actual renamed native loader/Gateway run `nori-task-loop-5tplBg` passed. Earlier failed
evidence remains retained. No vendor edits, live operations or deployment. Next: review this
naming follow-up; real Slack acceptance remains separate. [Runbook](../reference/slack-task-loop.md).


## SA-M1-01–05 / #60 native task loop — November 12, 2026

Owner: Codex orchestrator, same verified Sol High CLI implementation worker. Native pin `4a11f89`.
**IMPLEMENTED / LOCAL VERIFIED; real Slack/research/Codex product acceptance pending**.
[Evidence and limits](../reference/slack-task-loop.md): native Task/Flow/session ownership, channel-independent
skill and reversible additive ACP mode, without a new engine/store. 19 targeted units and final
expanded native run `nori-m1-PzyVU6` pass: research change/stop, ACP pending/settled/failed
cancellation, actual accepted/canonical IDs, member/revocation/foreign-scope controls and original
thread delivery while ordinary chat continues. ACP task summaries and delayed canonical visibility
are explicitly handled. Full suite: 1331 pass, 2 existing skips, 0 fail; existing ACP/Cron, loader
and skill-discovery checks pass. Earlier failed runs remain documented. User-authorized publication is tracked in [PR #74](https://github.com/rein-protocol-foundation/nori-agent/pull/74).
After merging main: 1343 tests pass, 3 conditional skips, 0 fail. Automatic code review of the
implementation found no issues; current CI/review is on the PR. Next: finish checks and report;
no merge/deployment/outreach or next task. Live acceptance remains separately gated. Product checkboxes and M0/M2/M3 remain unchanged.

## SA-OBS-02 / #68 daily receipt — November 12, 2026

Coverage follow-up (Codex, 2026-11-12): **DEPLOYED / LIVE PREVIEW VERIFIED**. Audit confirmed missing
direct Qwen and isolated Nori ACP usage in the gateway-only receipt. The operator
identified the compared OpenAI dashboard spend as unrelated local OpenCode usage.
Optional all-agent/profile collection, owned ACP exports and incomplete subtotal
marking preserve native prices and delivery history. Full suite: 1368 pass / 4
conditional skips / zero failures; native integration 1/1. PR #78 CI passed and
deployed `262878681fa6`. Native backfill added 94 records; repeat skipped all 94.
Seven daily previews and integrated sender preview passed; prices unchanged.
First scheduled delivery with expanded sources remains pending. No product milestone advances.

Owner: Codex. **DEPLOYED / ENABLED; manual native run and Slack image verified.**
[PR #72](https://github.com/rein-protocol-foundation/nori-agent/pull/72) passed all CI,
merged and deployed as `831093f8bba3` on 2026-11-12 at 09:19:57 UTC.
Nori's active bot now has `files:write`; the existing credential remains valid.
The native command job is enabled for 09:00 America/Los_Angeles to #nori-alerts.
Its manual run succeeded and delivered the previous-day PNG, independently read
back from Slack. [Runbook and evidence](../reference/daily-agent-receipt.md).
Next: observe the first clock-triggered run on November 12 at 09:00 PST; it should
skip the already-sent November 11 receipt. The next new receipt is due November 13
at 09:00 PST. Clock-triggered acceptance remains pending. This receipt slice does
not complete Axiom/channel attribution, budget alerts, SA-M0-09, M0/M1 or AC01–AC20.

Pricing follow-up: **deployed / manual live verified**. [PR #73](https://github.com/rein-protocol-foundation/nori-agent/pull/73)
passed CI and deployed as `4d627691ac62`; native `alibaba-cn` mapping priced all
44 prior-day requests. The `pricing-v2` image was read back and deduplicated.

Provider layout follow-up: **deployed / manual live verified**. Owner: Codex.
[PR #75](https://github.com/rein-protocol-foundation/nori-agent/pull/75) passed CI and
deployed `33c44dc268b5`; Provider → model USD rows, icons and bottom token summaries
were visually verified in production. Slack `provider-v3` read-back and repeated-send
suppression passed; original records remain. Native ledger audit confirmed Google/
OpenAI maker-price fallback already handles subscription aliases; the unnecessary
catalog mutation failed and was fully rolled back. Next: first clock-triggered run.
No broader product milestone advances from this layout/configuration follow-up.

## SA-OPS-01 / #66 native execution — November 10, 2026

Owner Codex; America/Los_Angeles; implementation base `b36f21b3`, investigation base `ac8d766`,
native pin `4a11f89`; #61/#69 merged. **IMPLEMENTED / LOCAL VERIFIED; no product acceptance**.
[Current evidence](../reference/sa-ops-native-authority.md): native owns execution; trusted Slack creation,
owner-scoped audit, membership-only ACP and Provider/usage boundaries are implemented. Native
Cron lifecycle/restart, two-user audit, public refusal, development-subscription default/job override,
announce, and real native child spawn/senderless execution/parent result are locally exercised.
Native fallback candidates, scoped credential/network boundaries and normalized indirect public
reachability have regression tests. Run11: Node 1309/1307/0/2, 31 targeted tests, projection,
loader, ACP, scaffold and links/diff passed. Native enable's post-commit schema error remains;
store state is checked without retry. Live Slack/production, complete memory, broader child
continuation and cancellation/revocation races remain unverified. Next: final review and already
authorized parent commit/push workflow; no deployment/new Issue. M0/M1 and governance remain open.

## Super Agent roadmap — separate scope, November 9, 2026

Super Agent M0–M3 are distinct from the historical governance milestones below. [PRD v0.6](../requirements/super-agent-nori-prd-en.md) and the [feature checklist](super-agent-feature-checklist.md) record the approved native-first direction: configuration → existing community integration → necessary thin adapter. M1 Slack/native research and existing ACP coding is first (#60/#66); M2 reuses native continuation/recovery (#58); M3 reuses Lobster/mail (#59), with first-release necessity pending. M0 remains an independent shared-Gateway/Discord milestone (#57), including useful Community Q/A, Qwen-first escalation/Magpie limits (#67), native memory/runtime compatibility (#54–#56) and Axiom usage/09:00 Slack reporting (#68). It is not a blanket prerequisite for internal tasks. M0 is unaccepted; source/CI evidence is distinct from product acceptance. Scope owner: project owner; implementation assignees pending. Tracker: [#65](https://github.com/rein-protocol-foundation/nori-agent/issues/65). This revision changes documents and tickets only; retention duration and M3 optionality remain open, not a reason to rebuild native platforms.

The product targets NGO/NPO and public-benefit operations across routine decisions, financial resource coordination, people management and community maintenance. The milestones below are the initial Foundation implementation, not the full product scope. Broader people workflows, policy-bound daily decisions and resource coordination require subsequent requirements and acceptance work.

Further product directions for discussion are fundraising and donor relations, program/service delivery, mission and impact evaluation, governance/compliance coordination, participation and protection of people served, and communications/partnerships. These are not scheduled milestones. Select an initial organization segment and an end-to-end workflow before expanding the delivery plan; define evidence of success and action authority for each. See the [PRD discussion](../requirements/PRD-agent-community-operations.md#proposed-product-extensions-for-discussion).

The local deterministic cores for proposals, governance and a rehearsal ledger are implemented and tested. PR #2 closed without registering its experimental cores. #156 adds a separate opt-in activity rehearsal to the development entry. The milestones below remain open as **production acceptance**: trusted identity, chat and website adapters, approved policy, provider receipts and end-to-end pilot evidence are still required. See [implementation and deployment](implementation-and-deployment-zh.md).

Final acceptance state: cases 2-10 of the ten synthetic Slack rehearsals are accepted on
synthetic development evidence, and case 1 was skipped by the owner and is not passed. The current
PR head carries the renamed interfaces with unit and loader-level validation only and has no live
Slack retest; `prod_*` tables are untouched and the production migration and release gates remain.
See the [v0.1 governance acceptance record](../../archive/agent/governance-acceptance-2026-09-28.md).

For a requirement-by-requirement status, see the [acceptance evidence](acceptance-evidence.md).

Discord onboarding conversation content now ships in the workspace, separately from the v0.1
governance slice: optional introductions, peer discussion, free learning resources, public in-person
events and resource contributions. A server-scoped public directory starts unconfigured, with a
synthetic example and pending conversation checks in the [onboarding guide](../reference/discord-onboarding.md).
Discord connectivity, real resource entries, search/registration/submission/reminder integrations,
persistent progress and live member acceptance remain open; these templates do not pass those gates.

The strict P0 v0.1 slice is the shorter slice in [PRD §2.3](../requirements/PRD-agent-community-operations.md): Slack
identity, a simple Contributor proposal, a simple Board vote and result, and a read-only funds
snapshot. M0 is decided for the v0.1 slice (Slack, the organization's own database, simple one-person-one-vote).
M1/M2 as written below carry the deferred remainder, including zero-budget fast track, budget
allocation, competing proposals and the weighted round model; they do not block the v0.1 slice.

| Milestone | Deliverable | Acceptance |
| --- | --- | --- |
| M0: decisions and contracts | Policy decisions, runtime version, one chat platform, storage and tool contracts | v0.1 items decided (Slack, own database, one-person-one-vote); remaining §16 decisions assigned before their phase |
| M1: member to proposal | Identity linking, draft/version confirmation, evaluation and configured zero-budget path | AC01–AC04 |
| M2: facilitated evaluation | Snapshots, deterministic ballots/tally, cutoff, budget allocation and audit | AC05–AC08 |
| M3: execution | Unique spaces, scheduling, changes, cancellation and handover | AC09–AC11 |
| M4: outcomes | Evidence and consent, separate finance state, confirmed publication and corrections | AC12–AC15 |
| M5: reliable pilot | Audience permissions, durable recovery, exceptions and pause/resume | AC16–AC20 |

## P0 release evidence

- [ ] AC01–AC04: ineligible submission rejected; valid owner confirmation; policy-scoped zero-budget approval; every funded request routed to Board. #155 adds [optional Foundation preparation, submission and receipt lookup](acceptance-evidence.md#event-proposal-review). Real proposals remain pending. / #155 已接入默认关闭的 Foundation 准备、确认提交和回执查询，仍待真实提案验收。
- [ ] AC05–AC08: frozen inputs; no proxy/late/ambiguous votes; configured abstention/recusal/quorum/ties; no overspend under concurrency. #157 verified simultaneous decisions locally. Cross-round reservation remains unverified. / #157 已在本地验证并发结票，跨轮资金预留仍待验收。
- [ ] AC09–AC11: exactly one space after retries; reminders reflect actual status; cancellation/handover updates all effects. [#156](acceptance-evidence.md#activity-reminder-service) tests scheduling, one-use delivery and authenticated IM readback with intercepted HTTP. Live acceptance remains open. / #156 已合成验证调度、一次性投递和私信回读，真实工作区、投递与跨系统更新仍待验收。
- [ ] AC12–AC15: incremental evidence; alternatives to photos; final-version and rights confirmation; unique publication; finance statuses independent. [#158](acceptance-evidence.md#activity-outcomes) verified the read-only boundary. Closed PR #2 lost prior fields and missed a late revocation. / 主线只读边界已核验，旧实验补交丢字段、入队后撤权未拦截，发布与对账待验收。
- [ ] AC16–AC19: [#159 partial evidence](acceptance-evidence.md#governance-recovery-rehearsal) · 2026-12-25 PST · Codex · 本地恢复通过，权限与暂停仍待实测。 Pending private information isolation; outage recovery; accountable exception summaries; scoped pause and controlled recovery.
- [ ] AC20: [#159](acceptance-evidence.md#pilot-gates) · 两条路径仅分段演练。 Pending end-to-end zero-budget and funded event rehearsals, including outcomes and settlement records.

P1 adds recurring communities, contributor growth, matching, feedback analysis and authorized social image/text publishing. P2 adds the second chat platform, cross-platform identity, multi-region coordination and governance evolution. No video, autonomous payments, signing, token issuance or on-chain voting in P0.

SA-OBS-02 follow-up (2026-11-13, Codex): explicit zero-usage failures for identified
models now count as $0 in receipts. DEPLOYED / LIVE PREVIEW VERIFIED: 35 tests,
scaffold/diff and PR #80 CI passed; deployed `400019cf2b01`. November 6 preview
retains cost and error count, with zero unpriced DeepSeek records; no milestone advancement.

## Documentation auto-pull — November 14, 2026

Task DOCS-AUTO-PULL; owner Codex. IMPLEMENTED / local verification; installed-controller
rollout pending. Known non-runtime docs fast-forward without build/restart/report; full
current-to-target diff keeps code, workspace policies and skills on the deployment path.
Source-sync journal preserves recovery and build-cache continuity. Configuration/maintenance
work only; no product milestone advancement. [Runbook](../runbooks/auto-update-zh.md#纯文档自动拉取).

SA-OBS-02 / #68 recovery (2026-11-18, Codex): existing receipt schedule changed via native RPC to exact 07:30 America/Los_Angeles; next run November 19 07:30 PST. Schedule read-back passed. One-retry pagination patch is local, 18/18 targeted tests and scaffold passed; deployment and first new scheduled delivery pending. No product milestone advanced. See [receipt recovery](../reference/daily-agent-receipt.md#schedule-recovery--november-18-2026).

## November 19, 2026 · Slack scheduling and development

SA-OPS-01 / SA-M1. Codex verified same-owner adjustments and scheduled SSH sandbox execution on an isolated Gateway. The later production acceptance below supersedes this staged result. [Verification](../reference/slack-scheduler-compatibility.md).

## COMMUNITY-PROFILE-LINK — 2026-11-19

Status: implemented, verification/rollout in progress. Owner: Codex. Link current Discord/Slack sender via the existing verified backend contact to public introductions. No private-history merge or role expansion. Next: native loader, companion API deployment, activation/readback; two-human live acceptance remains pending.

SA-OPS-01 / SA-M1 · Codex verified one production Slack thread creating and adjusting the same timer. Native automatic sandbox execution and original-thread delivery passed. Formal Codex acceptance remains open pending the assignment-reference rollout.

SA-OPS-01 / SA-M1 · 2026-11-19, Codex. The approved formal-channel production rollout passed timed sandbox execution, in-thread adjustment and delivery, real Codex development, autonomous parent review and indefinite summary storage. [Acceptance evidence](../reference/slack-scheduler-compatibility.md#production-acceptance-on-november-19-2026).


2026-11-19 · OCI Codex policy closeout. Owner Codex. Status complete for the approved configuration and ACP verification. The live CLI 0.170.0 parent and routine child used GPT-6.2 Astra High and Sol Low. Implementation High and default-child Medium are configured but were not separately exercised. Related product issues #58, #60 and #66 are already closed. This configuration-only closeout adds no product milestone.

## NORI-BRANDING · 2026-11-19

Partially implemented locally. Heartbeat configuration and task reply guidance updated. Direct ACP notifications and early Slack denials still require a public presentation interface. [Nori branding](../reference/nori-branding.md). Owner: Codex.

## NORI-BRANDING · 2026-11-20

Local implementation now covers marked status/error replies and configured Discord realtime voice identity. Channel-native surfaces remain pending upstream. No milestone advanced. [Coverage and pending producers](../reference/nori-branding.md). Owner: Codex.

## 2026-11-20 — Development Codex credential delivery

SA2-TASK · Owner Codex. The trusted development-channel handoff passed live acceptance for the Linear project import. All 94 tasks through v2.1 were read back in 11 milestones. Detailed results are recorded in [acceptance evidence](acceptance-evidence.md).

SA2 #200 · November 22, 2026. Owner Codex. Local Router promotion and rollback passed. Production Slack acceptance follows merge and deployment.

SA-M1 / Slack completion delivery · 2026-11-27. Original-thread routing passed the local native Gateway regression. Same-channel fallback remains open pending a durable provider-rejection route transition. [Evidence](../reference/slack-task-loop.md#slack-completion-delivery-after-a-background-task).

SA-M2 / 2026-11-29 · Codex verified receipt-gated terminal text reports for managed Slack continuations across a Gateway restart. Production deployment and real Slack acceptance remain pending. [Delivery contract](../reference/task-continuation.md#receipt-gated-slack-reports--2026-11-29)

Nori communication · December 19, 2026 (PST) · Codex. Shared clear writing and role defaults passed 50 local tests and scaffold. Pending CI, managed workspace refresh and seven live writing scenarios.

- 2026-12-19 PST · NORI-AI-NEWS · Codex · Daily posters verified on Slack and Discord. Lark awaits upload permission and live media receipts.

NORI-AI-NEWS · 2026-12-20 PST · Codex. Lark pre-dispatch upload recovery implemented. Scheduled acceptance remains open.

NORI-AI-NEWS · 2026-12-21 PST · Codex. Nori now recognizes direct plugin receipts for Lark posters. Four authorized images recovered. Check the next scheduled edition.

2026-12-21 PST · Codex · R28 · Video planning now has an isolated Monday/Friday planning and review option. Slack acceptance pending.

HERMES-FEASIBILITY · December 14, 2026 (PST). Codex completed the [replacement study](../../hermes-study/README.md). NO-GO. Prioritize worker and receipt reconciliation. No production milestone advanced.
