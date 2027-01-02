# Acceptance evidence

## ACP checkpoint copies and ledger dates

Refs #68 and #228 · SA-OBS-02 · 2027-01-02 PST · Codex · Open.
The [offline regressions](../../../tests/nori-usage-sources.test.mjs) keep
(11,1) followed by (22,2) at 24 tokens when another file starts at (22,2).
A different thread still contributes its own 24. A later confirmed reset
preserves all 84 tokens across four charges. A decrease from (22,2) to
(11,1) and a return to (22,2) keep three charges totaling 48 tokens,
with or without an explicit zero. This also holds when both totals
repeat within one millisecond. Two files sharing a repeated (22,2) before
the reset also retain all 48 tokens. Retrying in reverse skips three rows.
If the second file advances to (33,3) before the reset, the ledger keeps
four charges totaling 60 tokens and skips all four on retry.
The fragments (33,3) → (11,1) → (22,2) and (22,2) → (33,3) alone
leave the first charge ambiguous and produce no POST. With a continuous
journal, starting at (33,3) yields 72 tokens and starting at (22,2)
yields 60. Both retries skip four rows.
Repeating the final (33,3) with a one-millisecond clock difference
preserves these totals. With a further (25,3) between (22,2) and (33,3),
the same totals span five rows. Contradictory histories leave neither
starting amount on the receipt and produce no POST.
Splitting the first fragment again at (11,1) leaves the same ambiguity.
All six file orders refuse to POST until a continuous journal establishes
the 72-token or 60-token order. A retry in reverse skips four rows.
With two successive resets, all 24 orders of the four fragments
(11,1) → (22,2), (22,2) → (44,4), (44,4) → (33,3) and (33,3) → (11,1)
require evidence of the start. A continuous history starting at (22,2)
charges 108 tokens and one starting at (44,4) charges 132. A reverse
retry skips five rows. Conflicting histories produce no POST.
When advances alternate with resets, the fragments (33,3) → (22,2) →
(44,4) and (44,4) → (11,1) → (33,3) can support 120 or 132 tokens.
Both the two-file and four-file layouts require one consistent order.
Neither missing nor contradictory evidence permits a write.
Two identical runs of (11,1) → (22,2) in one millisecond retain four
charges totaling 48 tokens across a reset. A final snapshot copy adds
nothing. A separate thread adds 84 tokens. A shorter file starting at
(22,2) before the reset leaves the order ambiguous until a continuous
journal confirms that earlier start, giving five charges and 72 tokens.
For (11,1) → (22,2) → (11,1) → zero → (11,1), the four charges total
48 tokens. A copy starting at the second snapshot leaves their order
uncertain. Refresh stops before POST and the ledger stays at 48.
A continuous history proving an additional initial (22,2) permits
exactly one more charge. Retrying skips all five.
For (11,1) → (22,2) → zero → (22,2), moving the zero one millisecond
earlier or later leaves 48 tokens on the ledger. Across all six orders
of the full journal, its final snapshot and a copy missing the first
step, an uncertain extra charge stops refresh before POST. A continuous
journal proving another reset permits one additional 24-token charge.
Three (22,2) observations at offsets 0, 1 and 0 milliseconds followed
by (33,3) retain 36 tokens with a final snapshot copy. A second file
starting at the 1 ms observation creates a cycle. The reader refuses
to POST on both a fresh ledger and a retry. A three-file cycle across
midnight excludes only the disputed thread.
A journal records (22,2), (11,1), (22,2) with the middle observation
one millisecond across midnight. The day with both equal totals keeps
36 tokens and the other keeps 12. The same holds across two files
sharing the reset, with a final copy and on reverse-order retries.
At one timestamp, (11,1), (22,2), (11,1) with five cache reads only
on the final step records 28 uncached input, five cache reads and three
output tokens. An isolated final copy cannot fill the first step's
missing cache count. The ambiguous combination sends no POST, even
on retry. A complete copy keeps the original split.
The same checks cover a reset dated one or two milliseconds before
or after the first charge. A repeat reports five cache reads at the
first charge's timestamp. The intact journal still records five.
Copying only the repeat cannot raise that count to ten.
For a reset from 22/2 to 11/1 at the first 11/1's timestamp, copy both
the reset step and its repeat one millisecond later. The repeat supplies
five cache reads. Ambiguous ownership must stop the first write and any
retry without changing the ledger. A complete copy keeps five reads.
Omit the cache field from the two-snapshot copy and add the final report
as a third file. All six file orders refuse the ambiguous report, including
on reversed retries. Consistent explicit zeros allow three charges once.
After rotation, the remaining
tail cannot repeat a guarded charge. After appending a third or fifth
call to a mixed journal, the ledger keeps 36 or 60 tokens respectively.
The November 3 call and
November 5 checkpoint produce a single simulated ten-token charge in either
order, including the excluded 25-hour endpoint and one millisecond later.
A zero after both records keeps them in the same interval. A zero
between the checkpoint and the later call or at that call's timestamp
leaves two independent ten-token charges.
When a continuous journal proves a reset before midnight, equal totals
on either side remain two ten-token charges in either reporting order.
Across files, a shared (11,1) after a reset from (22,2) lets the second
file advance to (22,2). Both date orders retain 48 tokens in three charges.
If the second file instead resets to zero before returning to (22,2),
both orders retain three charges totaling 60 tokens.
For two files sharing (11,1) in (22,2) → (11,1) → (4,1) → (22,2),
all four charges survive even at one timestamp. A retry skips all four.
With per-call records in the same directory, one reset retains 48 tokens
and two retain 60. A rotated tail alone cannot add another charge.
When a file resumes at the ordinary (22,2) checkpoint and resets to
(11,1) or (4,1), rotation keeps the ledger at 36 or 29 tokens respectively.
A neighboring copy leaves the independent thread's 36 tokens readable.
When the second file starts at (33,3) and resets to (22,2) the next
day, both reporting orders retain 60 tokens across the two dates.
[Verification and remaining work](implementation-and-deployment.md).

同一线程的末条副本不再使 24 个 token 翻倍。独立线程另计 24 个。
后续确认的重置仍保留四笔共 84 个 token。累计从 (22,2) 降到 (11,1) 后回到 (22,2)，
即使重置两侧在同一毫秒各重复了一次终值，
无论中间是否显式归零，都保留三笔共 48 个 token。长日志消失后，末条副本也不能重复写入带防重标签的账目。
两份日志在重置前共享重复的 (22,2) 快照时，仍保留 48 个 token，反序重试跳过三笔。
如果第二份日志在重置前先增加到 (33,3)，账本保留四笔共 60 个 token，重试跳过四笔。
只有 (33,3) → (11,1) → (22,2) 和 (22,2) → (33,3) 两个片段时，无法确定首笔，
不发出 POST。连续日志从 (33,3) 开始时计 72 个 token，从 (22,2) 开始时计 60 个，
反序重试均跳过四笔。
末条 (33,3) 重复且时间相差 1 毫秒时，总量不变。在 (22,2) 与 (33,3) 之间再插入
(25,3) 时，两种总量各分为五笔。两份连续日志顺序相反时，小票排除争议首笔，零写入。
在 (11,1) 处再拆分首段，三份文件的六种排列均拒绝写入。连续日志证明顺序后分别
计入 72 或 60 个 token，反序重试跳过四笔。
连续重置两次时，四个片段的 24 种排列都需要起点证据。连续日志从 (22,2) 开始时
计入 108 个 token，从 (44,4) 开始时计入 132 个。反序重试跳过五笔。两份连续
日志互相矛盾时零写入。
重置和增量交替时，(33,3) → (22,2) → (44,4) 和 (44,4) → (11,1) → (33,3)
可以对应 120 或 132 个 token。无论分成两份还是四份日志，只有一种明确顺序时
才允许写入。证据缺失或互相矛盾时零写入。
同一毫秒内重置前后各有一段 (11,1) → (22,2) 时，保留四笔共 48 个 token。
末条副本不增加费用，独立线程另计 84 个。若短文件从重置前的 (22,2) 开始，
顺序不明时拒绝写入，连续日志证明还有更早的起点时计入五笔共 72 个 token。
(11,1) → (22,2) → (11,1) → 归零 → (11,1) 共四笔 48 个 token。加入从第二条
开始的截短副本后，顺序有歧义，刷新不发出 POST，账本仍为 48 个。连续日志证明
另有更早的 (22,2) 起点时只新增一笔，重试跳过全部五笔。
(11,1) → (22,2) → 归零 → (22,2) 中，归零时间前后偏移 1 毫秒均保留 48 个 token。
完整日志、末条副本和缺首条的副本按六种顺序读取，归属有歧义时都不发出 POST。
连续日志能证明还有一次重置时，才允许再计 24 个 token。
(22,2) 在第 0、1、0 毫秒各出现一次，再增加到 (33,3)，加末条副本仍计 36 个 token。
若另一个文件从第 1 毫秒的观察开始并形成循环，空账本和重试均不写入。三份文件
跨午夜形成循环时只排除争议线程。
日志依次记录 (22,2)、(11,1)、(22,2)，中间一笔相差 1 毫秒且落在午夜另一侧。
两次同额累计所在日计 36 个 token，另一日计 12 个。拆成共享重置步骤的两份
文件、加入末条副本、反序重试，计量均不变。
同一毫秒依次出现 (11,1)、(22,2)、(11,1)，仅末条报告缓存读取 5，计普通输入
28、缓存读取 5、输出 3。单独的末条副本不得给首笔补入缓存。归属有歧义时
首次刷新和重试均不发出 POST，完整副本保持原计价分项。
重置时间比首笔早或晚 1 至 2 毫秒，后续重复快照在首笔时间报告缓存读取 5。
完整日志仍只计 5，单独复制末条后不得增至 10。
首笔为 11/1，累计从 22/2 重置为同一毫秒的 11/1。再过 1 毫秒补报 5 个缓存
读取。若同时复制重置和补报两条，归属不明时首刷和重试都应拒绝写入，账本
保持原样。复制完整日志仍计 5 个缓存读取。
从末两条副本中去掉缓存字段，再用第三份文件单独提供末条补报。六种文件顺序
及反序重试均拒绝有歧义的补报。各份记录明确报告零且一致时，三笔用量各计一次。
混合日志追加第三次或第五次调用并轮换后，账本分别保留 36 或 60 个 token。
11 月 3 日调用与 11 月 5 日累计按两个顺序模拟入账，在 25 小时端点和再晚 1 毫秒时均只计 10 个。
两条记录之后才归零时仍只计一笔。累计与后续调用之间归零或恰在调用时归零，保留两笔各 10 个 token。
连续日志证明午夜前发生重置时，两侧相同终值按两种顺序均保留两笔各 10 个 token。
累计 (22,2) 重置后，两份日志共享 (11,1)，第二份续写到 (22,2)，正反序均保留三笔共 48 个 token。
如果第二份先归零再回到 (22,2)，正反序均保留三笔共 60 个 token。
两份文件在 (22,2) → (11,1) → (4,1) → (22,2) 中共享 (11,1) 时，即便时间相同，
也保留四笔共 60 个 token，重试跳过全部四笔。
同目录有逐调用记录时，一次重置保留 48 个 token，两次保留 60 个。轮换后仅剩末条也不能再次入账。
从普通累计 (22,2) 续写后重置到 (11,1) 或 (4,1)，轮换后账本分别保持 36 或 29 个 token。
邻日存在副本时，独立线程的 36 个 token 仍能读回。第二份文件从 (33,3) 续写，
次日重置到 (22,2)，正反序报账均保留两天共 60 个 token。
工单保持开放。[验证与待办](implementation-and-deployment-zh.md)。

## Narrowing a protected ACP export

Refs #68 and #228 · SA-OBS-02 · 2027-01-01 PST · Codex · Open.
On `c40449b9`, four of 54 synthetic comparisons failed. For a ten-token
checkpoint, a neighboring ten-token response hid the row. Nine tokens
caused a false rejection. The [source tests](../../../tests/nori-usage-sources.test.mjs)
check both midnight directions. A neighboring 9 or 10 preserves the 10,
11 blocks the write, and either order of reporting the two dates leaves
one simulated charge in these wide-export cases. Separate direct-read
limitations remain in the [verification record](implementation-and-deployment.md).
Live acceptance remains pending.

基线 54 项合成对照中 4 项失败。修复后，洛杉矶午夜前后两个方向均通过。
邻日调用为 9 或 10 时保留当日累计 10，11 时拒绝写入。宽导出对照按两种顺序均只记一笔。
独立直读问题见[验证记录](implementation-and-deployment-zh.md)，尚未做真实环境验收。

## Native usage counters

Refs #68 · SA-OBS-02 · 2027-01-01 PST · Codex · Open. On `30ce3810`, eight of
16 standalone cases and six of ten cache cases allowed incomplete or conflicting
usage into a simulated import. All 26 passed after correction. The
[source tests](../../../tests/nori-usage-sources.test.mjs) check that an unknown
side of a call cannot become zero, compatible fragments count once and a disputed
row contributes no known charge. A gap blocks the whole write while leaving
unrelated complete calls visible. No live acceptance or subscription charge verified.

基线原生用量 16 项中 8 项失败，缓存 10 项中 6 项失败。修复后 26 项通过。
缺少输入或输出时不补零，显式零有效。相容片段合并后只计一次，争议记录不计入已知金额。
缺口阻止整批写入，其他完整调用仍可见。真实环境与套餐扣费待验收。

## Image usage conflicts

Refs #68 · SA-OBS-02 · 2027-01-01 PST · Codex · Open. At `f9bb8e99`, seven of eleven
synthetic probes failed. A reversed image/text split changed the price for one response.
Two POSTs could lose the first status and both bodies' counters.
The [CMO tests](../../../tests/cmo-direct-usage.test.mjs) now verify that conflicting
responses contribute no disputed subtotal, that refresh refuses before any write,
and that identical or compatible evidence counts once. A 429 followed by success
keeps one unknown failure, 111 generation tokens and 12 review tokens.
Two distinct successes plus review retain 234 tokens. All eleven probes passed.

基线 11 项合成复现中 7 项失败。修复后 11 项均通过。同一响应图文拆分冲突时，
不计争议金额，刷新写入前停止。限流后成功保留一次未知失败、111 个制图及 12 个复核
token。两次独立成功连同复核共 234 个。未验证真实制图、异常重试、未知费用或套餐实扣。
渠道和告警仍由 #228 跟踪。

## Linked issue attachment changes

Refs #193 · SA2-TASK · 2027-01-01 PST · Codex · Open, synthetic coverage only.
At `ec279cc8` a second GitHub issue link, a duplicate or an incomplete attachment page
after a unique baseline allowed a simulated status write and a synchronized result.
Ten of the first eleven focused cases failed. A reference link and a pull request remained valid.
The [tracker tests](../../../tests/task-tracking.test.mjs) now require zero mutations on changed
or incomplete evidence before set and retry, including a change at the last identity check.
A later history page with a changed pair cannot settle an earlier write or trigger a second one.
The [observer tests](../../../tests/task-sync-observer.test.mjs) preserve the receipt and cursor
even during a simultaneous peer outage. No external pair was read or changed.
The revised status check accepts issue lists and creation forms, while repeated slashes
in a competing issue URL cannot bypass the check. The prior loss of a competing choice remains open pending a new environment.

初值唯一时，旧版仍会在写前出现第二个工单链接、重复链接或附件分页不完整后写入。
本地回归确认写前拒绝，写后读回不能误报成功，观察器不推进游标。普通参考链接、
拉取请求、列表和新建入口可保留，重复斜杠不能绕过检查。未操作真实工单对，外部同步覆盖问题仍待新环境验收。

## Linear review reads

Refs #216 · SA2.1 · 2026-12-31 PST · Codex · Scenario 6 open. On `97372b98` the review client rejected an explicit null Linear trash flag.
The corrected candidate matched the patched client byte for byte. The operator verified both actors and
read four synthetic pairs with unique issue attachments, complete pages, Linear Done and GitHub
closed as completed. An independent Mac mini Codex agent reviewed the test for Admin. It returned
round one because workflow mappings alone did not prove coverage, then signed acceptance of the
four-pair readback in round two. Only coverage was retested. These receipts cover the candidate
read test only. Live Slack assignment, reviewer exchange, access boundaries and the original
ticket's two-round history still need verification.

场景 6 未关闭。原主线拒绝 Linear 的显式 null 回收站标记。修复文件与测试候选逐字节一致。
操作员核对双方身份，只读验证四组合成工单的唯一关联、分页完整性及双端完成状态。
测试审核由独立 Mac mini Codex Agent 代 Admin 完成。首轮仅有状态映射，因缺逐单证据退回。
第二轮只复测覆盖范围，核对四组读回并签收。签名仅覆盖候选客户端只读测试。
仍需验证真实 Slack 派单、验收互动、报告权限边界与原单两轮记录。

## Concurrent edits on a linked pair

Refs #193 · SA2-TASK scenario 4 · 2026-12-30 PST · Codex · Open, live failure reproduced.
At 20:47:57 PST two independent Codex contexts edited one new synthetic [test issue](https://github.com/rein-protocol-foundation/nori-agent/issues/620)
and its official Linear peer under linked Nori accounts. An independent Mac mini Codex agent
performed the test review for Admin and the GitHub edit. This exercise establishes no independent
human identities. From Backlog and Open, the Linear Done request on `92d94333` and the GitHub
`not_planned` close overlapped for 158 ms. Both succeeded. The GitHub response confirmed
`not_planned`. Its next observed reason was `completed` with the same second-level revision.
The tracker reported `synchronized`. Both sides stayed closed without further edits.

GitHub GraphQL exposed two distinct close events in the same second, first `NOT_PLANNED` and
then `COMPLETED`. REST events omitted the second reason. The new reader independently read
both reasons on the existing closed pair. Linear returned Done with an empty history on the
initial readbacks. These observations establish neither the second writer nor a complete audit trail.
The new [regression](../../../tests/task-tracking.test.mjs) failed on the old implementation
and reports conflict locally with delayed Linear history. Upgrade checks retain legacy event IDs
and acknowledgement order while presenting unsupported success as unverified. Late rows strictly
before each provider's baseline neither trigger a conflict nor prove a new change. An outage
requires fresh confirmation without another source write. Scope refusals on #131 remain separate.
Repeat on a newly authorized pair after review and deployment. Capture both initial versions,
requests, histories and the receipt before any intervention. Verify preservation independently
of detection. Never reopen the original test pair.

测试审核由独立 Mac mini Codex Agent 代 Admin 完成。两次编辑由独立执行上下文操作关联的
Nori 账号。GitHub 已接受的关闭原因随后被覆盖，旧版漏报。新读取器在已关闭测试单上只读核实
两条原因，本地回归通过。待另行授权新测试对，分别验证冲突报告和双方改动保留情况。

## Passive Slack decision owner

Refs #196 #199 · v2 scenarios 5–6, 9 · 2026-12-30 PST · Codex · Open, synthetic only.
[Registered hook tests](../../../tests/slack-text-window.test.mjs) exercised an optional fixed
decision owner on the existing passive Slack path. Two registrations shared one reservation.
Revocation before evaluation recorded zero calls. A negative answer recorded one call and gate
silence. Late, unchecked and over-limit results could not admit a worker. Only the original main
worker and matching run could attach a simulated final payload and a deduplicated delivery receipt.
The [operator checks](../reference/slack-participation.md#optional-spending-limits-for-a-private-slack-text-window)
remain mandatory before activation. Verify all chargeable paths, then collect fresh multilingual
requests, clarification, chatter and silence after admission. Match real source, decision, worker
and delivery with an independent Slack read.

Refs #196 #199 · 2026-12-30 PST · Codex · 开放，仅合成验证。原参与链路可选独立分类角色，默认关闭。
两次注册共享一次预留。调用前撤权记录零次，分类后拒绝记录一次并在入口静默。
过期、未校验和超限结果均未放行工作器。只有原 main 工作器及对应运行可关联模拟最终回复和去重后的投递回执。
启用前仍须核对私有受众和所有费用路径。真实多语求助、澄清、闲聊、放行后静默以及独立回读的同源投递证据均待验收。

## Assignment review owner

Refs #212 · v2.1 scenario 2 · 2026-12-29 PST · Codex · Open, synthetic only.
[Decision tests](../../../tests/assignment-budget.test.mjs) exercise an explicit owner for registration,
closed candidate comparison and progress. Missing vocabulary, ambiguity, a duplicate, revocation,
a changed owner or a timeout prevented creation. [Router tests](../../../tests/slack-text-window.test.mjs)
resolve the separate pin via the public SDK with a floating main role and reject a mismatched pair.
Check the [trial configuration](../reference/assignment-intake.md), spending boundaries and actual
native dispatch before a fresh authorized assignment. Verify one Linear source, one official GitHub
mirror and the original thread's link, goal, acceptance and next step. No live acceptance yet.

仅合成验证。独立角色覆盖登记、已关闭候选比较及进度审核。词表不全、歧义、重复、撤销、角色漂移或超时
均未新建。通过公开 SDK 核对独立定版和主角色浮动选模。待核实费用、原生分发及新授权交办的唯一源单、
唯一官方镜像、原线程链接、目标、验收条件和下一步。

R28 / Discovery · 2026-12-28 PST · Codex. Synthetic checks covered the catalog IDs returned on Dec 26, Nori aliases, foreign IDs, revoked access, stale and fresh runs, bounded revision, queue-only completion, provider failure, empty results and redacted monitor alerts. Node passed 226 with one Linux UID skip. The watchdog suite also passed 19 standalone Python tests. No production searches or messages.

## Assignment decision deadlines

Refs #211 · v2.1 scenarios 1–7 · 2027-01-02 PST · Codex · Open, offline only.
A loopback TLS receiver counted complete POSTs from the native OpenClaw and TypeSafe
2026.11.13 decision path with Undici 8.12.3. A synthetic 3.8-second window allowed
one evaluation. Delaying CONNECT or the first HTTP 421 until 75 ms past expiry
reproduced late sends on `250729f1`. With the [window deadline](../reference/assignment-intake.md),
the counts fell from one to zero and two to one respectively. A delayed success
still consumed one slot and one POST and gave no usable result. An immediate 421
followed by 200 still delivered two identical POSTs between SDK checks 10 and 11
(14 total). These observations establish neither a retry ceiling nor provider billing.
[Regression tests](../../../tests/assignment-budget.test.mjs) simulate the boundary
without contacting a provider. Verify an independent spending bound before live
acceptance. The three fresh ordinary interactions and both tracker counts remain pending.

仅离线验证，工单开放。使用锁定版原生决策路径和本机 TLS 接收端，在 3.8 秒窗口内预留一个名额。
将连接或首次 421 响应延迟到截止后 75 毫秒，修复前后完整 POST 分别从一次降至零次、
两次降至一次。延迟成功仍占一个名额、发一次请求，结果被拒。立即返回 421 再返回 200 时，
共 14 次 SDK 检查，第 10 与第 11 次之间仍收到两份相同请求。不能据此推算重发上限或真实费用。
待独立核实费用硬限制后，再逐条验收新提问、查进度和讨论想法的回复及双端工单数。

## Slack assignment limits

Refs #211–217 · v2.1 scenarios 1–7 · 2026-12-28 PST · Codex · Local only, open.
[Decision tests](../../../tests/assignment-budget.test.mjs) cover pre-call claims, 65 candidates,
progress, concurrent workers, process death, replay, expiry and revocation. A synthetic veto stopped
three ordinary requests before tracker access. [Router tests](../../../tests/slack-text-window.test.mjs)
cover fresh mentions, a singleton worker, direct and compact tool restrictions, disabled progress,
missing tools and unrelated rooms. No live account, inference, message or ticket. The earlier
assignment-disabled baseline cannot establish #211. Before live acceptance, verify the
[remaining cost boundaries](../reference/assignment-intake.md), native hooks and identities.
With intake available, check reply quality and both tracker counts after each new question,
progress inquiry and idea. Verify a new explicit assignment separately under #212.

仅本地验证，工单仍开放。合成数据覆盖登记、65 个候选分批比较、进度、并发与中断、重放、
过期、撤销及工具边界。三种普通请求由模拟审核否决，未访问工单系统。未用真实账号、推理、
消息或工单。派单关闭时的基线不足以验收 #211。待核实剩余费用边界、原生钩子和身份后，
在可派单状态下逐条核对新提问、查进度、讨论想法的回复与两端工单数。明确交办另验 #212。

## Daily API estimates

SA-OBS-02 · 2026-12-27 PST · Codex · Partial.
Synthetic checks cover CLI and gateway deduplication, price tiers, cache writes, old ledgers,
compressed Gemini metadata, rejected images and separate Codex tool evidence.
Read-only isolated exports recognized standalone calls and the configured day’s gateway
and direct rows matched published rate entries. No inference, backfill or send.
Verify a fresh [scheduled receipt](../reference/daily-agent-receipt.md) against both image
providers. A missing CLI tool breakdown must keep the subtotal marked incomplete.
PR #612 review · 2026-12-27 PST · Codex. Reproduced missing Gemini pricing. Six gateway labels now price correctly, and an unconfigured provider remains unknown.

## Authorized Slack execution lookup

Refs #190 · SA2 scenario 1 · 2026-12-26 PST · Codex · Partial.
[33 synthetic cases](../../../tests/assignment-execution.test.mjs) use an existing paired registration,
a managed Flow, a native spawn receipt and a private [explicit grant](../reference/assignment-intake.md#execution-records-across-private-threads--私有频道跨线程执行记录).
After restart, a second thread recovered the same Linear identifier, GitHub link and terminal run
with paid decisions off. Both databases stayed byte-identical. Other senders, changed rooms, revoked
identity or grants, stale events, conflicting selections, ambiguous mirrors, missing or expired records
and changes during lookup failed closed. No real account, ticket or message was used.
Still open: independently compare the original pair and settled run with a visible ordinary Slack reply
from a new session, without supplying the run ID. Prior direct Gateway calls and original-thread receipts
remain separate evidence.

33 项合成用例覆盖重启、同人换线程、跨人跨频道、撤权、过期、冲突及中途变更。关闭付费决策后，
同一用户可凭工单编号或链接查询获准执行，两份数据库内容不变。未使用真实账号、工单或消息。
仍需获准用户在新会话不提供运行号，独立比对可见回复与原工单对、原生执行记录。

## Events pilot policy

Refs #154 · AC05–07 · 2026-12-26 PST · Codex · Partial. The [decision](../requirements/decisions.md#next-events-pilot)
applies to one prospective round. [Offline tests](../../../tests/events-pilot.test.mjs) cover both clock changes,
wrong weeks, missing freezes, cutoff and cap violations, approval limits, ties, abstentions and private
audiences. The synthetic plan returned `planConsistent: true`, `backendVerified: false`, `mayOpen: false`.
[Direct calls](../../../tests/governance-write-tools.test.mjs) carrying extra policy claims failed before
identity lookup, poll creation, ballot writes or finalization. Ordinary multi-approval and stale/fresh
round tests still pass. No real identities, ballots or schedules were used.

仅下一轮 Events 试点已决。合成测试通过，普通多选轮次及新旧轮次隔离回归通过。
检查器不能开票。仍需绑定获授权轮次并验证个人票保密和结果受众。

2026-12-26 PST · Codex · Refs #154 · AC05–07 · Partial.
[Foundation #74](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/pull/74)
deployed at `9f270db`. An empty POST returned 403 with no body. The
[private IM examples](../../../tests/events-private-im.test.mjs) specify the audience,
projections and silence required on duplicate or failure. These are offline comparisons only.
The ordinary Board tools rejected unlisted synthetic IMs twice without identity or ballot calls.
The [transport gap](../requirements/integration-contracts.md#private-events-ingress-remains-blocked)
prevents enabling private voting. No verified receipt delivery, isolation or live acceptance.

后端已发布，空请求被拒绝。合成样例仅校验预期受众、字段和失败行为。普通董事工具重复拒绝未列入
范围的私信，未查身份或选票。当前无法在持久化前独占原始签名请求，未接入、未投递、未实测。
The [remaining backend checks](../requirements/integration-contracts.md#events-pilot-preflight) and separate authorization block live acceptance.

## Slack text window

v2 / #196 · 2026-12-26 PST · Codex · Partial. [Ten synthetic cases](../../../tests/slack-text-window.test.mjs) exercised the registered router and participation callbacks with a stubbed classifier and transport. A fresh passive Spanish question reached the original rubric once. Missing reservation, other sender, replay, expiry, changed authority and retry exhaustion could not authorize another decision. The scoped worker made no model-routing decision, sent no tool definitions, refused tool calls and stopped at the configured two requests despite simulated 503s. Concurrent unresolved runs blocked attribution until settlement. These are separate hook and worker tests. No Slack delivery, hosted inference, actual price or language judgment was tested. Follow the [activation limits](../reference/slack-participation.md#optional-spending-limits-for-a-private-slack-text-window) before new live help, chatter, clarification and post-admission silence cases.

v2 / #196 · 2026-12-26 PST · Codex · 部分验收。十项合成测试用模拟分类器和传输核对注册回调。新西语求助进入原有判定一次。缺预留、其他发送人、重复、到期、撤权和重试耗尽都无法获得新授权。工作器未调用自动选模、未发送工具定义、拒绝工具执行，模拟 503 后仍受两次请求上限约束。同会话多次运行未结束时拒绝归属。入口和工作器分别测试，未验证真实 Slack 投递、托管推理、账单或语言判断。全链费用可控后，仍需用新消息验收多语言求助、闲聊、澄清和准入后静默。

## Slack thread attachment receipt

SA2 scenario 7 · Refs #197 · 2026-12-26 PST · Codex · **Open, synthetic coverage only.**
[Local checks](../../../tests/slack-attachment-receipt.test.mjs) reject missing thread facts, foreign cards and senders, stale requests, unrelated files and non-text inputs. The [native fixture](../../../tests/fixtures/slack-attachment-receipt-native.ts) uses synthetic Slack callbacks and a disposable host store. It renders the host's buttons, submits the parsed denial or one-time decision to the SDK, observes which handler runs, checks the dispatcher output and detaches. The positive control supplies the file's source ID. It cannot establish what a Slack upload actually carries. No test handler is installed in the gateway.

[Native CI on b94fd3ab](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/52060963946/job/160973758413) passed after the fixture accepted the SDK’s exact local path alias. The suite had 3,121 passes, 33 skips and no failures.

The pin can substitute thread-starter media for missing direct media in Slack preparation. A receipt requires independent proof that the file belongs to the current message. The native approval has a 30-minute pending lifetime and the request type exposes no shorter binding lease. A local time check cannot cancel an outstanding host approval. Missing owners can fall back to regular dispatch. Keep live use blocked until expiry, provenance and a zero-inference fallback are enforced. Acceptance still requires an authorized new private thread, one-time human approval, owner and source correlation, independent Slack readback and verified removal.

仅限合成验证。b94fd3ab 原生 CI 通过，3,121 项通过，33 项跳过，无失败。原生测试由宿主签发审批选项，模拟点击并核对拒绝、一次批准、处理顺序及撤销。正例显式提供附件来源，未证实真实上传具备该字段。审批等待期、绑定期限、首帖附件继承及常规派发回退仍需保护。未安装插件。待授权新线程逐条核对本人批准、接管、收件端读回和撤销。

## Fixed draft command in a Slack test thread

SA-M3 / Refs #237 · 2026-12-29 PST · Codex. Synthetic only. Five [regressions](../../../tests/partnership-workflow.test.mjs) cover a distinct owner-only thread, rejected tool targeting, unchanged existing cards, permission withdrawal and two independent resets. Cancellation issued zero sends. Approval and refresh shared one simulated receipt across restart with one send. Live acceptance still needs the approver's clicks, visible results and matching provider evidence.

仅合成验证。管理员测试线程独立使用固定收件人，普通工具和原有草稿沿用原清单。两轮分别恢复。取消零发送，批准后重启并刷新仍只有一次模拟发送。待本人点击并核对可见结果及服务商回执。

SA-M3 / Refs #237 · 2026-12-26 PST · Codex · Synthetic only. Five new [workflow tests](../../../tests/partnership-workflow.test.mjs) exercise opt-in, exact thread and approver, one recipient, concurrent retries, restart, lost card receipt and membership revocation. A cancelled draft has no send intent or receipt. A second fixture accepts one simulated send and verifies the same receipt with one read. Text decisions, text refresh and tool edits fail. The public SDK smoke check produced one card across two commands. The pinned CI fixture also checks model and provider counts.

仅合成验证。未启用、收件人不唯一、身份或线程不符时拒绝。并发、重启、丢失卡片回执或撤权均不会重建。取消无发送意图和回执，另一组合成审批仅受理一次，刷新只读同一回执。命令不能替代按钮，工具不能改稿。仍需在两条获准的新线程中由本人先取消，再批准并刷新，分开核对界面、零发送、唯一受理回执、送达事件及无重发。

## Persistent agent approval

Refs #359 · 2026-12-26 PST · Codex · Partial. [Synthetic tests](../../../tests/agent-creation.test.mjs) recorded one simulated creation across concurrent and subsequent attempts. Cancellation, timeout, an expired turn, changed arguments, a change in the configured request workspace or channel, missing approval and lost requester authority each recorded zero. The [SDK proposal](../reference/slack-development.md#approval-in-the-designated-slack-channel) covers what remains unverified, including the decision channel and current reviewer authority. No live approval or creation.

Refs #359 · 2026-12-26 PST · Codex · 部分验收。并发执行及后续重试合计仅一次模拟创建。取消、超时、请求轮次过期、改参、请求工作区或频道配置变化、缺少批准及请求者失权均为零次。尚无法核验实际批准频道与审批人当前权限，见上方 SDK 建议。未触发真实审批或创建。

## Task control denial

Refs #359 · 2026-12-25 PST · Codex · Partial. A missing sender or a membership lookup exception blocked task stop before execution. The task stayed unchanged and cancellation count stayed zero. A missing sender or loss of membership confirmation after admission prevented continuation creation in all three synthetic fixtures. No flow or run appeared. The latter case uses the authorizer's failure result (`false`). These checks establish no independent guarantee of human origin.

Refs #359 · 2026-12-25 PST · Codex · 部分验收。发送者缺失或成员查询异常时，停止任务的请求在执行前被拒绝，任务未变化，取消次数为零。三种合成夹具中，发送者缺失或准入后无法确认成员资格均未调用流程创建，也未产生流程或运行记录。后者使用授权器查询失败时的返回值 `false`。这些检查无法独立证明请求来自真人。

SA2.1 / #217 · December 25, 2026 (PST) · Codex. Scenario 7 remains open. The [isolated tests](../../../tests/assignment-privacy.test.mjs) observed no tracker request or receipt for private input, a private term in any draft field, a publication veto, a member outside the sender grant or a different delivery thread. The latter two could neither resolve nor update the original ticket. A fresh approved summary survived a dropped Linear response, delayed attachment and redelivery. One Linear source and one simulated bot mirror contained exactly the approved fields and public marker. One thread receipt, zero direct GitHub writes. No raw message or private marker in captured tracker requests, issues, results or receipt. With separate authorization, verify real Slack identities and events, both negative searches, exact public content, creation counts and official association on a new case. Keep evidence private.

SA2.1 / #217 · 2026-12-25（PST）· Codex。场景 7 仍开放。隔离测试中，私密原文、草稿任一字段夹带私密词、公开审核否决、成员无交办授权及回复线程不符均未触发工单请求或回执。后两者也无法查询或更新原单。获准账号另发摘要，模拟 Linear 响应丢失、关联延迟和重投后，源单和模拟官方镜像各一张，内容仅含获准字段与公开标记。原线程回执一次，未直接写 GitHub。捕获的工单请求、两端记录、结果和回执均未出现消息原文或私密标记。另获授权后用新案例私下核对真实 Slack 身份和事件、拒绝后两端无记录、获准后公开内容、创建数量及官方关联。

SA-M0-04/07 · #224 · 2026-12-25 PST · Codex. [Fault tests](../../../tests/community-memory-deletion.test.mjs) passed for an unindexed marker, stale owner access, warm results, separate chunk and FTS residues and lost controls. [Archive-only CI](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/51787903282/job/160102987688) reproduced owner keyword recall after recreating the same DM. The [native fixture](../../../tests/fixtures/community-session-memory.ts) now verifies explicit memory forget by exact synthetic session ID before archiving the transcript. [Passive replacement recall](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/51789100240/job/160106892082) timed out after the forgotten marker had stayed absent. The probe records passive recall separately, checks a saved hit and repeated queries before and after native sync targeting only the replacement ID, reads SQLite independently before restart can repair it, and checks the replacement DM, another DM, the room and main. No forced rebuild. [Native CI on 3a7d24af](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/51790581512/job/160111629585) passed warm and cold checks. Forget removed one indexed chunk. The replacement keyword was absent from SQLite and search before targeted sync and visible to its owner afterward. Automatic indexing remains unverified. This checks search visibility and derived indexes. Archive bytes, backups and authorized two-person cross-platform acceptance remain separate.

合成故障测试通过，覆盖未入索引、本人仍可读、热查询残留、索引正文或全文检索残留和对照丢失。仅归档后重建同一私信，CI 复现本人仍可检索旧标记。原生探针现先按合成会话 ID 显式遗忘并检查索引清除，再归档并重建私信。旧值保持不可见，但被动等待新标记回读超时。现单列被动回读结果，仅对新会话定向同步，并检查旧命中、同步前后重复查询、重启前独立读取的 SQLite 索引和重启后的检索，并核对新私信、另一用户、公共房间和主助手。3a7d24af 原生 CI 热查询与冷启动通过。显式遗忘移除一个索引块。新关键词在定向同步前未入库且无法检索，同步后本人可回读。自动索引仍未证实。此项不证明归档或备份物理清除，跨平台双人实测仍待授权。

SA2.1 / #216 · December 25, 2026 (PST) · Codex. Scenario 6 remains open. Five new [tests](../../../tests/task-links.test.mjs) use throwaway SSH keys, two linked simulated runs and a local readback. One simulated Linear issue retains the offer, return reason, retest and acceptance. Only the returned item was reevaluated. GitHub remained read-only. Delayed closure and cancellation failed the completion check. Also covered hidden sessions, weak store permissions, changed reviewer, late return, lost replies and competing claims. With separate authorization use a fresh Slack case. Privately verify actual reviewer identity and events, both receipts, report access and denial, fix and run references, original Linear comments and official GitHub closure.

SA2.1 / #216 · 2026-12-25（PST）· Codex。场景 6 保持开放。五项新增测试使用临时 SSH 密钥、两次模拟运行和本地读回。同一模拟 Linear 单保留送审、退回原因、复测与接受，仅重测退回项。GitHub 只读，延迟关闭和取消均未判完成。另覆盖会话不可见、私有库权限放宽、评审人变化、迟到退回、丢响应和并发占位。另获授权后用全新 Slack 案例，私下核验真人身份和事件、双轮回执、报告访问与拒绝、修复和运行引用、原单评论及官方镜像关闭状态。

SA2.1 / #215 · December 25, 2026 (PST) · Codex. Scenario 5 open. Six [synthetic tests](../../../tests/assignment-progress.test.mjs) cover two host run IDs on one Linear pair across restart, admin and workspace checks, revocation, concurrent edits, competing updates, stale inputs and uncertain writes. Trackers, authority, Slack and Jev were simulated. With separate authorization use a fresh public test case in the approved channel. Privately verify both Slack events, roles, actual task execution and blocker, Linear and official GitHub IDs, both run references, human edits and the executed next step.

SA2.1 / #215 · 2026-12-25（PST）· Codex。场景 5 仍开放。六项合成测试覆盖重启后同一工单双端关联与两次主运行、管理员和工作区校验、撤权、并发编辑与竞争写入、旧消息及写后不确定。工单、权限、Slack 和 Jev 均为模拟。另获授权后在指定频道用全新公开测试案例，私下核实两条 Slack 事件、角色、真实执行与阻塞、Linear 和官方 GitHub 镜像编号、两次运行引用、人工修改和实际执行的下一步。

SA2.1 / #214 · December 25, 2026 (PST) · Codex. Scenario 4 remains open. Run `node --test tests/assignment-*.test.mjs` (32 passed). A second SQLite connection saw the intent before the simulated Linear write. Concurrent retries after a dropped request made no further writes. The writer process exited after the simulated commit and before returning the response. With delayed visibility, redelivery went from `write_unknown` to `sync_pending` to `paired` on the original UUID. One Linear issue, one simulated bot mirror, one thread receipt and no GitHub write. After separate authorization, run a new Slack case in an isolated instance. Privately verify actual event, source and mirror IDs, counts, sync replies and restart evidence.

SA2.1 / #214 · 2026-12-25（PST）· Codex。场景 4 保持开放。32 项合成测试通过。独立 SQLite 连接在模拟 Linear 写入前读到持久意图，断连后并发重投没有重复写入。模拟提交成功后、返回响应前退出写进程。延迟展示源单和镜像，重投依次得到写入待核对、待同步、已配对，始终对应原 UUID。源单、模拟官方镜像、线程回执各一条，GitHub 写入为零。另获授权后在隔离实例用全新 Slack 交办实测，私下核对事件、两端编号和数量、同步回复及重启证据。

SA2.1 / #213 · December 25, 2026 (PST) · Codex. 27 synthetic intake tests now include short thread replies and a three-character Linear ID. Live scenario 3 pending. / 合成登记测试增至 27 项，覆盖线程短回复和三字符 Linear 编号。场景 3 待真实验收。

SA2.1 / #213 · December 25, 2026 (PST) · Codex. Scenario 3 remains open. 25 synthetic intake tests include Slack redelivery, original threads, both tracker links, paraphrases, conflicting candidates, explicit selection, closed results, audience changes and concurrent drafts. Jev and tracker responses were simulated. With separate authorization use fresh Slack cases and verify actual pair counts, clarification and only the selected issue receiving an authorized update. Keep event and account evidence private.

SA2.1 / #213 · 2026-12-25（PST）· Codex。场景 3 未关闭。25 项合成登记测试覆盖重投、原线程、双端链接、改写、歧义选单、已关闭结果、受众变化与并发草稿。Jev 与工单响应均为模拟。另获授权后用全新 Slack 案例核实实际双端数量、澄清回复及仅对选定工单的获准更新。事件和账号证据仅留私有位置。

SA2.1 / #212 · December 25, 2026 (PST) · Codex. Four new tests failed under the Bot-only policy, then passed with explicit Linear app attribution. Both GitHub reads must match the pinned app ID, slug and configured User ID. Synthetic checks covered manual copies, conflicting actors, wrong repository, timing, duplicates, recovery, original-ticket lookup and progress across restarts. Existing Bot mode retains its progress scope. Still needed from the assigned operator: a fresh authorized assignment and private evidence of the single official mirror and original thread receipt.

SA2.1 / #212 · 2026-12-25（PST）· Codex。旧配置下四项新增测试失败，显式配置官方应用代用户同步后通过。GitHub 详情和列表都须匹配固定应用 ID、slug 和预期作者 ID。合成验证覆盖手工副本、身份冲突、错误仓库、时序、重复镜像、恢复、原单定位及跨重启续办。保留旧 Bot 进展范围。待指定执行者用新授权交办核对唯一官方镜像和原线程回执，证据私下保留。

SA2.1 / #212 · December 25, 2026 (PST) · Codex. A fourteenth synthetic intake test verifies the Nori membership refusal makes no issue request and a new authorized event returns one Nori receipt in its own thread. / 第 14 项合成派单测试验证 Nori 拒绝未通过成员核验的请求，未访问工单系统。新授权事件在自己的线程收到一条 Nori 回执。

SA2.1 / #212 · December 25, 2026 (PST) · Codex. Scenario 2 remains open. Thirteen synthetic tests cover multiline assignments, authorized drafting, one Linear mutation, thread receipt, unique bot mirror, refusals, concurrent requests, lost responses and restart discovery. Published SDK 2026.11.13 loaded the documented example and produced the scoped prompt from a synthetic dispatch and matching user write. No live calls. With separate authorization, verify a new ordinary assignment without ticket wording in the test channel. Retain private creation records, one Linear ID and one official GitHub peer, plus the actual thread link, goal, criteria and next step.

SA2.1 / #212 · 2026-12-25（PST）· Codex。场景 2 未关闭。13 项合成测试覆盖多行交办、授权拟单、Linear 单次首写、原线程回执、唯一机器人镜像、拒绝、并发、响应丢失和重启查重。已发布 SDK 2026.11.13 加载示例配置，合成派发与消息写入匹配后生成登记提示。未调用真实服务。另获授权后用全新、不提建单的普通交办核对两端创建方向、数量、官方关联和原线程链接、目标、验收条件、下一步。私有证据留在受控位置。

### Auxiliary inference and run ownership

SA-M0-05/06/07 · SA-OPS-01 / #56 · December 25, 2026 (PST) · Codex · Partial, for #229.

The [gateway probe](../../../scripts/verify-scoped-routing.mjs) uses two synthetic Discord senders per room. A [test provider wrapper](../../../tests/fixtures/scoped-routing-order.mjs) holds A immediately before Rein. It leaves the native signal intact and requests cancellation by exact session ID. In the [f7da72da job](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/51802526944/job/160149425234) both normal requests reached loopback. With immediate cancellation, A dispatched before settlement and was refused. With a delayed provider, A's signal aborted, A settled, B entered and only then did A first call Rein. A was refused before B dispatched. In both cancellation cases the two hashed admission rows matched their senders, only B reached loopback and the agent spent one daily request.

That job failed the subsequent assertion requiring a cleanup warning. The [stream guard](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/embedded-agent-runner/run/llm-idle-timeout.ts#L609-L623) races creation against cancellation and handles late disposal separately. The [cleanup join](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/embedded-agent-runner/run/attempt-session-settle.ts#L26-L55) tracks the prompt and abort promises. Two offline function controls with synthetic dependencies distinguished a cancelled prompt with late iterator closure from a pending prompt that logged a 500 ms timeout with uncertain cleanup. CI holds the provider across that window and B's entry. It reports a timeout only for a matching native warning. For gateway timeout acceptance, a supported way to hold the tracked prompt or abort through cleanup is still needed.

On [OpenClaw 4325eea7](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/embedded-agent-runner/stream-resolution.ts#L268-L292), the credential wrapper checks current authority before and after lookup. Five in-memory host function cases covered normal flow, cancellation before prompt, before dispatch, during credential lookup and timeout. Closing the host lease also refused entry. Publishing settlement while artificially retaining valid authority did not. These controls do not establish a native unrevoked late call. The CI delay starts inside the provider hook, downstream of those host checks. Router admission retirement is observable in SQLite. The SDK does not expose the host's private lease state to that hook.

The 503 retry uses scoped fallback. [Runtime checks](../../../tests/scoped-router.test.mjs) reject nonempty host fallback lists. The fixture disables memory flush and does not force compaction. A real compaction run, independent capture and media delivery with metering, and current quota windows remain open.

2026-12-25（PST）· 部分验证，供 #229 使用。每组由两名合成发送者共用一个 Discord 会话。测试包装器在进入 Rein 前暂停 A，按宿主会话 ID 取消，不替换信号。f7da72da 的正常组两次均到达本机上游。立即取消组中，A 在结算前调用并被拒。延迟组中，A 收到取消信号并结算，B 进入后 A 才首次调用 Rein，遭拒后 B 发出请求。两个取消组的准入记录均与两名发送者匹配，仅 B 到达上游，Agent 日计数为一。

该作业随后因缺少清理超时警告而失败。固定版宿主在取消时结束对流创建的等待，另行处理迟到的流。清理阶段跟踪提示词任务和取消任务。两项断网函数对照分别观察到取消后关闭迟到的迭代器，以及提示词任务仍在等待时出现 500 毫秒超时警告、清理结果不确定。CI 将提供方暂停至超过该窗口且 B 已进入，只有对应运行的原生警告能证明超时。网关清理超时仍需能让宿主跟踪的任务持续到清理阶段的公开接口。

固定版宿主在凭据读取前后复核授权。五项内存夹具覆盖正常、提示词前取消、发送前取消、读取凭据期间取消和超时。关闭授权会拒绝请求。人为保留有效授权时仅发布结算事件仍可调用，不能据此认定原生可达。CI 暂停点在宿主授权检查之后，只能直接观察路由账本结算与取消信号，插件无法读取宿主私有租约。503 属于受限路由内部回退，配置检查拒绝非空宿主回退。夹具关闭记忆刷写，未强制压缩。原生压缩、独立身份捕获、媒体送达及计量、实际额度窗口仍待验收。

SA-M0-05/06/07 · SA-OPS-01 / #56 · December 25, 2026 (PST) · Codex. Partial.

- [Simple completions](../../../tests/router-tool-call-guard.test.mjs) respect an agent's explicit list, including an empty one. An agent with no entry retains ordinary routes. With any entries configured, an absent agent ID cannot select a route. Coding Plan and privileged routes stay unavailable. An allowed summary neither consumes nor restores the user prompt allowance and cannot replace the [foreground gateway receipt](../../../tests/subscription-provenance.test.mjs). Scoped simple completions still lack an audience grant and are refused.
- [Scoped tests](../../../tests/scoped-router.test.mjs) give two senders one session, model and remaining daily request. A's cancelled first call after settlement leaves B the request with the run guard on or off. A simulated monthly 429 spends one attempt even with the guard off. Disabling registration and reopening the ledger preserves that daily count.
- **Open negative control.** Remove only `controller.abort()` in the cancelled first dispatch test. The rejection assertion fails. In a separate instrumented run the old ordinary wrapper reached mock transport using B's reservation and B's own attempt failed. This predates dispatch, outside #587's in-flight checks. No native reproduction or live charge established.
- OpenClaw `4325eea797` [prepares transport](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/embedded-agent-runner/run/attempt-session-runtime-prepare.ts#L632) before the [prompt gate and submission](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/embedded-agent-runner/run/attempt-prompt-phase.ts#L248-L279). The [wrapper](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/embedded-agent-runner/extra-params.ts#L574-L590) and [stream options](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/packages/llm-core/src/types.ts#L79-L181) provide no authenticated run lease. [Compaction](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/embedded-agent-runner/compaction-session-agent.ts#L87-L110) also uses ordinary stream setup. Summary fixtures alone cannot verify it.

2026-12-25（PST）· 部分通过。主助手辅助调用遵守显式清单，空清单拒绝，未列出的 Agent 保留普通路由。配置了任意条目时缺 Agent 身份即拒绝。编码计划和特权路由仍不可用。获准摘要不消耗或恢复用户提示词预算，也不替换前台网关记录。受限辅助调用缺受众授权，仍拒绝。模拟月额度 429 在单次运行保护关闭时仍计一次日请求，关闭插件再重开账本后计数保留。

两位合成发送者共用会话、模型和最后一次日额度。A 结算后首次调用，若已取消，B 仍可用。仅去掉该测试的 `controller.abort()`，拒绝断言失败。另行记录预留归属确认旧普通流使用 B 的额度，随后 B 被拒。两种保护开关均复现。#587 保护已发起的调用。固定版宿主在提示词准入前准备传输，包装器和调用选项均无可信运行租约，不能按创建时机归属。尚未证明原生宿主能产生该时序或出现真实扣费。原生压缩也使用普通流，摘要测试不能证明压缩验收通过。

Next, trace cancellation and first dispatch under native overlap with a synthetic provider. Require an authenticated run reference or a host guarantee that settlement precludes dispatch. With separate authorization, verify two independent identities through capture, compaction, reset and maintenance, permitted media processing and tool delivery to the original audience, and redacted provider, account and individual key limits and reset windows. / 下一步用合成服务核对原生并发、取消及首次调用，需可信运行引用或宿主保证结算后不再调用。另获授权后核对双身份捕获、压缩、重置和维护，媒体处理与工具回传原受众，以及供应商、账号和每把密钥的脱敏限额及重置窗口。

SA-S07 / #221 · December 25, 2026 (PST) · Codex. Partial. [Router regressions](../../../tests/scoped-router.test.mjs) exercise the following boundaries with synthetic requests.

- The 2026.11.13 SDK exposes attachment metadata at model resolution and current images before execution. The scoped Magpie catalog declares text input. Direct, locked and senderless paths refuse unsupported images before admission. The provider wrapper lacks an authenticated per-request audience and budget grant for simple completions. Scoped calls still refuse these. Permitted main compaction calls remain independent of the user run guard.
- One SQLite connection admitted a Cron run. A second settled it after stream start. The old stream released no result and created no restart hold. The reserved attempt stayed charged, a fresh user ran and the next attempt hit the shared daily cap. Delayed key validation kept prompt usage on the original run. A local stop spent no daily request. A denied reservation preserved the final call even when the run had reached its prompt limit. Daily metering remained active with the run guard off.
- [Community configuration](../../../scripts/configure-community-session-memory.mjs) keeps session FTS, account and sender DM boundaries, no shared file access and separate main recall. Discord dreaming exclusions alone cannot protect unclassified history. [#586](https://github.com/rein-protocol-foundation/nori-agent/pull/586) owns the warm lookup, deletion and restart probe for #224. Its pending evidence cannot establish physical erasure.
- Open work includes authorized cross-user capture and compaction through reset and maintenance, native media processing and delivery with verified origin, and current provider, account and key limits. The earlier Knowledge flush candidate remains unverified. No production or billing inference follows from these tests.

SA-ROUTE-01/02 · SA-COST-01 / #67 · December 25, 2026 (PST) · Codex · Partial

- The [December 11 decision](../reference/unified-subscription-access.md#live-oci-route-layout-and-model-refresh) supersedes Qwen-first. The [Community candidate](../../../tests/community-gateway-config.test.mjs) sent one synthetic Bailian DeepSeek v4.1 Flash high request per turn, including difficult input, a normalized monthly 429, cancellation and a fresh turn. No classifier, advanced route or paid fallback. Positive escalation is outside this approval.
- [Scoped tests](../../../tests/scoped-router.test.mjs) reject out-of-scope primaries and fallbacks at all three levels. A simulated retry in one session overlapped a failed manual pin in another. Both next auto turns used their own primary. The [Slack SDK test](../../../tests/subscription-router.test.mjs) read a manual choice from a temporary store across router recreation until auto restored classification. Synthetic complex choices ended with their runs. No real slash command or channel tested.
- [Request admission](../../../tests/usage-limits.test.mjs) counts 6/user and 30/conversation per rolling minute, concurrent 2/4/8 per user/conversation/agent and 2,000 model requests per Community day including retries. Its epoch-day boundary is 16:00 PST (17:00 PDT). #376 limits prompt tokens per run. Neither establishes cost. Catalog estimates do not establish charges.
- #281 recorded one Bailian monthly exhaustion and a December 11 reset at 08:00 PST. Magpie retry cooldown is separate. [Supported controls](../requirements/m0-native-boundary-proposal.md#reuse-existing-spending-controls-fill-only-missing-admission-scope) do not establish active values. Still needed from redacted records: current provider RPM/concurrency, account allowance amount, unit, sharing and reset, and each independent key’s token and estimated-cost caps and windows. Do not pool keys. Also pending current channel evidence for switching, reset, exhaustion and concurrent isolation. Leave #412 to a natural alert.

SA-ROUTE-01/02 · SA-COST-01 / #67 · 2026-12-25（PST）· Codex · 部分通过

- 以 12 月 11 日决策为准。Community 候选配置下，普通提问、困难提问、月额度耗尽、取消及后续新请求每轮只尝试一次 Bailian DeepSeek v4.1 Flash high。429 返回标准额度错误，无分类、升级或付费回退。未获准验证真实高级路由。
- Agent、平台、频道三层均拒绝越界首选和回退。合成并发中，一方回退时另一方手选失败，后续自动请求各自恢复首选。Slack 公开 SDK 临时会话库在路由器重建后保留手选，恢复 auto 后重新分类。合成复杂任务的选择不跨轮。未测试真实渠道命令。
- 每滚动分钟每人 6 次、每会话 30 次，并发按人、会话、Community 分别为 2、4、8。每日 2,000 次模型请求含重试，16:00 PST（夏令时 17:00 PDT）换日。#376 按单次运行限制提示 token。请求数、token 和目录估价均不能证明实际费用。
- #281 仅证实一次 Bailian 月额度耗尽及 12 月 11 日 08:00 PST 重置。Magpie 冷却另计。仍缺当前供应商每分钟及并发上限、账号额度数值、单位、共享范围和重置时间，以及每把独立 key 的 token、估算费用上限与窗口，不能合并推算。保留开放，待脱敏记录核实上述配置及当前渠道切换、恢复、耗尽和并发隔离。#412 等待自然报警。

NORI-BRANDING / Refs #174 · 2026-12-26 PST · Codex · Partial. The [workflow tests](../../../tests/partnership-workflow.test.mjs) verify Nori in previews, status replies, refusals, card headings and failed edits. The #237 fixture still posts one card, suppresses the extra reply, cancels without sending and refreshes a receipt without another send. A draft quoting both product names retains its exact subject and body. Refusals retain structured error codes and omit private draft details. Native Slack access denials and direct task notices still need separate verification with fresh, authorized recipient evidence.

合作审批的预览、状态、拒绝、卡片和更新失败提示均标明 Nori。#237 合成流程只出一张卡，无额外回复，取消不发送，刷新不重发。含两种产品名的草稿主题和正文保持原样。拒绝回复保留结构化错误码，不展示草稿细节。原生 Slack 准入拒绝与任务直发仍缺获授权的新样本，需在收件端核对显示名、正文、来源及次数。#237 本人点击另验。

NORI-BRANDING / #174 · December 25, 2026 (PST) · Codex. 186 synthetic tests passed on Node 24.16.0 with offline npm OpenClaw 2026.11.13. The registered task and Director dispatch hooks each returned one Nori refusal to an in-memory dispatcher without a token. Tests cover revoked membership, admission limits, wake and resend notices, interrupted reports, bilingual compaction refusals, quotations, recovery details and delivery fields. The local Gateway did not load the synthetic Slack channel. No live sends. Keep open for [native copy and recipient evidence](../reference/nori-branding.md).

NORI-BRANDING / #174 · 2026-12-25（PST）· Codex。离线 SDK 下 186 项合成测试通过。两个已注册的拒绝入口均向内存接收器返回一条带 Nori 的回复。覆盖撤权、容量限制、后台更新、重发、任务中断报告、双语压缩拒绝、引用、错误详情和投递字段。本地网关未加载合成频道。未实际发送，仍缺原生直发文案修复及真实收件端证据。

SA-M1/M2 / #235 · December 30, 2026 (PST) · Codex. All 12 [synthetic stop cases](../../../tests/task-continuation.test.mjs) posted once too often before the fix and passed afterwards. The three configurations cover in-memory Flows, SQLite and SQLite with native RunControl. After access returned, a second authorized caller closed a due retry without a second post. Expired work with no delegation produced no post. Late ACP success and failure each retained one attempt and independent settlement, with no post or wake on restart. Ordinary recovery without a stop still delivered once. No live revocation or recipient test ran.

Independent review found two more paths in `4352a688`. A missing wait caused a timeout wake just after expiry and a Slack post after 15 minutes for both first and repeated human stops. Eight of nine new [native adapter cases](../../../tests/run-control-native.test.mjs) failed on that revision. All nine passed after the fix. Cancellation remained available for the exact run until the outcome became unknown. Restart and status sent nothing for the stop. An ordinary sibling still produced one timeout wake and one final report. A legacy pending post stayed on hold and a new human retry after rejection still worked.

SA-M1/M2 / #235 · 2026-12-30（PST）· Codex。内存、SQLite、SQLite 配原生 RunControl 三种配置下，12 项合成用例修复前各多发一次，修复后全部通过。恢复权限后，另一名获授权的模拟成员关闭到期重试，无第二次发送。未派发任务到期后停止无发送。ACP 迟到成功和失败各保留一次尝试和独立结算记录，重启无发送或唤醒。未请求停止时正常恢复仍投递一次。双账号撤权和收件实测待验。

独立复审发现 `4352a688` 在等待记录丢失时，首次和重复人工停止均会在刚超时时触发报告唤醒，超时满 15 分钟会发 Slack。新增 9 项原生适配器测试，原版失败 8 项，修正后全部通过。结果转为未知前仍可按精确运行标识取消。重启和查询未替人工停止的任务发报告，同会话普通超时任务仍有一次唤醒和一份最终报告。旧版待发记录保持暂停，明确拒绝后人工重新请求投递仍有效。

SA-M1/M2 / #235 · December 25, 2026 (PST) · Codex. Four [synthetic ACP checks](../../../tests/acp-recovery.test.mjs) use the SQLite backend and native RunControl with scripted host events. A disposable writer verified the staged settlement and review reservation on its own connection, then killed itself with SIGKILL. Before COMMIT the prior Flow survived intact. The separate successful spawn record alone allowed neither completion nor another attempt. An exact native wait later allowed review. After COMMIT one new revision held both records and allowed explicit review with an empty wait cache. Both cases preserved one attempt and its deadline. This tests process loss at the transaction boundary, not power loss or upstream event durability.

An older accepted attempt without a ledger row recovered its owner-bound run and child identity. Missing and foreign waits provided no settlement, report or retry, while fresh work completed. A late success after synthetic revocation updated only the execution ledger. The Flow stayed unchanged, no wake was observed and review was refused on restart. [Earlier live restart](../../archive/agent/acp-settlement-recovery-2026-11-18.md) and [stop checks](../reference/task-continuation-controls.md#november-16-live-slack-verification) do not cover a second real account. Keep #235 open for a separately authorized fresh run with second-account revocation before a late result. Verify denied access, no stale completion or replacement and no disclosure to the revoked account.

SA-M1/M2 / #235 · 2026-12-25（PST）· Codex。4 项合成测试使用 SQLite 后端、原生 RunControl 适配器和模拟宿主事件。隔离写进程确认同一事务已写入结算凭证和审核唤醒预约，再自行强停。提交前强停保留原版 Flow，执行账本的成功状态不足以完成审核或重复派发，取得同一运行的原生等待凭证后可审核。提交后强停保留同一新版本中的两项记录，等待缓存为空仍可显式审核。两种情况均保留一次尝试及原期限。未验证断电或上游事件持久性。

旧运行可从已接受记录恢复归属、运行和子会话标识。无结果或其他运行的结果均未形成结算、报告或重试，新任务正常完成。模拟撤权后迟到成功仅写执行账本，Flow 未变，未观察到唤醒，重启后拒绝审核。既有真实重启和停止验收未覆盖第二个真实账号。保留 #235，待另获授权，用全新任务验证第二个账号撤权后结果迟到时拒绝访问、无过期完成或替代执行、无越权披露。

SA-M1 / #236 · December 25, 2026 (PST) · Codex. [Combined tools](../../../tests/fixtures/combined-tools.mjs) passed 18/18 cases across TaskFlow, SQLite and SQLite with native RunControl. Direct operations created no flow. One Main session used one managed attempt to search indexed fixture sources with Git and the Querit request/result helpers, edit a cited brief through the OpenClaw file SDK, and implement a limit in a temporary repository. Readback preserved the footer. Node accepted 12 and rejected 13. A missing executable, no match and protected access produced no edits. A failing boundary check preserved the cited draft with a blocker. Review rejected false completion and revoked access prevented status retrieval. Model choices and native lifecycle events were scripted. No live search, ACP client, channel delivery or production acceptance.

SA-M1 / #236 · 2026-12-25（PST）· Codex。三种配置下 18 项隔离验收全部通过。简单操作不创建任务。主助手在同一会话、一次委派内用 Git 检索合成资料，经 Querit 请求与结果处理后用 OpenClaw 文件接口编辑简报，在临时仓库实现人数限制。回读确认引用和页脚保留，Node 验证 12 人通过、13 人拒绝。缺少程序、检索无结果、受保护路径拒绝均未改动文件。边界检查失败时保留带引用的草稿和阻塞原因，不能误报完成。撤权后不能查询结果。工具选择和原生运行事件由脚本提供，未接入线上搜索、ACP 客户端或真实频道。

SA2 / #200 · December 26, 2026 (PST) · Codex. The earlier two-room configuration round trip established restoration only. Synthetic projection rejected changes to any of the four target fields. With a shared session and identical message IDs, worker, final and sent observations followed their respective policy digests. A duplicate run ID across policies and a late callback after registration changed added no worker evidence. At score 0.76, only the selected tuple changed from silent to admitted and back. Four sibling tuples stayed silent at 0.80 with no release metadata. A mismatched store restored configured behavior. The direct budget marker rejected review-store and a router window without that marker made zero classifier calls. Live acceptance needs separate cost protection and authorized Slack readback.

SA2 / #200 · 2026-12-26（PST）· Codex。先前双频道配置切换仅证明配置恢复。合成测试中，目标四元组任一字段变化均不能复用原发布。同会话、同消息 ID 下，执行、最终回复和发送证据分别归入对应策略指纹。跨策略重复运行 ID 和更换注册后的旧回调均未新增执行证据。评分 0.76 时，仅目标范围从静默改为放行再恢复，其他四个范围始终按 0.80 静默且无发布标记。策略库不匹配时回退完整配置。直接费用标记与审核库互斥，路由窗口缺标记时分类调用为零。仍需独立的费用保护和授权 Slack 回读。

SA2 / #200 · December 25, 2026 (PST) · Codex. On main after #574, #248 already supplied opt-in release loading. In isolated state, the registered participation hook with a stub classifier at 0.76 suppressed a fresh request at 0.80, admitted another at 0.76, then suppressed a third at 0.80. Generation 2 restored generation 0's digest. Verification rejected an old decision even at the same digest, a stale registration, config fallback, wrong phase and an unchanged 0.99 outcome. Independent answer review and manual model attribution remain waived for this run. No reviewer receipt. Still open for authorized Slack identity, active versions, behavior and restoration with independent readback.

SA2 / #200 · 2026-12-25（PST）· Codex。#574 合并后的主线已包含 #248 的可选加载路径。隔离环境中，已注册的参与插件对三条新请求使用 0.76 的合成评分，阈值从 0.80 调至 0.76 再恢复到 0.80，结果依次为静默、放行、静默。第 2 代恢复第 0 代指纹。同指纹旧决策、旧注册、配置回退、错误阶段和两版均放行的 0.99 分均未获确认。本次仅沿用回答质量与人工模型归属独立复核豁免，未代签。仍待授权范围内核对 Slack 身份、生效版本、行为和回滚，并独立回读。

SA2 / #199 · December 25, 2026 (PST) · Codex. On `9f0e322`, the read-only production aggregate showed 22 decisions, 15 admitted, 12 with a model, seven stopped at the gate and zero with both a model and a send receipt. The earlier five manual thread reads and the later bot-excluded harness do not establish same-turn acceptance. Synthetic SDK dispatchers settled seven same-thread decisions in reverse submission order. Only the clean visible final qualified. Nested readback matched only the exact run receipt among siblings. A missing receipt, a worker silence request or an empty read never confirms worker silence. Pending native CI and an authorized controlled turn with independent Slack readback.

SA2 / #199 · 2026-12-25（PST）· Codex。线上版本 `9f0e322` 只读汇总共 22 条决策，15 条放行，12 条有模型，7 条在执行前静默，同时具备模型和发送回执的为零。先前五次人工回读和后来因机器人身份跳过的测试无法证明同回合关联。合成测试将同一线程的七条消息逆序提交投递，仅单条成功的可见最终回复获得确认。嵌套回读只匹配同次运行的回执。缺回执、模型要求静默或空回读均不能证明执行后静默。待原生 CI 和受控回合独立回读。

D02 / #539 · December 25, 2026 (PST) · Codex. [Reproduction and accounting](../../../evals/lark-action-help.md). Default four-tool visible JSON fell from 5,663 to 2,898 bytes, registered from 6,129 to 3,364. Identical 25 scripted calls and seven expected parameter rejections per run. No fetches for help or disclosure on denial. Total bytes including history and outputs were 298,638 existing vs 160,388 / 248,274 / 341,375 concise with zero / one / two queries per request. No observed model choices. Retain baseline.

D02 / #539 · 2026-12-25（PST）· Codex。四个工具默认可见 JSON 从 5,663 降至 2,898 字节，注册数据从 6,129 降至 3,364。每组 25 个脚本调用结果一致，7 个错误参数均按预期拒绝。帮助不联网，越权不返回详情。计入历史和输出后，原版共 298,638 字节，精简版每次查询零、一、两次分别为 160,388、248,274、341,375 字节。未观测模型选择，保留基线。

#357 · December 25, 2026 (PST) · Codex. **Offline pass, live watch pending.** On Node 24.16.0 run `GIT_ALLOW_PROTOCOL=file node --test tests/update-openclaw.test.mjs tests/watch-openclaw.test.mjs`. Seven passed. The tagged fixture reported two commits without changing shallow history, refs, objects or local edits. Mock issue pages proved one comment per Los Angeles week even after a lost POST response. No real weekly comment was sent. Record authorized run and comment links for consecutive weeks and verify same-week deduplication before closure.

#357 · 2026-12-25（PST）· Codex。**离线通过，真实周报待验收。** 按上方命令复测，7 项通过。合成仓库报告正确列出两个提交，浅克隆历史、引用、对象与本地修改不变。模拟分页评论和提交成功后响应丢失，洛杉矶时间每周只写一条。未实际发布。结单前需补授权后连续两周的运行与评论链接，并核实同周去重。

D04 / #541 · December 24, 2026 (PST) · Codex. On Node 24.16.0 run `node --test --test-name-pattern=gateway tests/task-links.test.mjs` with the new tests and fixture. For the baseline use the CLI from f6a97cd9 in a disposable copy. Two passed and three failed. The old CLI exited 0 for an invalid UTF-8 byte inside a JSON string and for ENOBUFS with status 0 and a complete JSON prefix. It emitted no timeout diagnostic. All five now pass. Failures exit 1 without binding. Eleven diagnostic cases checked priority, the 37 ms synthetic clock delta and unique IDs. Neither stream's sentinel appeared in CLI output, diagnostics or SQLite. A successful link survived disabling diagnostics.

D04 / #541 · 2026-12-24（PST）· Codex。保留新测试及夹具，用上述命令对比旧版和新版。旧版两项通过、三项失败，字符串内非法字节及溢出后残留完整 JSON 均误报成功，超时无诊断。新版五项全过，失败退出码为 1 且未绑定。11 种诊断场景核对优先级、合成时钟差值 37 毫秒及独立随机标识。两路哨兵均未进入 CLI 输出、诊断或数据库，关闭诊断后原有链接不变。

D03 / #540 · December 25, 2026 (PST) · Codex. Run `node --test --test-name-pattern='delegation turn bytes' tests/slack-task-loop.test.mjs tests/task-continuation.test.mjs` on Node 24.16.0. For the baseline keep the new tests and substitute the `plugins/rein-acp` sources from 6e405fc2 in a disposable copy. Both tests print sizes before failing the new assertions on that baseline. Both pass now. Each number counts UTF-8 JSON bytes for one synthetic turn, including input, prompt before admission, tool arguments, results and expanded worker text once. Provider framing, prior history and repeated network transmissions are excluded. Recovery uses a corrected task supplement with continuation and an environment failure report without it.

| Continuation | Delegate / 委派 | Status / 状态 | Recover / 恢复 | Stop / 停止 |
| --- | ---: | ---: | ---: | ---: |
| On / 开 | 11742 → 10412 | 9039 → 7085 | 16167 → 14846 | 10647 → 8693 |
| Off / 关 | 6521 → 5007 | 6894 → 5380 | 7316 → 5802 | 7027 → 5513 |

D03 / #540 · 2026-12-25（PST）· Codex。用上述命令和新版夹具复测。临时副本换回 6e405fc2 的插件后，两项均输出基线字节数并未通过新断言，新版两项通过。表中为合成回合 UTF-8 JSON 字节数，输入、准入前提示、工具参数、结果及展开后的执行任务各计一次，不含传输封装、历史或重复发送。开启时模拟任务失败后补做，关闭时模拟报告环境故障。另核对排队请求、进度通知、执行器不可用、撤权、回执未关联、取消竞态、部分结果和缺失交付凭证。

R03 / #532 · December 24, 2026 (PST) · Codex. With the pinned SDK described in the development record, run Bash `node --test --test-name-pattern='review views|pinned SDK confines' tests/task-continuation{,-sqlite,-native}.test.mjs`. Against the f6a97cd9 controller the two new selection fixtures failed and the post-read race fixture passed. All 12 cases now pass without skips. The default 61,440-byte multilingual CRLF fixture returns 63,752 UTF-8 JSON bytes for full, 624 for outline, 337 for a heading hit, 361 for the section, 359 for ordinary context and 337 for a range. Excerpts match source lines, omit the unrelated marker and retain the original digest. Covered restart, duplicate and fenced headings, pagination, final empty lines, stale digest after an out-of-slice edit, revision and settlement races, revocation, fixed path, links, invalid UTF-8 and oversize input.

R03 / #532 · 2026-12-24（PST）· Codex。按上方命令复测。旧控制器两项选段失败，读取后竞态通过。三种模式共 12 项通过，无跳过。默认模式下 61,440 字节多语言 CRLF 样本的完整 JSON 为 63,752 字节，大纲 624、标题命中 337、章节 361、普通命中上下文 359、行段 337。逐行核对原文，排除无关标记，保留原文件摘要。覆盖重启、重名与围栏、分页、末尾空行、选段外变化、版本和结算竞态、撤权、路径、链接、编码与大小限制。

R05 / #534 · December 24, 2026 (PST) · Codex. On Node 24.16.0 with the SDK below, run Bash `node --test --test-name-pattern='change history' tests/task-continuation{,-sqlite,-native}.test.mjs`. The five new fixtures all failed against the b0fa5351 controller in the default suite. All 15 now pass across the three modes with no skips. From revision 1, a request at synthetic time 1000 remains requested through restart. Replay adds no cancellation or write. Old success permits revision 2 at 1600 without another execution. Revision 3 has no reason. Tests also cover supersession, stop before and at settlement, failed writes, revocation, one winning concurrent update, legacy data, 18 requests with two trimmed, and Flow expiry with a surviving summary. No reason enters startup, inventory, background detail, assignment or retained summary.

R05 / #534 · 2026-12-24（PST）· Codex。按上方命令复测。新用例在 b0fa5351 控制器默认模式下五项全失败，修改后三种模式 15 项全过，无跳过。合成时刻 1000 从第 1 版申请变更，重启后仍待结算。重放不增加取消或写入。旧执行成功后第 2 版在 1600 生效，未另起执行。第 3 版未提供原因。覆盖替代、结算前及结算时停止、写入失败、撤权、并发仅一方成功、旧记录、18 条裁去最早两条，以及 Flow 到期后摘要仍可读。启动、列表、后台详情、派工和保留摘要均不包含原因。

R02 / #531 · December 24, 2026 (PST) · Codex. Run `node --test tests/self-status.test.mjs` on Node 24.16.0. To reproduce the old overview at `cb57245f`, use the “80 + 40” fixture with the original reader, calling only `self_overview`. Create skill-000 upward in each root in reverse order, first with one x and then 300 x characters per description. The old reader showed 61 without a warning, then 31 with a generic warning. Now it shows 60 and 30 with `skillsTruncated`. With `maxChars: 1024`, 40 pages returned all 120 ordered source/name pairs exactly once, largest JSON 869 characters. All 21 tests passed. Covered unavailable versus empty roots, aliases, hidden entries, escaping links, scope changes, revocation during reads, concurrent reads, expiry, restart, changed sources and rollback.

R02 / #531 · 2026-12-24（PST）· Codex。按上述命令复现。两个合成根目录各逆序创建 80 和 40 项，名称从 skill-000 开始，描述先写 1 个 x 再写 300 个。基线概览先返回 61 项且未告知截断，后返回 31 项且仅有通用提示。新概览分别显示 60 和 30 项，均标明技能列表不完整。每页上限 1,024 字符，40 页完整返回 120 个来源与名称组合，顺序正确且无重漏，最长 869 字符。21 项全过，覆盖空目录与不可用目录、别名、隐藏项、越界链接、会话变化、读取中撤权、并发、过期、重启、来源变化与回滚。

R06 / #535 · December 24, 2026 (PST) · Codex. On Node 24.16.0 run `node --test tests/task-links.test.mjs`. At 57644c12 both baseline tests passed and `node scripts/task-links.mjs trace --help` returned `task_links_invalid_command`. The expanded five tests pass. The signed fixture attaches rounds 3, 1, 2 after two returns. Round 3 resolves run-last (accepted), with run-middle and run-first (returned) in descending round order. Removing the secondary requester hides round 2 before any file read. An unlinked packet has valid evidence and no run. Appending whitespace invalidates the digest and suppresses the run. The registry bytes stay unchanged across queries.

R06 / #535 · 2026-12-24（PST）· Codex。用上述命令复现。基线两项通过，尚无反查命令。新增后五项全过。签名样例两次退回，按 3、1、2 轮乱序绑定，第 3 轮准确返回已接受的 run-last，历史依次为退回的 run-middle 和 run-first。移除第二个请求会话后不再读取第 2 轮。未关联执行的有效报告与摘要失效可区分，查询前后数据库内容一致。

A07 / #529 · December 24, 2026 (PST) · Codex. Run `node --test tests/tool-bridge.test.mjs` on Node 24.16.0. In “same payload”, legacy selection returned both sibling-sentinel and nested-sentinel inside items. The projected example returned only Kit and 包 as item names in wrapped JSON with empty details. A separate dotted root stayed literal. All 11 passed without skips, including malformed paths, type drift, the 16 KiB limit, credential reflection, final revocation and #527 diagnostics.

A07 / #529 · 2026-12-24（PST）· Codex。按上述命令复现。相同合成响应在旧配置下返回同级和嵌套标记，新示例的包装文本仅含两件商品的名称，详情为空。带点根键仍按字面匹配。11 项全过，无跳过，涵盖非法路径、类型变化、16 KiB 上限、凭据回显、返回前撤权和 #527 错误分类。

A04 / #526 · December 24, 2026 (PST) · Codex. With Node 24.16.0 run `node --test tests/lark-workspace.test.mjs`. The multilingual traversal test sends the same 100 synthetic tasks through unchanged list_tasks and the opt-in summary path. Full JSON-serialized tool results measured 412,724 UTF-8 bytes before and 8,086 / 8,096 / 4,206 / 705 / 8,096 / 8,096 / 3,593 bytes after. Three provider pages (50, 1, 49) required seven bounded GETs including partial rereads. All 100 IDs appeared once in order. No invented totals, provider tokens or member data. Tests include changed suffixes, duplicate and missing IDs, concurrent reuse, token loops, expiry, restart, changed audience/app/list/filters, hint suppression, oversized streams, revocation and rollback.

A04 / #526 · 2026-12-24（PST）· Codex。按上述命令复现。相同 100 条合成多语任务，含转义字符和表情，原列表完整返回 412,724 字节。摘要最大 8,096 字节，三个飞书页分七次读取，ID 顺序一致、无重无漏。不返回总数、原始分页标记或成员信息。覆盖页内变化、重复或缺失 ID、并发复用、循环、过期、重启、越权、提示去重、超限、撤权与回滚。

E02 / #537 · December 24, 2026 (PST) · Codex. Run `node --test tests/task-sync-observer.test.mjs` on Node 24.16.0. Without a subscription, two pending reconciliations followed by conflict twice retain history without a consumer cursor. With observation, the same sequence makes 12 read requests across four checks, records one conflict event and replays its ID until ack. No remote writes, retry or model calls. Concurrent checks, interrupted rename, revocation after flush, outage recovery, binding changes, cancellation, expiry and terminal settlement passed on synthetic fixtures.

E02 / #537 · 2026-12-24（PST）· Codex。使用上述合成测试，未订阅时两次等待、两次冲突只留下收据历史。订阅后四次检查共 12 次只读请求，生成一个冲突事件，确认前重读 ID 不变。远端写入、重试和模型调用均为零。并发、中断恢复、刷盘后撤权、故障恢复、绑定变化、取消、到期与终态停止均通过。

R04 / #533 · December 24, 2026 (PST) · Codex. With Node 24.16.0 and the pinned npm openclaw@2026.11.13 SQLite SDK via `REIN_TEST_SQLITE_SDK`, run `node --test --test-name-pattern='retained summary index' tests/task-continuation*.test.mjs`. For 51 synthetic records with 8,000-byte reports, the two serialized tool details pages (50 + 1, including cursors and the index notice) totaled 466,018 UTF-8 bytes by default and 31,199 with `view=index`. IDs, order and cursors matched in all three controller modes. The list made zero individual reads. One selected read returned the full record. The index excluded source, sender, criteria, reports and execution references. Revocation during listing, a foreign second record, changed sessions, cross-account and background access failed closed. Tombstones survived restart. No claim about reduced SQLite I/O or live behavior.

R04 / #533 · 2026-12-24（PST）· Codex。用上方命令复测。51 条合成记录各含 8,000 字节报告，两页工具结果（50 + 1，含游标和索引提示）的 UTF-8 总大小从默认的 466,018 字节降至 31,199 字节。三种控制器模式下 ID、顺序和游标一致。列表不逐项调用读取，选中后只读一条完整记录。索引排除来源、发送者、标准、报告和执行引用。读取中撤权、第二条记录越权、会话变更、跨账号和后台调用均被拒绝。删除标记重启后仍生效。未测生产行为，SQLite 读取量未变。

R01 / #530 · December 24, 2026 (PST) · Codex. Run `node --test --test-name-pattern='startup overview' tests/task-continuation*.test.mjs` with Node 24.16.0. The same synthetic tasks run first with the legacy array, then with the overview. SQLite results below include escaped controls, quotes, backslashes, CJK and emoji. / 同一组合成任务先关闭、再开启摘要。下表为 SQLite 实测 UTF-8 字节数，包含控制字符、引号、反斜杠、中文和表情。

| Active / 活跃 | JSON before → after / 索引 | prependContext before → after / 完整前置提示 | Omitted / 省略 |
| --- | --- | --- | --- |
| 0 | 2 → 199 | 4205 → 4402 | 0 |
| 1 | 586 → 408 | 4789 → 4611 | 0 |
| 16 | 9361 → 3425 | 13564 → 7628 | 0 |
| 64 | 37441 → 4029 | 41644 → 8232 | 45 |

The empty overview adds counts and lookup instructions. All 64 IDs and scoped details remained available. In a separate 64-stop case, 3,991 index bytes plus 1,963 control bytes and 4,203 fixed bytes gave 10,157 total. Every unresolved terminal cancellation stayed visible. Coalesced reviews, pending changes, missing receipts, revoked sources, stable ties, restart and unchanged stored state passed. / 空摘要增加计数和查询提示。64 项均可逐项查回。另测 64 个终态未结取消，索引 3,991、控制指令 1,963、固定提示 4,203，共 10,157 字节，全部取消标识可见。合并复核、待变更、缺回执、撤权、同值排序、重启和存储状态不变均通过。

A06 / #528 · December 24, 2026 (PST) · Codex. Use Node 24.16.0 and run `node --test --test-name-pattern='read-only approval status' tests/partnership-workflow.test.mjs` with the new tests. With the workflow from `060123e7`, both modes returned `awaiting_approval` exactly at expiry and failed. With the fix, tool JSON and command reports agree at −1, 0 and +1 ms across restart. Only −1 ms offers approval. Reads leave the ledger byte-identical and cards unchanged, with zero writes, Lobster resumes or provider calls. Wrong threads and superseded commands fail. Repeat approval of the revised draft after restart keeps one synthetic acceptance with delivery unverified.

A06 / #528 · 2026-12-24（PST）· Codex。用同一组合成用例对照，旧版在到期瞬间仍显示待审批，命令和按钮模式均失败。修复后，工具和命令在到期前 1 毫秒、到期瞬间和到期后 1 毫秒结果一致，仅到期前提供操作提示。重启后读取保留原始草稿、摘要和检查点，账本逐字节不变，未更新卡片、恢复流程或调用邮件服务。错误线程和旧版命令均被拒绝。新版审批后重启再批仍只有一次模拟受理，送达未验证。

A05 / #527 · December 24, 2026 (PST) · Codex. On Node 24.16.0, copy the current `tests/tool-bridge.test.mjs` into `tests/` beside a scratch extraction of `git archive b91d17a3 plugins/rein-tool-bridge`. Run `node --test tests/tool-bridge.test.mjs` there and in the updated checkout. Before, 6 passed and the authorized diagnostics test failed on missing query details. After, 7 passed with zero skips, including a second run substituting the released OpenClaw 2026.11.13 `readProviderJsonObjectResponse` for the fixture reader. The six categories covered query validation, timeout, HTTP errors, MIME, malformed JSON and byte overflow. Each acquired response was released once. Hidden and unknown operations were indistinguishable. Cancellation, revocation and unrecognized errors exposed no details. Exact error messages and the projected success envelope stayed compatible.

A05 / #527 · 2026-12-24（PST）· Codex。在临时目录解出上述旧版插件，放入本次测试文件，用相同命令对照。旧版 6 项通过，缺少查询错误详情的 1 项失败。新版使用模拟读取器和已发布 SDK 读取器各通过 7 项，无跳过。覆盖参数、超时、HTTP、媒体类型、JSON 和超限。每个已取得的响应释放一次，隐藏与未知操作返回相同错误。取消、撤权及原因不明时不返回详情。原错误标识和成功结果保持不变。

E01 / #536 · December 24, 2026 (PST) · Codex. Use Node 24.16.0 with `REIN_TEST_SQLITE_SDK` pointing to the released npm `openclaw@2026.11.13/dist/plugin-sdk/sqlite-runtime.js` and its adjacent file-access runtime (repository gitlink `4325eea797d92cc7782964e0c4a6f1c48a9b0ab0`). To reproduce in a disposable checkout of `254c3aee`, copy only the new “outstanding ACP review survives” test into `tests/task-continuation.test.mjs`. Run `node --test tests/task-continuation.test.mjs`. Before the fix, 128 passed and the new test received zero review events after the persistence crash. With the fix, all 137 passed. Two restarts before review produced two review events, one effective commit and one synthetic send. A lost commit acknowledgment before sending left one commit and zero sends, then one direct send across two starts. On fa3a9249 a concurrent status write stranded the second timer wake. The fix preserves the status write on either side of reservation and emits two wakes for two reservations. Queue refusal stopped at three reservations. The expanded suite passed 494 with 26 backend skips and zero failures. No live delivery or exactly-once network guarantee.

E01 / #536 · 2026-12-24（PST）· Codex。旧版在普通提醒已用、结算落盘后中断时漏掉评审。修复后，两次重启触发两次评审事件，只提交一次、模拟发送一次。评审提交后中断仅由回执流程接管。并发状态更新发生在预留提醒前后均保留更新，不重复扣减提醒次数。覆盖同会话双任务、重复事件、并发停止、撤权、变更范围、过期、旧记录与新任务共存、队列拒绝和关闭增强恢复。合成验证通过，未使用真实账号或重放历史工作。

A03 / #525 · December 24, 2026 (PST) · Codex. With Node 24.16.0, place the updated tests/lark-workspace.test.mjs alongside the plugin from `56b709d5` in a scratch directory preserving relative paths. Run `node --test --test-name-pattern='^verified Sheets matches' tests/lark-workspace.test.mjs`. Before the change the action failed with `Unauthorized action`. Afterward `node --test tests/lark-workspace.test.mjs` passed 106/106. Synthetic fetch recorded one range GET, a separate metadata GET for merges, one PUT and one verification GET. Stale values stopped after the first GET. Unsupported targets, formulas, merged anchors, malformed results, partial writes, timeout, revocation and concurrent edits never yielded verified success. Only status and differing coordinates were returned.

A03 / #525 · 2026-12-24（PST）· Codex。按上述命令用新版测试对照旧插件，原先拒绝未知操作，新增后合成测试 106 项全过。旧值不符只读一次，匹配后另查合并信息，写一次，再读回同一范围。跨表、公式、合并锚点、残缺响应、部分写入、超时、撤权和并发差异均未误报验证成功。只返回状态和差异坐标。

A02 / #524 · December 24, 2026 (PST) · Codex. With Node 24.16.0, pair the updated test file with the plugin from `4bca6b3a` in a scratch directory retaining relative paths. Run `node --test --test-name-pattern='^task creation' tests/lark-workspace.test.mjs`. The baseline failed 12 of 19 checks, accepting a missing body and unconfirmed responses and treating explicit rejection as unknown. After the change, `node --test tests/lark-workspace.test.mjs` passed 75/75. Invalid titles and list references report all affected paths together with zero requests. Direct calls and both simulated dispatchers preserve optional fields and issue one write. Only [the provider task GUID](https://github.com/larksuite/oapi-sdk-go/blob/v3_main/service/task/v2/model.go#L7664-L7666) confirms creation. No replay on rejection, missing confirmation, timeout or revocation.

A02 / #524 · 2026-12-24（PST）· Codex。同一组合成用例在旧版上 19 项中失败 12 项，缺少请求体或任务确认也会成功，明确拒绝被误报为结果未知。修复后插件 75 项全过。标题和多项清单、分组引用错误一次列全，未发请求。直接调用和两个模拟分发入口保留可选字段，有无清单都只写一次，仅以响应中的 `data.task.guid` 确认。拒绝、缺少确认、超时及撤权均未重试。

A01 / #523 · December 24, 2026 (PST) · Codex. With Node 24.16.0, run the new test file against the plugin from `29a69cfb` in a scratch directory preserving relative paths. Use `node --test --test-name-pattern='list_tasks withholds|revocation while authenticating' tests/lark-workspace.test.mjs`. The paused GET returned data after account disablement and the failed authentication echoed the synthetic marker after sender removal. With the fix, `node --test tests/lark-workspace.test.mjs` passed 50/50. Authentication revocation sent zero business requests. Revoked responses never reached serialization, error details or console logs. Direct calls and simulated tool_call and dispatch_action hooks covered all four families, unchanged access, cancellation, timeout, concurrent calls and uncertain writes. Plugin fixtures only. Host version verification is separate.

A01 / #523 · 2026-12-24（PST）· Codex。用相同合成用例对照，旧版在停用账号后仍返回任务数据，在撤销发送者权限后仍暴露认证错误中的标记。修复后 50 项全过。认证期间撤权未发业务请求，响应期间撤权未序列化数据，错误详情和日志未泄露标记。覆盖四类工具、直接调用和两个模拟分发入口、授权不变、取消、超时、并发及写入结果未知。主机安装版本另行核对。

#343 · December 24, 2026 (PST) · Codex. Run the updated tests against the plugin from `060123e7` with Node 24.16.0 and `node --test --test-name-pattern='dispatchers enforce|every action rejects|action-specific keys|validated request' tests/lark-workspace.test.mjs`. All four failed before the fix. Afterward, `node --test tests/lark-workspace.test.mjs` passed 56/56. Mock fetch saw zero requests for unexpected keys on every action, invalid containers, non-string query values and an unserializable body. Valid pagination, filters, nested records, ranges, event updates and task options survived. Changing input during authentication no longer changed the outgoing request. Both dispatcher names checked id/toolId/name and args/input, refused ambiguous Lark envelopes and left unrelated calls alone. The #523 revocation and cancellation cases still passed.

#343 · 2026-12-24（PST）· Codex。旧版四组定向测试全部失败，修复后插件合成测试 56 项全过。25 个操作分别注入未知查询键和请求体顶层字段，均未发起认证。错误容器、非字符串查询值及不可序列化的请求体也未发请求。分页、筛选、自定义记录列、单元格、日程和任务可选字段均保留。认证中修改输入不影响已校验请求。两个分发入口覆盖全部选择器与参数别名，拒绝有歧义的 Lark 调用，无关工具及 #523 撤权、取消行为保持正常。

D01 / #538 · December 24, 2026 (PST) · Codex. [Reproduction commands](../../../evals/tool-discovery.md) and [case results](../../../evals/tool-discovery.v1.baseline.jsonl). English to bilingual synthetic descriptions improved lexical recall from 10/23 to 22/23 and simulated first actions from 17/41 to 28/41. Calls rose from 10 to 22, out-of-scope calls from one to two and input bytes from 59,767 to 71,872. No erroneous writes or prohibited status effects. Neither arm refused correctly. Model and cache measurements unavailable.

D01 / #538 · 2026-12-24（PST）· Codex。六类合成请求，开发集 12 例，评测集 41 例。英文说明加中文后，词法检索前三命中从 10/23 增至 22/23，模拟首动作正确从 17/41 增至 28/41。调用从 10 增至 22 次，范围外调用从 1 增至 2 次。输入增加 12,105 字节。两组均无错误写入，状态查询未启动命令、沙箱或写入，但五例拒绝均未答对。无模型和缓存观测。

SA-M2 / #551 · December 24, 2026 (PST) · Codex. A fresh question matched the review input verbatim. Two workers completed with one receipt. Both used a claim from a separate older root in the five-message room history. Read-only projection with the installed SDK removed the unrelated claim while preserving all six other fragments. Synthetic tests cover quoted material, tools, replies, mismatched sessions and malformed context. Live acceptance remains pending.

SA-M2 / #549 · December 24, 2026 (PST) · Codex. A new Slack test produced one confirmed answer. The first assignment already included a claim from another conversation. No original question appeared in the tool results. Added tests for an embedded prompt with no shared trace, Slack mentions, multiline input, interleaved arrivals, altered content, a different sender or thread, internal provenance, receipt reuse and expiry. Local verification passed. Live acceptance pending.

SA-M2 / #546 · December 24, 2026 (PST) · Codex. In a fresh Slack thread two single-attempt workers shared one confirmed answer, with no progress messages. The answer imported an unrelated premise already present in the assignments. Synthetic checks cover pre-admission prompt assembly, missing native question metadata, mixed traces, senders, sessions and internal provenance. Pending a new deployed probe.

R28 / CMO · December 24, 2026 (PST) · Codex. A notes-only edit and review produced two distinct Slack receipts 30 seconds apart. Synthetic tests cover an in-flight send, lost receipt, concurrent polling, fresh work, changed and restored targets, schedule, copy and one owner report against the current reviewed edition.

SA-M2 / #545 · December 24, 2026 (PST) · Codex. A fresh challenge received an explanation without a rewrite. In the two-assistant test an initial child could not delegate further. A continue request without gaps turned that attempt into a public failure report. The subsequent independent reviews shared one Slack timestamp. Added regression cases for the invalid request, direct sibling assignments, reference admission and private execution summaries.

SA-M2 / #543 · December 24, 2026 (PST) · Codex. A fresh Slack question produced two settled research runs, one waiting acknowledgment and one answer with an unnecessary disclaimer. Both reviews lacked required fields. An isolated CMO save using synthetic copy and editorial approval, live image generation and a test uploader returned one Slack reply with a PNG, reason and future time. Full marketing-channel delivery remains untested.

SA-OBS-02 / #68 · December 24, 2026 PST · Codex. Ten synthetic cases in [CMO direct usage](../../../tests/cmo-direct-usage.test.mjs) passed. Two independent Qwen calls contributed 28 tokens including 12 cached. The repeated refresh skipped both. A 429 and timeout stayed distinguishable. Checked fragmented sandbox responses, gateway and both ACP identities, conflicts, Codex generation and rejected visual review, an older bridge, Gemini, a 25-hour day and authorization boundaries. Reproduced both #552 findings before the fix. One dispatch and completion two seconds apart across midnight now contribute 14 tokens once across two days. Either import order preserves the original ledger day. A full live day remains pending.

SA-OBS-02 / #68 · 2026-12-24 PST · Codex。十项合成测试通过。修复前复现 #552 两处问题。跨午夜相隔两秒的发起和完成记录在两天中合计只计 14 tokens。两种入账顺序均保留原账本日期。两次独立 Qwen 请求共 28 tokens，其中缓存 12，重复刷新跳过两条。验证了限流与超时、沙箱流、网关及两套 ACP 去重、冲突保护、制图及拒审、旧版图片桥、Gemini、25 小时自然日及授权边界。仍待完整自然日真实核对。

R28 / Discovery · December 24, 2026 (PST) · Codex. The synthetic cron test uses the injected search example and draft template with the real tool validators. It covers disabled and unrelated jobs, missing provenance, empty keywords after filter removal, missing audience and cta, stale targets, review and empty results. 194 CMO tests passed, one Linux UID test skipped. Live first-attempt behavior remains unverified.

SA-M2 / CMO · December 24, 2026 (PST) · Codex. Reproduced duplicate worker reports in a fresh Slack test thread. Verified one concise message by Slack readback using the local managed return path and simulated model inputs. Synthetic tests cover native sibling aggregation, parent paraphrases, question-only follow-ups, saved copy, queued cards, versioned images and failure reasons. Production model and media delivery remain to be checked after deployment.

PR #542 · December 24, 2026 (PST) · Codex. Reproduced both title bypasses on reviewed editions. New restrictions on the default email subject and community title now block all synthetic sends. 200 CMO checks passed and one Linux UID test skipped. Native CI pending.

CMO marketing standards · December 24, 2026 (PST) · Codex. Synthetic Slack and SQLite checks cover authenticated delegation, owner and membership revocation, duplicate requests, stale revisions, false success, draft history, withheld cards and weekly delivery. Native CI and live acceptance pending.

R28 · December 23, 2026 (PST) · Codex. Scaffold and 182 CMO tests passed, including owner-only release registration, stale evidence, provider failures, isolation, daily idempotency and monthly limits. One Linux UID test skipped on macOS. Host unit verification passed. Pending CI, first source digest and scheduled Slack delivery.

R28 / Search · December 23, 2026 (PST) · Codex. Validated skill metadata and the Querit example against the adapter. CMO seed and upgrade tests retain the search guide. Community native read passed. After the CMO synthetic reader rejected the guide, the corrected local fixture read all three expected files and reached queue inspection. Native CMO rerun and live access are pending.

CMO native delivery · PR #519 · December 23, 2026 (PST) · Codex. At 588d3b7 the source-build test suite passed 2,648 tests and skipped 33. The subsequent CMO fixture still required the retired reassurance, causing the plugin job and its integration gate to fail. The corrected test verifies the full draft before the summary at both the delegated tool and final delivery boundaries. It also requires exactly one sandbox failure reply with process, blocker and next action, without a stale draft or internal marker. The isolated OpenClaw 2026.11.13 npm gateway passed using a synthetic Slack transport. The 161 focused tests passed. Standalone tests passed 1,706 with two skips. Source-build CI and live receipt checks remain pending.

Delegated results · PR #519 · December 23, 2026 (PST) · Codex. Reproduced the obsolete failed-turn silence assertion. Verified one original-thread notice after an interrupted push or pull request, no duplicates during managed delivery, and retention of unrelated failed drafts through saves, corrections, replay and recovery. The full standalone suite passed 1,703 tests with zero failures. The built OpenClaw CLI and Linux service UID fixtures were skipped locally. On d4a56c1c the full CI suite passed 2,644 tests, failed one outdated Slack guidance assertion and skipped 33. After the fix all 158 targeted tests passed locally, including 13 guidance checks. Pending native CI and authorized channel acceptance. After merging the latest search guidance from main, 153 targeted tests, scaffold and whitespace checks passed. After integrating the video brief changes from main, 161 checks passed, including scheduled research, editorial isolation, draft retention and delivery.

Delegated results follow-up · December 23, 2026 (PST) · Codex. 798 targeted checks passed, zero failed, 27 platform or backend skips. Two Feishu source-policy tests excluded locally pending pinned-source CI. The released OpenClaw 2026.11.13 state store restored a 72 KB draft and admitted one competing claim. Fixtures rejected changed sessions, cancellation, stale addresses and two original posts without a partner reply or advice. Actual provider receipts remain untested.

Delegated results · December 23, 2026 (PST) · Codex. Local targeted tests with the released OpenClaw 2026.11.13 SDK and synthetic data passed 793 checks with zero failures and 27 platform or backend skips. Cases include missing URL, unsaved and rejected copy, long reasons, worker or Main failure, deadlines, exhausted retries, revised scope, account mismatch and multi-page acknowledgement recovery. Two additional Feishu source-policy fixtures need the absent vendor checkout. Native transport rendering and live channel delivery remain unverified. [Scope and limitations](../reference/delegated-results.md).

CMO partner replies · December 23, 2026 (PST) · Codex. Synthetic tests cover pasted parent previews without approval, attaching a URL and re-review, one same-edition correction after a supplement, rejected work, sensitive holds, and a paired handoff including a separate card. 184 passed, one Linux UID test skipped. Model selection of the two-draft workflow and real thread delivery remain unverified.

R28 · December 23, 2026 (PST) · Codex. Five collector and 18 monitor tests passed with synthetic fixtures, including account mismatch, HTTP errors, daily races and early commissioning. Scaffold passed. CMO tests passed 180 with one Linux UID skip. Pending CI and a confirmed live sample in stored metrics.

NORI-AI-NEWS · December 22, 2026 (PST) · Codex. Fixed the date and receipt handling exercised by the morning run. All 80 Python and 25 targeted Node tests passed, including real bilingual rendering, synthetic three-channel receipts, repeated delivery, uncertain intents, stale drafts and a plugin-to-worker status call. Live delivery remains untested.

R28 / Lark quotes · December 23, 2026 (PST) · Codex. A quoted short answer started a new topic without a provider thread ID. The original message ID survived in the native session key. A read-only lookup confirmed a same-room, same-sender root. All 44 focused tests and scaffold checks passed, including interleaved topics, unavailable and deleted messages, tool restrictions and account isolation. Pending CI and live retest.

R28 / Conversation context · December 22, 2026 (PST) · Codex. Read-only diagnostics showed ordered replies with a title-only parent and a queued follow-up missing its native Slack channel ID. Fixtures cover prompt-before-run order, unregistered cards, X isolation, untrusted sources, concurrent rooms, thread conflicts and isolated reminders. Native CI passed 2,564 tests with 33 skips after the initial registration fixture fix. The separate CLI loader then rejected a stale scheduling hook list. All 17 shared expectations match the captured loader output. Scaffold and 43 focused tests passed locally. Pending CI rerun and deployment checks. No live sends or schedule mutations. After merging #486, verified that the same queued review turn rejects unrelated planning and preserves reminder ownership. Local rerun passed 254 tests with one Linux-only skip.

R28 · December 22, 2026 (PST) · Codex. Verified private marketing member and delegated-worker file scope, credential rejection, revocation, restricted subagents and scheduling. An isolated OCI probe used the pinned scheduler SDK without writing a job. A transient service ran offline Python and the installed Codex ACP client with simulated model responses. No external message or paid inference. Pending native CI and live thread acceptance.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Verified identical English posts, Lark en_us rich text, separate Chinese copy, revision holds and isolation from subscriber email. Scaffold and 186 tests passed, one Linux-only skip. Community-only review for this edition pending. Discord needs channel send permission.

R28 · December 21, 2026 (PST) · Codex. Check daily X growth receipts from 11:22 Los Angeles time in the independent Slack monitor. 18 monitor tests and four offline collector tests passed, including interrupted delivery, missed runs and recovery. No live X read or test message. Pending CI, installation of the host monitor and first real sample on December 22.

Development credential access · December 21, 2026 (PST) · Codex. Verified arbitrary local commands, file reads and dispatch with synthetic private-channel membership. Rejected missing or revoked identity, non-user runs, attachments and protected deletions. Checked synthetic secret redaction, refusal, delivery detection and independent alert cooldowns. Live output may reach the model. Direct network clients, encoded secrets and binary attachments remain outside full coverage.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Synthetic checks cover all three transports, private WeChat reminder, channel changes, revisions, incomplete drafts and retry after an uncertain post. Scaffold and 176 tests passed, one Linux-only skip. Live channel delivery pending.

Development host access · December 21, 2026 (PST) · Codex. Reproduced both refusals with the deployed guard. In-memory candidate replay with production configuration passed both commands for Development and refused them in an ordinary channel. Direct credential reads, token output and recursive archives remained blocked. The host CLI returned 20 merged PRs and read PR checks. Slack acceptance pending. Reproduced and fixed both review findings on clustered search flags and wildcard reuse across commands. Both original queries still passed replay.

R28 · December 21, 2026 (PST) · Codex. Synthetic cases verified primary-only output and draft eligibility, bounded Querit transport, opt-in, expiry, unrelated jobs, primary failure, slow comparisons, private storage, blind scoring and idempotent pilot import. Native loading and live paired-search evidence pending.

R28 / Slack weekly email status · December 21, 2026 (PST) · Codex. Routed delivery questions before social supervision and restricted aggregate receipts to the verified private marketing owner. Scaffold passed. After integrating video planning and community publishing, both Slack hooks now share the #476 classifier and ledger. Corrected merge syntax, missing-store expectations and a replay assertion that mistook uncertainty for confirmation. 289 local tests passed with one Linux-only skip. Verified community posts cannot use email receipts and subscriber emails reviewed in Slack retain email lookup. Reproduced both review findings and verified routing for newsletter promotions on X and unsupported dates, including in approval threads. All 38 synthetic channel and thread replays passed. Local Slack participation tests require the OpenClaw SDK, unavailable in this checkout. Pending native CI and production verification with captured replies. No live test posts or mail.

R28 · December 21, 2026 (PST) · Codex. Owner authorized the isolated growth timer only. One self-account GET per Los Angeles date, fail closed on interruption or incomplete response. Model jobs read stored counts. Scaffold and 149 tests passed, one Linux-only skip. Installed CLI with synthetic data and network disabled passed after correcting the test working directory. Pending native CI, operator installation and the first scheduled observation. No live X test.

R28 · December 21, 2026 (PST) · Codex. Reviewed synthetic examples for short follow-ups, missing evidence, conditional offers, repeated reminders and genuine questions. Verified skill delivery into a fresh CMO workspace, a Chinese edit and an unchanged English post through two mocked reviewer passes. Scaffold and 159 tests passed, one Linux UID test skipped on macOS. Native CI and real-model tone acceptance pending.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Scoped Slack queue replacement, verified scheduled report provenance and separated subscriber copy from review evidence. Checked Slack entity handling and unchanged approval gates. Scaffold passed. Reproduced the legacy summary overflow and verified five full summaries through Slack review and simulated delivery. CMO tests passed 132 with one Linux-only skip after moving Node to a path without spaces. Full local run improved from 107 to 97 failures (1,879 passed, 32 skipped), including missing native OpenClaw and sqlite-vec dependencies. Private writing guide backed up and updated. Both requested Slack corrections verified, no subscriber send. Native CI caught a missed colloquial Chinese queue question. Reproduced locally and added a paired origin question to guard against unrelated queue replies. All 132 local CMO checks passed again with one skip. Native checks passed on a6db69a. Integrated the Foundation layout and admin preview from main. Verified subscriber copy and review-only links with 134 local CMO passes and one Linux-only skip. All seven checks passed on 9a81a68. After integrating the writing changes on main, the CMO and workspace index tests passed 139 with one Linux-only skip. Pending refreshed CI, deployment and scheduled report verification.

CMO Weekly Updates · December 20, 2026 (PST) · Codex. Mandatory per-edition Slack approval by the designated Slack admin account replaces the CLI digest. Community consent, historical exclusions, per-recipient recheck and one-click unsubscribe are covered in the [runbook](../reference/cmo-weekly-updates.md). Cloudflare forwarding created and read back. Resend domain verified and send-only credential provisioned. 157 Nori cases passed, one Linux-only skip. Website 513 passed, one pre-existing admin layout assertion failed on both branches. 40 Go render cases passed. Website deployed and opt-out verified with a synthetic address. Resend hosted welcome template opt-out published and verified. Native CI passed before main advanced. Pending refreshed CI, OCI activation, live approval and delivery checks. No email sent.

R28 / CMO · 2026-12-21 PST · Codex. Verified fresh topics in one thread, queue numbering and separation of human review from delivery reconciliation. Tested current versus past editions, stale evidence, interrupted sends, plain questions, mixed feedback and unchanged approval requirements. Live Slack acceptance pending.

Cron reliability · December 21, 2026 (PST) · Codex. 140 Node tests and 12 Python tests passed. Linux UID fixture skipped on macOS. Read-only replay of the morning failures kept two incidents open and queued zero duplicate notices. Synthetic checks reject altered approval text and double encoding, keep the queue private and preserve independent alerts after a history lookup failure. No live email or poster sent.

CMO Weekly Updates · December 21, 2026 (PST) · Codex. Pin the Rein gallery layout from website PR #65 and include the resulting HTML in the Slack approval digest. Live inspection found an unedited card with Slack-escaped sender brackets and no delivery. Verify exact encoded text as in the concurrent receipt fixes. After integrating #466, scaffold, 171 Node tests and 12 Python tests passed with one Linux-only skip. The narrative sample matched the admin preview byte for byte. Pending CI, deployment and a fresh owner decision. No community mail sent.

CMO weekly revisions · December 21, 2026 (PST) · Codex. Synthetic tests cover competing threads, pagination, edited or missing messages, incomplete copy, a revision during approval and delivery of only the reviewed letter. Read-only replay of two live cards produced the expected letter and matched the local HTML digest. No live send. Verify the replacement card after deployment. Scaffold and 177 tests passed, Linux UID case skipped on macOS.

CMO issue date · December 21, 2026 (PST) · Codex. Use the LA batch date and keep last week as the evidence window. Cover confirmed plans and the reviewed program link. After integrating the main branch, 182 tests passed, including delayed approval, and the Linux UID test was skipped on macOS. Verified both unsubscribe paths and removed two synthetic fixtures. Pending deployment and new card verification before admin approval.

CMO same-thread approval · December 21, 2026 (PST) · Codex. Revisions accept a standalone administrator decision in the original Slack thread. Verify the exact draft, audience and decision again before claiming. Scaffold and 187 tests passed, including immediate approval, deletion and audience changes. Linux UID test skipped on macOS. After CI and deployment confirm the inline notice and restore the timer. No administrator decision was made on their behalf.

CMO weekly CI · December 21, 2026 (PST) · Codex. The synthetic partnership cancellation fixture on f4ea217 lacked a second pending draft status. Added stage diagnostics without draft or approval data and retained the assertion. Scaffold and 85 related local tests passed after merging main. Native verification remains with CI.

CMO weekly delivery · December 21, 2026 (PST) · Codex. A reserved address caused a provider rejection before the original completion notice. Reconciled receipts and verified the existing approval, audience and content before continuing only untouched eligible addresses. Reported the outcome in the original thread. Filter reserved domains and queue Slack completion or interruption counts without retrying email. Scaffold and 192 tests passed. Linux UID test skipped on macOS. CI and deployment pending.

R28 · December 20, 2026 (PST). Codex verified isolated Firecrawl results, target freshness and deduplication, rejected revisions, no-result completion, one Slack owner mention, manual receipts and unchanged originals with synthetic inputs. No live X requests or Slack test deliveries. Production acceptance pending.

R28 · December 20, 2026 (PST) · Codex. Slack updates use conversational prose. Review cards separate the copy, a future Los Angeles posting suggestion, a member-facing reason and the manual posting request. No recommendation comes from delivery time or internal notes. After resolving the isolated plugin dependency, native CI failed on an obsolete pause phrase in the simulated model. Reproduced locally and verified the actual confirmation, with native checks for the original thread, persistent pause and blocked follow-up. Merged indexed reply discovery, preserving the owner mention, original link and single delivery without inventing a posting time. Trimmed oversized workspace instructions. Scaffold and 154 local tests passed. One Linux UID test skipped on macOS. Pending native CI and deployment, then refresh private CMO instructions and existing job prompts without changing job enablement or publication permissions.

SA-M2 · December 19, 2026 (PST) · Codex. Scoped follow-ups use an active goal index and per-flow status. Synthetic 100-turn restart and authority checks passed across three backends. 308 passed, 26 skipped in the local selection after excluding unavailable native SDK cases and resolving twitter-text. Pending CI, deployment and live Slack context measurement.

## R28 · December 19, 2026 (PST) · Direct manual cards

Codex verified a synthetic originals run with reply discovery off, one reviewed rewrite, no publication approval, owner-only thread receipts, stale editions, old reviews, rebinds, disabled routes, lost acknowledgements and duplicate delivery. Scaffold passed. Locally 131 tests passed with one Linux-only skip. Native CI, deployment and schedule readback pending. No X access or real test post.

## R28 · December 18, 2026 (PST) · Reply discovery pause

Codex verified the seeded disabled reference, disabled reinstall behavior, forced cron rejection and revocation using synthetic fixtures. OCI showed discovery and publishing disabled, zero named jobs and no running discovery. No live research or X calls. Pending hosted checks and deployment of the host guard.

Tool Bridge · December 19, 2026 (PST) · Codex. Optional scoped HTTPS reads, disabled by default. Eight checks, scaffold and local MCP fixture passed. Native CI, rollout and live service configuration pending.

## R28 · December 18, 2026 (PST) · Slack action summaries

Codex tested the exact saved edition and approval instruction, paused and rejected drafts, stale approvals, owner reports, uncertain sends, paging, opt-in notes and credits, scheduled instructions, Slack handoff and card rendering. Initial checks expected full queue dumps and one stale review warning was missing. The updated renderer and tests passed 115 cases, with one Linux-only skip. Scaffold, syntax and diff checks passed. The first hosted plugin check found an older queue assertion and a missing stop-after-lookup instruction. Codex restored the explicit stop rule and checked account binding in its dedicated view. All ten development-turn and workspace-index cases passed locally. Hosted rerun and deployment checks pending. No channel test send.

## R28 · December 17, 2026 (PST) · Scheduled review

Codex confirmed all seven checks passed and the manual workflow deployed. The first scheduled drafting run timed out without Slack delivery. The captured package lacked the repository-relative reviewer file. Synthetic package-only review and single-draft revisions now pass. Scaffold passed, 109 tests passed and one Linux UID test was skipped. Native CI and reviewed delivery remain pending.
R28 · December 17, 2026 (PST) · CI follow-up. The native Slack expectation omitted the source link and failed the plugin job and aggregate integration gate. Codex verified exact single and shared-source batch rendering locally, plus eight member-result tests and the scaffold. Native rerun pending.

## R28 · December 17, 2026 (PST) · Approved Slack cards

Codex verified the private marketing channel, bot permissions and configured owner membership without sending a test message. Synthetic tests covered versioned approval, concurrent delivery, reviewed file upload, stale or unrelated replies, duplicate URLs, restart after a lost response and separate owner-reported counts. Pending hosted checks and an actual approved card and owner reply.

## R28 · December 17, 2026 (PST) · Manual X handoff

Codex ran the scaffold and CMO/dashboard tests. 107 passed, one Linux UID test skipped on macOS. Synthetic cases cover primary links, evidence-required manual replies, disabled CLI entry points, web-fetch restrictions and scoped Slack routing. Native CI remains pending. At 19:18 PST the marketing channel received a plan after successful web research. The prior run was interrupted before delivery by a gateway deployment. No X action was performed. One earlier unconfirmed receipt remains untouched.

## R28 · December 17, 2026 (PST) · Event and prospect briefs

Codex verified the seeded workspace covers the LA series, unresolved talk scope, budget and turnout checks, private research and unsent emails. The initial live run saved five event drafts and three originals. The research summary was truncated and Slack received a failure. The revised instructions require an offline queue read and a compact report. Successful live research delivery and independent copy review remain unverified.

## R28 · December 17, 2026 (PST) · Profile publication

Codex tested with synthetic editions and a simulated desktop. A changed plan, stale approval, pause, uncertain send or wrong pin ID blocked progress. The success case sent exactly once and opened only the editor and the verified post. Live Chrome save and pin confirmation remain unverified pending deployment.

## R28 · December 16, 2026 (PST) · Account recovery

Codex found four failed identity commands within three minutes on December 14, starting at 23:17 PST. The first already failed. A later check at 23:45 PST explicitly reported a lock. The publisher journal had no service entries and the queue contained no imports, measurements or publication intents. Offline job counts cannot establish request volume. No complete HTTP trace was available, so the trigger remains unknown.

After owner verification, one host identity check matched the bound numeric ID. Synthetic tests cover one scan, suppression of a second scan and both worker modes remaining paused after an account warning. A standalone reviewer passed revised original copy. No live search, approval or send was used to test recovery.

## R28 · December 15, 2026 (PST) · Mixed campaign drafts

Codex reproduced draft_batch_incomplete with one prior announcement and four new posts. Synthetic tests now verify the revised plan appears once, repeated versions consume one slot, unrelated drafts stay out, and an edits-only batch respects the limit. Live delivery remains unverified.

## SA-OBS-02 · December 15, 2026 (PST) · Development inspection

Codex verified the installed guard with channel, thread, look-alike, unrelated, cron and absent session keys. A read-only probe of the proposed reader found instructions and history for all 11 main operator jobs, including ten receipt runs. The installed SDK masked a synthetic token. No live Slack message was sent.

## R28 · December 14, 2026 (PST) · Event planning

Codex found ten sections in the CMO summary but only one saved announcement and no plan in Slack. Main requested one draft. The synthetic member reply test verifies that the first draft's notes carry the plan alongside five distinct posts. Live acceptance remains open.

## R28 · December 14, 2026 (PST) · Publication

Codex verified rewrite version ownership, approval revocation, parent evidence changes, synthetic twitter-cli replies and image delivery, crash and timeout protection, account pauses, daily limits and concurrent claims. The OCI CLI advertises post and reply with --image. The authenticated identity check failed. Synthetic English and Chinese Qwen rewrites passed the independent second check. No live post, receipt or deployment claimed.

## R28 · December 14, 2026 (PST) · Local artwork

Codex verified the explicit supervisor regression before and after clearing the queue reply on pause. The host API-key CLI lacked image generation. The operator's local Codex produced a synthetic PNG and a separate invocation inspected it. The host received 2,839,092 bytes over a private SSH Unix socket. A short connection test confirmed 0600 mode and cleanup. Tests cover reject, ambiguous review, abort, absent endpoint, provider exclusivity, mascot reference and model preservation. No live image claim until the original Slack thread for the authorized retest contains the files.

## R28 · December 14, 2026 (PST) · CMO assignment failures

Codex verified #436 on the host and the optional configuration reload. A single private Slack request reached CMO. The marketing provider returned HTTP 429 before any tool call. No drafts or images were produced. Main returned older queue entries. A synthetic test reproduced this failure and now verifies that the assignment reply survives same-turn queue and history calls while a fresh request can inspect the queue. Visual delivery remains unverified. No change to billing, route or X publication.

## NORI-AI-NEWS · Daily lead feature · December 14, 2026 (PST)

Codex rendered and inspected the [Chinese](ai-news-posters/feature/zh.png) and [English](ai-news-posters/feature/en.png) 1800 × 3600 versions of one [TechCrunch story](https://techcrunch.com/2026/12/13/claude-users-biggest-request-is-ai-safety/) with [the original analysis](https://institute.anthropic.com/your-thoughts-on-ai/analysis/). The [feature copy](ai-news-posters/feature/poster.json) uses both sources. The upper bars correspond to 32% and 27% in each text summary. All 62 news tests passed in isolated Linux staging with the renderer enabled. They cover both data and prose layouts, selection, validation, Slack original file transport, retry binding and simulated channel reads. The first native dry run inherited a 500 MB address-space limit intended for Python, preventing Node startup. Separate Slack dry runs for each image passed with the normal launcher settings. No live post. Production acceptance requires the next scheduled publish and channel readback.

## NORI-AI-NEWS · Offline posters · December 14, 2026 (PST)

Codex discontinued browser rendering for the daily job after the reported Mac freeze. Its cause remains unconfirmed. A single Chinese card completed in an isolated Linux directory with Pillow 10.2 and locally staged Noto CJK fonts before the bilingual runs. All 59 news tests passed with `NORI_TEST_POSTER=1`. The renderer decoded both languages with and without charts at 2160 × 2880. Visual checks covered headlines, figures, attributions and the Nori comments. The four stored PNG hashes matched the Linux outputs. Synthetic native receipts covered missing attachments, distinct Slack file IDs, Discord messages, timeout cleanup and retries without duplicate text. The activation-date test confirms old editions skip both sending and image verification. The operator authorized Slack #ai-news from the next new daily edition only. Live media delivery and the first scheduled readback remain unverified.

- December 12 · [Chinese](ai-news-posters/2026-12-12/zh.png) · [English](ai-news-posters/2026-12-12/en.png) · [TechCrunch](https://techcrunch.com/2026/12/12/ex-openai-and-anthropic-safety-insiders-turn-to-lawmakers-to-rein-in-former-employers/)
- December 13 · [Chinese](ai-news-posters/2026-12-13/zh.png) · [English](ai-news-posters/2026-12-13/en.png) · [TechCrunch](https://techcrunch.com/2026/12/13/claude-users-biggest-request-is-ai-safety/)

## NORI-AI-NEWS · Daily posters · December 13, 2026 (PST)

Codex rendered the Chinese and English samples from the December 13 daily preview. The collector found six candidates across eight available feeds. The selected TechCrunch report covers Anthropic’s survey of 490,074 Claude and Claude Code users. Both PNGs decoded at 2160 × 2880 and passed visual inspection. All 54 AI news tests passed with the Chromium render test enabled, and all 10 CI scope tests passed. [Source](https://techcrunch.com/2026/12/13/claude-users-biggest-request-is-ai-safety/) · [Chinese PNG](ai-news-posters/2026-12-13/zh.png) · [English PNG](ai-news-posters/2026-12-13/en.png)

## R28 · December 13, 2026 (PST) · Reviewed CMO media

Codex verified 12 Firecrawl results and three fetches in the delegated transcript from 18:28 PST. Main supplied the topic. Isolated native Gemini generation and visual review returned a JPEG. Synthetic coverage includes failed review, stale editions, digest mismatch, approval invalidation and delayed Slack payloads. Hosted integration and a private Slack image receipt are pending.

## R28 · December 13, 2026 (PST) · CMO draft batches and sandbox search

Synthetic CMO tests exercise three ordered posts, per-item attribution, duplicate retries, incomplete batches, link handling, weighted copy limits, profile-only status and versioned supporting material. Batches resume after zero, one or two initial saves. A single supplemental save cannot satisfy a three-item request. Synthetic checks cover a 25,000-character Article, ordered thread posts, per-post weights, edits, Main replies and rejection by the single-post publisher. The pinned host runtime selected bundled Firecrawl with a synthetic configuration and stopped before the network request. Its SDK resolved the configured search SecretRef to a nonempty value. These checks establish neither provider account validity nor successful live search. The native gateway fixture now requires the scoped tool and a two-item reply with a bio, alternatives and an image brief.

## SA2 · December 13, 2026 (PST) · Development artifact handoff

Codex verified a two-file synthetic handoff across TaskFlow, SQLite and native RunControl. Missing receipts, stale scope, a lost upload acknowledgement, restart, wrong bot or thread, and a mismatched PR head cannot establish completion. A delivered file survives reconciliation. Live two-file delivery and permission checks in an authorized Slack thread remain pending.

## R28 · December 13, 2026 (PST) · CMO research and skill access

The pinned OpenClaw gateway exposed `read`, `web_search`, `web_fetch` and the editorial tool to the delegated synthetic Slack worker. The model found the advertised path in its prompt and read the skill and a nested reference from the synchronized session directory through a synthetic filesystem bridge. Main returned the saved draft in the original thread. A synthetic Querit configuration verified tool availability without external searches. Tests also covered repeat seeding, local edits, rejected links, blocked direct and wrapped tools, and the narrower offline job policy. Production SSH login succeeded but no CMO session tree existed. Live configuration and a fresh SSH read remain unverified.

## December 13, 2026 (PST) · CMO X-only drafting and queue links

Synthetic store tests show that every draft reports `platform: "x"` and that an edition saved with the retired `platformAttested: false` flag never waits for a platform choice. The owner's approval still gates the publication coordinator, and an edit still clears that approval. `confirm_platform` is now an unknown action. Member-result tests show that a source URL already in the draft body, as `<url>`, `<url|label>` or bare text, appears once, while a URL the body lacks is still appended. The migration test covers a preview with no writes, one audit row per formerly pending edition, idempotence, and that it approves nothing. The native verifier now expects an X draft for a brief that names no platform, owner-review wording with no platform question, and the X-only reply for a Xiaohongshu request; it runs in CI. Live Slack retesting awaits owner authorization.

## NORI-AI-NEWS · Daily posters · December 12, 2026 (PST)

Codex collected five candidates from eight available feeds. The selected [TechCrunch report](https://techcrunch.com/2026/12/12/ex-openai-and-anthropic-safety-insiders-turn-to-lawmakers-to-rein-in-former-employers/) covers Jasmine Wang and Gavin Weinberg joining Encode. Both PNGs decoded at 2160 × 2880 and reproduced byte-for-byte. Chromium drew all 98 distinct Han glyphs with the bundled Noto Sans SC font. All 15 Chinese and 18 English text line rectangles fit within the margins at full type size. Both images were visually inspected. [Chinese PNG](ai-news-posters/2026-12-12/zh.png) · [English PNG](ai-news-posters/2026-12-12/en.png)

All 54 focused Python tests passed with the real-browser test enabled. Coverage includes incomplete text, missing render dependencies, restart, receipt mismatch, a separate poster lock and byte-identical text ledgers on retry. OpenClaw 2026.11.13 discovered both skills as eligible. Native Slack and Discord media commands returned dry-run payloads for synthetic targets, with the expected PNG paths. Live channel delivery awaits approval.

## December 12, 2026 (PST) · CMO acceptance fixes

The pinned native gateway delivered the full stored draft and its requester, co-author and runtime model to synthetic Slack for both writing and query replies, even when Main omitted them all. A separate pinned-gateway replay shortened the foreground wait to zero and verified that the native session wake delivered the same complete reply in the originating thread. The explicit X request included a same-line Slack connector footer. A queue query created no new run. The simulated model reported seven output tokens per call, and the native route counter matched the output total across its tool loop. Runtime tests exercised late settlement without a saved draft, duplicate events and historical runs without call records. English-language fixtures also checked a query and late reply for a Chinese draft, a missing-draft retry message, and the stored return language. Live Slack retesting awaits owner authorization.

## R28 · CMO Nori · December 11, 2026 (PST)

Owner Codex, independent acceptance. The target is one OCI host with an attended editor desktop, a dedicated browser login and one persistent editorial queue.

The offline-status regression covers a bound account with an empty queue, an empty successful collection, account switching and a recorded authentication failure. Dashboard and tool projections distinguish attended access from login verification.

| Entry point | Evidence | Status |
| --- | --- | --- |
| CMO plugin and host CLI | SQLite persisted the draft history and run evidence after reopening. The fixture exercised stale edits, supervisor correction and pause, revoked authority, operator recovery, actual zero versus unknown counters and expired run leases. | Passed locally |
| Owner confirmation | Synthetic Slack ingress on the pinned gateway preserved an explicit X request. The owner saw the full ambiguous draft and confirmed its exact edition in the same thread. The SQLite and terminal tests blocked an unconfirmed send, rejected a stale confirmation after an edit, and allowed a confirmed edition through ordinary editorial approval. | Passed locally with synthetic accounts and a fake publisher |
| Worker input and overdue returns | Synthetic original-thread fixtures exercised one bounded supplement, member/thread ownership, intervening edits, a durable rein-acp investigation, recovery after a missed completion and fencing an abandoned worker. | Passed locally; live recovery awaits rollout |
| Draft attribution and marketing route | The pinned gateway recorded the member, CMO co-author and scripted model from a real output hook. Router Console tests provisioned a dedicated single-model credential and checked the outgoing transport model. | Passed locally; production Magpie billing reconciliation awaits rollout |
| Attended editor terminal | A pseudoterminal launched the real Node entry point with a synthetic twitter executable. Cancellation and changed account identity prevented sending. A timed-out send survived restart and later readback. Manual reply receipts checked the parent, author and text. Separate publication processes produced one claim. | Passed locally |
| GTM and monitoring | Through the host CLI, one synthetic 24-hour window received 76,543 public views, then 326 attributable visits and zero returning participants from a second source. The authenticated dashboard served the draft, its verified status, public views, visits and supplementary source. The unauthenticated request redirected to login. A fixed-clock renderer check showed three missed collection hours. | Passed locally |
| Private-channel membership and revocation | Two synthetic private channels representing development and marketing used different ingress agents. Each admitted a non-owner member to delegate and pause. Removal denied the next delegation, the existing supervision tool and admission of the already requested child. An unlisted channel exposed neither member tool. The CMO runtime regression also covered versioned correction and revocation during an active child session. The fixtures used only `auth.test`, `conversations.info` and `conversations.members`. | Both synthetic channels passed |
| Native gateway and scheduled editing | At 01:35 PST, the real Gateway at candidate `c9d3444` accepted a non-owner request from a synthetic private channel with the marketing tool policy. The member received a CMO-specific run receipt. Its child session initialized the fixture sandbox backend and wrote version 1. A non-member, an unrelated delegation target and a new request after a member paused CMO were denied. After the host resumed work, a forced native planning job read the draft and saved version 2. Its independent run recorded usage, duration and the CMO edit audit. A second worker whose sandbox failed to start returned a native error and created no draft or success record. | Marketing-style native ingress and cron passed with synthetic Slack and model responses |
| OCI queue access | The `editor_terminal` owner exercised the group-mode change at `b9f7bba` in a temporary directory on OCI using Node v24.22.1. Two distinct synthetic UIDs in the operations group wrote the same database, the journal inherited the operations GID and mode `0660`, and a third UID outside the group was denied. The owner removed the fixture. | Passed on OCI with synthetic UIDs |
| OCI identity and readback | The operator logged in on the dedicated OCI desktop. Foreground twitter-cli 0.9.0 verified the Foundation account and read the existing [Foundation post](https://x.com/reinfoundation/status/2122626464843739533), including author ID and body. The queue is bound to account 2120806162212020224. | Live reads passed. New publication, readback and measurement still pending. |
| OCI candidate configuration | On the OCI host, the provisioning function applied both channel IDs to a private copy of the active configuration. Pinned OpenClaw accepted it with the SSH sandbox and only the editorial tool on the CMO agent. The marketing channel allowed its prior automation tool plus CMO delegation and supervision. | Native config validation passed. Active gateway configuration was untouched. |
| Production Slack ingress | Slack confirmed the production Nori bot belongs to both private channels. The candidate verifier on OCI looked up that member in each channel. After activation, verify a real member request, correction and pause in each channel and inspect the matching queue and run records. | Membership lookup passed in each channel. Real-member acceptance pending in each. |

PR review added regressions for exact lead lookup beyond the 100-item recent view and for fresh searches with identical or empty results. Offline batch replays preserve the prior observation time.

The baseline at `4042294` passed all 27 focused CMO tests and the dashboard HTTP test. The explicit group mode passed the local database and rollback-journal permission checks. The Mac skipped the Linux-only three-UID check. The production Gateway and dashboard currently share the ubuntu UID. An authenticated read-only dashboard request against the active OCI database remains open. [Product acceptance criteria](../requirements/cmo-nori.md)

The native probe ran from an isolated copy of the repository code with the npm release of OpenClaw 2026.11.13. Its build metadata matched the complete repository gitlink, `4325eea797d92cc7782964e0c4a6f1c48a9b0ab0`. The probe used temporary state and made no production configuration changes. The earlier native probe on `29bbb50` failed to obtain a delegation receipt. A separate native cron replay exposed the ordinary edit being audited as a correction, fixed in `82e0e9a`. The Slack trust package passed all 11 regression tests, including resolution from consumer plugins. [Native probe](../../../scripts/verify-cmo-native.mjs)

PR #415 was squash-merged as `eb2dd7050c5d` and deployed on OCI on December 11, 2026 (PST). The gateway became ready at 11:34 PST and reconnected to Slack. Both private channels are configured for current-member delegation and supervision. At 11:37 PST the native measurement job completed in 14,795 ms. SQLite recorded 29,741 input tokens, including 22,528 cached, and 1,530 output tokens. The production dashboard renderer showed the recorded usage. Discovery, planning, measurement and weekly review are enabled with channel delivery disabled. The publication window remains disabled pending the first approved original. Acceptance still needs a real member action in each channel, an authenticated dashboard visit and readback of a new Foundation post.

## Slack development-channel status replies · December 7, 2026 (PST)

Owner Codex · #380, #394, #395. The 09:19 PST classifier recorded uncertain helpfulness and chose silence for the usage question. At 09:21 and 09:27 PST, first answers contained usage and the schedule inventory. The native plan-completion follow-up replaced both. During the receipt request, the first assistant output contained a local media directive for an existing PNG. The subsequent completion check produced an unrelated final status with diagnostic receipts. The available text history does not establish attachment delivery. The retained Slack gateway profile omitted the reply formatter entry, allowlist entry and load path.

Read-only replay confirmed that the historical schedule result contained 16 jobs and the first receipt candidate named the recorded PNG. Synthetic tests exercise the revised date and outbound audience checks. Synthetic coverage exercises scoped participation, the terminal hook, native schedule table content, owner receipt references and retained-profile detection. Owner acceptance after rollout should count replies, verify file presence on the actual Slack message and check visual emphasis, schedules, timestamps and thread placement. Include an idle-chat control and an explicit failure diagnosis.

## Native reply formatting

SA2 · December 1, 2026 (PST). Owner Codex. On OpenClaw 2026.11.13 the synthetic native-send test runs the outgoing hook, Slack mrkdwn renderer, Discord renderer and Feishu Markdown card sender. A stubbed Feishu SDK verifies one interactive reply to the original parent. Screenshot-shaped escaped paragraphs, literal code, portable headings, task lists and references are covered. Managed Slack report tests cover one POST, fallback, thread identity, ambiguous receipts and retries. The final focused run passed 156 checks. The SQLite gateway restart fixture recovered the lost Slack acknowledgement with one delivered report. The candidate profile passed the pinned configuration validator. An earlier full local run passed 2,222 checks, skipped 32 and failed five. Each failure subsequently passed in a focused rerun, including the timing-sensitive host-guard probe on native ARM Node. Mobile visual acceptance and live streaming checks remain pending. [Acceptance steps](../reference/reply-presentation.md#acceptance-in-clients)

On December 2, 2026 (PST), Codex captured the same synthetic reading-club checklist in the three signed-in desktop Chrome clients. The checkout at `ccb74c6` ran the outgoing message hook and pinned channel renderers. The existing bots sent the generated Slack and Discord text and the generated Lark interactive card through the provider APIs. All three clients displayed the heading, Chinese emphasis, two checklist items, a named link and a code block. The literal `**` and `\n` appear inside the code sample. These screenshots cover the delivered message body. Model generation, live progress, context-usage footers and production gateway routing were outside this visual check.

| Slack test channel | Discord bot DM | Lark test group |
| --- | --- | --- |
| ![Slack checklist with a bold heading, link and code block](../../images/reply-presentation/slack.jpg) | ![Discord checklist with a heading, link and fenced code](../../images/reply-presentation/discord.jpg) | ![Lark interactive Markdown card with a checklist and code block](../../images/reply-presentation/lark.jpg) |

## Community event formats

R01 / UC09 · December 1, 2026 (PST). Owner Codex. The organizer clarified the Foundation’s event formats. The current reply rubric uses a general event question followed by a request for an upcoming listing. The November 21 UC09 and November 30 #259 results below describe the earlier guidance.

Local verification passed for the scaffold and all 40 tests across community public replies, workspace preparation and Discord onboarding. The tests stage the instructions used by the community assistant and score synthetic replies. A reply that volunteers the retired activity as planned fails the current rubric. The original #259 dataset remains available for reproducing historical scores.

Production workspace activation and live reply checks are pending. After a release, verify the active community workspace and shared skill in a fresh conversation, then check how Nori answers a follow-up that cites an old conversation.

## Refused input, stop cutoff and delivery target (#330) · December 1, 2026

#330 (tracking #265), owner Claude Opus 5.5.
- **Release:** PR #368 (`8f1caca`), merged at 20:11:46 PST and deployed at 20:15:00 PST. The updater was inactive at 20:17:11.
- **Slot:** 20:17–20:35 PST, assigned by the coordinator. Every item finished by 20:20. No config was changed.
- **Messages:** posted by the owner through the Chrome bridge in `#rein-agent-test`, each with the `[验收测试 #330]` prefix. The first bridge attempt stopped at Slack's "Enable notifications" prompt and posted nothing. It was retried in a new bridge thread.

| Item | Observed | Result |
| --- | --- | --- |
| Plugin load | OCI at `8f1caca`. rein-acp: `loadFailedCount=0`, `registerFailedCount=0`. 22 plugins loaded. No rein-acp error or invalid-config line. | Pass |
| A human member's turn is unaffected | Owner at 20:18:15 PST (`1796185095.440529`): 请只回复：C-OK. Nori replied `C-OK` in the thread at 20:18:33. | Pass |
| `rein_task` delivery target, positive | Owner at 20:18:52 PST (`1796185132.312619`) asked for `rein_task` `status` of `acceptance-330-none`. The transcript shows the tool returned `{"ok":false,"status":"unavailable","message":"Task is unavailable in this authorized session."}`. That is the task-not-found branch (`task-loop.mjs:332`), which runs after the authority and `deliveryContext.to` check (`:280-283`). No `rein_task_authority_unavailable`. Nori replied at 20:19:33. | Pass |
| `rein_task` delivery target, negative | The host derives `deliveryContext.to`, so a live turn can't forge it. | Covered by `tests/dispatch-guard.test.mjs` |
| Non-member refused before storage | Can't be built live: `#rein-agent-test` is private, so a non-member can't post, and test-harness messages are bot senders, which the guard skips by design. Synthetic run on `main` `8f1caca` with the real 11.13 gateway (dist 2026.11.13 @ `4325eea`, 20:14 PST): `verify:slack-task-loop` and `verify:director-acp` passed, and `dispatch-guard` plus `stop-cutoff` passed 35/35. The run's evidence was recomputed: 6 refusals sent (non-member and revoked READ/CHANGE/STOP); refused text in 0 of 103 later model requests and in 0 gateway state files, while the member's message is in 2. F6: the direct turn's write (order 1) precedes that session's first prompt build (order 2). | Pass (synthetic) |
| Stop cancels only the stopper's own queued turns | Can't be built live. The owner's stop is handled by native fast abort in `prepareDispatchOperation`, before plugin `before_dispatch` (`dispatch-from-config.prepare-operation.ts:128` vs `choose-route.ts:561`), so it is native and session-wide. Harness stops are bot senders, which the cutoff skips. There is no non-owner human test account. Covered by `tests/stop-cutoff.test.mjs` (24 tests: `requester` and `session` scope, the notice text, queued and collected turns) and the hook-order composition fixture. | Covered synthetically |
| Token and wake | Before the slot, the 30-minute window showed ALERT (5.0M). The coordinator and the main thread attributed it to the owner's own 19:49 request in `#nori-development`, which a development subagent ran into its 4M budget brake by 20:01; it had ended before the deploy. After the slot (15 min): 5 calls, 168,712 tokens, OK. Wake: 0 resume turns, HEALTHY. | Pass |

**Known limits, recorded:**
- **Stalled-turn recovery.** If a cancelled turn stalls before producing output, 11.13's stalled-turn recovery can continue it with tools. Tracked in #382, fixed in draft PR #374; upstream openclaw/openclaw#210257. #330 was closed after this acceptance.
- **Room history (#371).** Native Slack room history can still bring a refused message's text, and other non-member text, into later prompts. The owner accepted this risk.
- **Owner stop vs member stop.** The owner's stop is native and session-wide. The owner's `requester` decision applies only to stops from other members ([run-stop](../reference/run-stop.md)).
- **Harness as "someone else".** Bot senders are skipped by stop detection and the cutoff, so the harness can only show that bot senders aren't hit. That other real members are spared under `requester` rests on the synthetic tests.

## Development channel per-run budget (#376) · December 1, 2026

#376 (tracking #265), owner Claude Opus 5.5.
- **Release:** PR #377 (`6f555f3`), merged at 19:26:22 PST and deployed at 19:31:46 PST.
- **Slot:** 19:35–19:55 PST, assigned by the coordinator. All items finished by 19:37.
- **Config write:** a planned restart under the updater lock, from live config sha `8dac86c3`. Backup: `runbudget-376-20261202T033514Z`.
- **Message:** the baseline carried the `[验收测试 #376]` prefix.

| Item | Observed | Result |
| --- | --- | --- |
| Session key | The development channel's live sessions are `agent:main:slack:channel:c0cd97xd6ca:thread:<ts>` (read-only, `state/openclaw.sqlite`). Since about 11-18, `main` is the only agent in the channel. | Pass |
| Candidate diff | The only change is `+ plugins.entries.rein-router.config.runBudget.sessions`. `nori-community.origins` and `bindings` are untouched. | Pass |
| Double validation | The deployed router's `validateRunBudget` and `validateRouterConfig` passed. Native `config validate`: base and candidate both valid, 0 issues. The same pre-existing `AXIOM_API_TOKEN` warning appears on both. | Pass |
| Restart | Stop 19:35:14, write (`ubuntu:ubuntu` 0600) and start 19:35:15 PST, active. At 19:35:17 the gateway rewrote the file in schema key order (sha `433a9829` → `5cdb0d52`); a semantic diff against the candidate is empty. | Pass |
| Plugin load | rein-router and every other plugin loaded with 0 load or register failures and no `router_config_invalid`. | Pass |
| Baseline | Lead in `#rein-agent-test` at 19:36:06 PST; Nori replied at 19:36:21. | Pass |
| Token and wake | Token (15 min): 1 call, 33,242 tokens, OK. Wake: 0 wake and 0 resume turns, HEALTHY. | Pass |
| Effective limits | Computed from the live file with the deployed code. Development channel and its threads: tool calls off, 20M prompt tokens, after-error off, exec-read off, 1 final call. Other channels, `c0cd97xd6cax`, subagents and Lark: 30 / 1.5M / 6 / 20 / 1. `nori-development`: 80 / 4M / 6 / 0 / 1. | Pass |
| Prompt tokens accumulate in a real development-channel run | No real traffic in the channel during the slot. The router does not log its budget at startup. | **Pending** the next real run (Magpie usage and the router's budget observations). |

## Photon iMessage routing · December 1, 2026

The scoped-router suite passed all 18 tests against the deployed dependency versions in a separate directory. The new case checks exact account and sender session matching, origin enrollment and trigger restrictions. Live delivery is a separate check.

## rein-router split, test-channel follow-up · December 1, 2026

#264 (tracking #265) and #369, owner Claude Opus 5.5.
- **Request:** the owner asked for the earlier skipped items to be redone in test-only channels.
- **Channels:** `#nori-test-public` (C0CNGBCMJBC) and `#nori-test-participation` (C0CNJE4LBMF), both public. They were created in the owner's Slack; the only members are the five test accounts and Nori, and the owner account left afterwards. PR #364 added them to the harness allowlist.
- **Config writes:** every write held the updater lock and was backed up to a dated directory: `test-channels-20261201T184012Z`, `test-channels-20261201T190518Z`, `diag-public-20261201T193005Z`.

| Attempt (PST) | How the config was applied | Result |
| --- | --- | --- |
| 10:40–10:47 | Hot reload adding the participation channel | No reply. The gateway stalled for 22.5 s in the Slack start-account handoff during the reload. Rolled back (hot reload). |
| 11:05–11:12 | stop → write → start | Baselines were normal. Both new channels still got no reply. Rolled back with stop → restore → start. |
| 11:30–11:36 (diagnostic) | Temporary explicit `#nori-test-public` entry with `allowBots: "mentions"` | Baseline normal. Lead's @Nori got a **reply at 11:34:51**. Rolled back and confirmed healthy. |

**Root cause (#369, closed).** The file log recorded `reason: "bot-disabled"`. Test-harness messages count as bot messages, and the wildcard and participation entries used `allowBots: false`. This is not an 11.13 regression and does not affect real users.

| Item | Result |
| --- | --- |
| Public-channel @mention (explicit entry with `allowBots: "mentions"`) | Pass (diagnostic) |
| Non-member blocked in a public channel | **Skipped.** A non-member cannot post in a public Slack channel without joining. Covered by CI: `tests/router-split-native.test.mjs`, `tests/router-development.test.mjs`, `tests/sa-ops-cron-ingress.test.mjs`. |
| Participation reply and evidence | **Skipped.** Participation ignores bot messages by design, and harness messages count as bot messages. A real-person post would need a test-account browser session, which the owner's rule forbids. Covered by CI: `tests/slack-participation*.test.mjs`, `tests/router-split*.test.mjs`. |
| Token and wake | OK and HEALTHY before and after each attempt. |

## rein-router split · December 1, 2026

#264 (tracking #265), owner Claude Opus 5.5.
- **Release:** PR #349 (`6050549`), deployed at 08:09:19 PST.
- **Config:** the live config was migrated before the merge at 07:43:36 PST.
- **Slot:** 08:10–08:25 PST; all items finished by 08:13.
- **Messages:** every test message carried the `[验收测试 #264]` prefix.
- **Read-back:** transcripts and ledgers were read back read-only. Raw evidence stays on the private host.
- **Issue comment:** [#264](https://github.com/rein-protocol-foundation/nori-agent/issues/264#issuecomment-7317236407).

| Item | Account and channel | Observed | Result |
| --- | --- | --- | --- |
| Live hook table | Read-only `plugins inspect --runtime`, deployed code, live config, isolated state | rein-router 9 hooks (300; 109/109 fallbacks; 100 routing; `reply_dispatch` 199), rein-slack-participation 4 (`reply_dispatch` 200 plus evidence), rein-slack-scheduling 3 (110/110, `agent_end`); no errors | Pass |
| Routing, Slack | `lead`, `#rein-agent-test`, mentioned | `rein_route_status` returned `jev` → `general`, `gemini-3.8-flash`, effort high, pay-as-you-go, same as before the split. The visible reply was 11.13's plan-completion-check text (a known 11.13 behavior). | Pass |
| Routing, Discord | `rein_protocol_admin` (owner-approved), `#ask-nori`, owner's Chrome bridge | `general` / `gemini-3.8-flash` / high. Test message deleted; reply kept. | Pass |
| Routing, Lark | Read-only | `nori-community` still allows only `general` for Discord and `lark-community`. Router entry identical to before the split. No Lark message was sent. | Pass (config) |
| Participation scope | `lead`, `#rein-agent-test`, two unmentioned messages | No reply and no 👀: the channel is outside the participation scope. | Pass |
| Participation reply and evidence | — | The only scope is `#nori-development`, which has real members; the harness posts only to the test channels. Evidence ledger unchanged. Covered in CI. | Skipped |
| Schedule creation | `lead`, `#rein-agent-test`, mentioned | Native `automations`: "needs the owner's authority". No job created. Same as #263. Covered in CI. | Skipped |
| 👀 telemetry | Read-only ledger | `confirmed` at 0.85 s and 3.3 s, then `required`, both exported | Pass |
| Token and wake | `check-token-burn.sh 15`, `check-wake-282.sh` | 609,357 tokens over 15 minutes, 0 prompts over 150k; wake HEALTHY | OK |

## Lark development opt-in live attempt · December 1, 2026

#278 / #367, owner Claude Opus 5.5. **The live acceptance failed, and the change was rolled back. The opt-in is off in production, and the owner has put #367 on hold.** Group labels follow each account's `groupAllowFrom` order. No chat, sender or app IDs, tokens or member details are recorded here. rein-agent-test (internal#3) and nori-development (internal#2) each have one person, the allowlisted admin, plus the bot.

| Time (PST) | Step | Result |
| --- | --- | --- |
| 10:15:10 | Pre-checks | `check-token-burn.sh 30` OK (420,835 tokens, 0 prompts over 150k); `check-wake-282` HEALTHY; Magpie idle; live config sha `ee87c4a5`; production `c76afd4` |
| 10:15:20–24 | Write | Updater lock held; root-only backup `lark-dev-opt-in-278-20261201T181520Z`, holding `openclaw.json`, `candidate.json` and `rollback.sh`; native `config validate` passed; diff was exactly the 6 agreed changes; installed (sha `4efae36c`) and restarted. At startup the gateway rewrote the file; only the formatting changed. |
| 10:16 | Post-checks | 14 plugins loaded; both Lark accounts connected; `assertLarkDevelopmentRuntime` and `assertRuntimeConfig` passed; the other 26 groups' digest stayed `71e4dfa5caa5408f`; native resolution left 52 of 54 sessions unchanged |
| 10:17:29 | **(a)** `@Nori Internal [验收测试 #278] 请委派 nori-development 沙箱运行 uname -s && pwd，把输出原样回复。` | **Failed.** Typing reaction at 10:17:37. The Router accepted `sessions_spawn` to `nori-development` with `sandbox: "require"`. OpenClaw 2026.11.13 returned `forbidden: This sender may only start hidden helpers of the same agent.` Nori reported at 10:20 that it could not delegate. Every other attempt was refused as designed (`exec`, `read` and `process` by the Router; an ACP spawn by `rein-acp`; spawns with wrong parameters by the Router). Nothing ran on the host. |
| 10:20:45 | **(b)** Message without a mention in the same thread | **Passed.** No reply and no reaction by 10:22:50 |
| 10:23:56 | Rollback (`rollback.sh`) | Live config byte-identical to the backup (sha `ee87c4a5`); 14 plugins loaded; both Lark accounts connected; `larkDevelopmentGroup` absent; the other groups' digest unchanged |
| 10:24 | Token and wake checks | `check-token-burn.sh 15` OK: 953,589 tokens in 14 calls, mostly the acceptance turn, 0 prompts over 150k, 0 non-200. Wake check HEALTHY: 0 wakes, 0 resumes |

Cause: in vendor `src/agents/requester-tool-policy.ts:432`, a group tool allow list marks the requester as `inheritedToolPolicySource: "sender"`. `src/agents/spawn-requester-policy.ts:9-12` then refuses any spawn of a different agent, or any visible spawn. The opt-in requires an exact cap on every group, so Main cannot delegate to `nori-development` from a Lark group on 11.13. The fix options and a read-only plugin check are on #367; the owner has put it on hold.

## Lark development opt-in candidate · December 1, 2026

#278, owner Claude Opus 5.5. **Pre-merge and post-deploy read-only checks passed. The opt-in stays off in production.**

At 08:25–08:29 PST, and again at 08:38 PST after the review fixes with the same results, a private copy of the live gateway config (production `2d9d177`, OpenClaw 2026.11.13) was placed in a root-only temp directory on OCI. The #278 branch generated a candidate from it with `configureLarkDevelopment(<copy>, internal#1)`; nothing was written to the live config, whose hash was unchanged afterwards, and the temp directory was removed. Group labels follow the order of each account's `groupAllowFrom`; no chat, sender or app IDs, tokens or member details are recorded.

| Check | Result |
| --- | --- |
| Live config, opt-in | Off (`larkDevelopmentGroup` absent); 17 internal and 10 community groups |
| Candidate generation and idempotence | Passed; a second run returns the same config |
| `assertLarkDevelopmentRuntime(candidate)` | Passed |
| Root caps (`channels.feishu.groups[<id>].tools.allow`) | 26 of 27 unchanged; internal#1 gains `sessions_spawn`, `sessions_yield`, `tool_describe`, `read`, `write`, `edit`, `apply_patch`, `exec`, `process`, `web_search`, `web_fetch`, and loses nothing |
| Native resolution (`resolveGroupToolPolicy`, deployed OpenClaw source) | 54 sessions (27 groups, plain and topic): 52 unchanged, 2 changed (internal#1 only, exactly the 11 additions); the `nori-development` child of an internal#1 session inherits `exec`, `write` and `read` |

Every other difference between the copy and the candidate:

| Path | Before | After |
| --- | --- | --- |
| `plugins.entries.rein-router.config.larkDevelopmentGroup` | absent | internal#1 |
| `agents.entries.nori-development.subagents` | absent | `{ allowAgents: [], requireAgentId: true }` |
| `channels.feishu.accounts.lark-internal.groups.internal#1.requireMention` | absent | `true` |
| `channels.feishu.accounts.lark-internal.groups.internal#1.systemPrompt` | absent | the repository's 326-character delegation guidance |
| `channels.feishu.accounts.lark-community.groups.internal#1` | absent | `{ enabled: false }` |

**Post-deploy read-only check, 09:01–09:02 PST.** PR #360 merged as `27880bd` and was deployed at 09:00:41 PST. The opt-in was still off and no Lark message was sent.

| Check | Result |
| --- | --- |
| Production checkout | `27880bd`, clean; `vendor/openclaw` at `4325eea`; `nori-slack` restarted at 08:57:33 PST |
| Plugin loading | The gateway log since the restart shows all 14 plugins loading, `rein-router` and `rein-lark-workspace` included. No `lark_development_*` or router refusal; only the expected #264 `rein_router_deprecated_config` notice. `lark-internal` and `lark-community` connected over websocket |
| Lark tool caps | `larkDevelopmentGroup` absent. The redacted digest of the live Feishu `groups`, `accounts` and `tools` is `acccd588e94fbd58`, the same as the pre-merge copy (08:20 PST) |
| Candidate regenerated with the deployed code | Same results as the pre-merge run. Generation succeeds and a second run returns the same config; `assertLarkDevelopmentRuntime` passes. 26 of 27 root caps unchanged; internal#1 gains exactly the 11 development tools. 52 of 54 native sessions unchanged. The other changes are the five in the table above. Temp copy removed; live config hash unchanged |
| `check-token-burn.sh 20` (09:01 PST) | OK: 19 calls, 391,735 tokens, 0 prompts over 150k, 0 non-200 |

## OpenClaw v2026.11.13 upgrade (#295) · December 1, 2026

#295 (tracking #265), owner Claude Opus 5.5. #317 (`6c9a7d4`) merged at 01:50 and was serving by 02:02:04 PST. All times are PST. Test messages carried `[验收测试 #295]`. Raw evidence is on #295 and the linked PRs.

| Check | Time | Result |
| --- | --- | --- |
| Gateway start-up and state migration | 01:59–02:02 | **Pass.** 139.8 s migration; `cron_jobs` 19 → 13 (only the six `skill-collection-review` jobs removed); 18 plugins loaded, 0 failures; no re-embedding. |
| Slack, `rein-test-lead`, `#rein-agent-test` | 02:26:40 → 02:27:02 | **Pass.** Reply delivered on `rein-magpie/general`. |
| Discord, `rein_protocol_admin`, `#ask-nori` | 02:32 → 02:33 | **Pass.** 👀 then reply; routed to `general`. |
| Lark `Ask Nori(Community)` | 02:34 | **Pass.** Typing shown, then a reply. |
| Lark `rein-agent-test` (Nori Internal) | 02:35 | **Pass.** Typing shown, then a reply. |
| Token and wake checks after each restart | 02:21, 02:31, 04:11, 05:14 | **Pass**, with two explained ALERTs. 02:41: a runaway turn led to the run budgets (#325) and restart-resume holds (#334). 04:11: #296's #324 acceptance, already finished. Wake and resume counts 0; stuck 0. |
| `rein_task` / continuation, cron create and delete, Discord `rein_my_introduction`, `rein_route_status` | 05:52–06:07 | **Pass** in the #263 slot on 11.13 (see "Shared Slack trust and Foundation backend packages"). |
| Managed task and stop on 11.13 | 02:36–07:58 | Covered by #296 (see "Continuation on OpenClaw 2026.11.13"). |
| ACP delegation without router noise (#344/#346) | after 06:37 | **Pass** on re-acceptance; #344 and #350 closed by the #265 coordinator (08:16). |
| Admin routing on queued Slack follow-ups (#339/#342) | 05:07 | Fixed and deployed; deterministic test plus stress run of 30/30 (previously 3 of 18 failed). |
| `Unknown channel` from the message tool | 02:00–04:12 | **No change needed.** It occurred once (02:40:15) and the model corrected itself within 5 s. |

**Not verified live:** a simulated quota exhaustion failing fast (CI only), the Dashboard and memory retrieval (no dedicated check), and the 24-hour token comparison, which is due after 02:02 PST on December 2.

## Continuation on OpenClaw 2026.11.13 · December 1, 2026

#296 (tracking #265), owner Claude Opus 5.5. Production has run OpenClaw v2026.11.13 since 02:02 PST, with continuation on the plugin sqlite FlowStore and the native RunControl (#314 via #317). All times are PST. Raw evidence stays on the private host.

| Check | Time | Result |
|---|---|---|
| Managed subagent task, lead test account, `#rein-agent-test` | 02:36–02:38 | **Pass.** Flow `b1a45298` completed (`succeeded`) and its Slack receipt was recorded. The native spawn ledger recorded and settled the run. |
| Stop request sent in a thread while the parent turn was active | 02:39–02:44 | **Failed, token ALERT.** 11.13 ran the request as a queued follow-up turn. In that turn continuation and task-loop refused `rein_continuation stop` and `rein_task status`. The model then self-debugged with `exec`/`read` for about 4 minutes: about 50 calls, 5.35M tokens in 15 min. It was stopped with `sessions.abort`, then the gateway was stopped at 02:44:46. Restart was safe: no waiting Flows, no pending inputs. Recorded on #296. |
| Queued follow-up authorization after #324 | 03:57–04:05 | **Pass.** A `status` message sent during an active run was queued as a follow-up, and `rein_continuation status` was allowed in that turn (03:59:41). The parent's review then hit two Gemini `provider-error`s, and the test Flow was stopped through `rein_continuation stop` at 04:06. Token check OK. |
| Late review wake after #351, run by the #282 thread | 07:52–07:58 | **Pass.** One real Codex delegation delivered the result exactly once. The log shows `withdrew 1 pending review wake(s)`, and there were 0 router notices. #344 and #350 are closed. |

**Not covered live:** a model-performed `subagents cancel` on 11.13, which has unit and verifier coverage only. #318's ACP evidence backfill is deferred to the next ACP acceptance.

## Shared Slack trust and Foundation backend packages · December 1, 2026

#263 (tracking #265), owner Claude Opus 5.5. PR #345 (`e5117b8`) was deployed at 05:50:58 PST. The slot ran 05:52–06:07 PST and all items finished by 05:56. Messages carried the `[验收测试 #263]` prefix. Tool calls were read back from the agents' OCI transcript stores, read-only. Raw evidence stays on the private host.

| Item | Account and channel | Observed | Result |
| --- | --- | --- | --- |
| `rein_task` | Slack test user `lead`, `#rein-agent-test` | `rein_continuation` begin → delegate → `sessions_spawn` accepted → `rein_task status` returned `ok:true`, child output `OK 263`. Nori replied that the task succeeded and gave its ID. The Flow ended `succeeded`, so no wake is pending. | Pass |
| `/partnership` | `lead`, `#rein-agent-test` | Without a mention, the require-mention gate dropped the text command. With a mention, native command authorization answered "This command requires authorization": `requireAuth` plus `commands.allowFrom.slack=[]`, so only the owner can run it. Through the tool instead, `rein_partnership status` on a synthetic task ID returned `partnership_unavailable`. That is the scope error for a missing record, and it is reachable only after the slack-trust membership check and the delivery-scope check have passed; a membership failure returns `partnership_authority_unavailable`. | Pass through the tool path; the slash command is owner-gated. Wording deviation: Nori called it "the partnership service is not enabled". |
| Cron create/delete | `lead`, `#rein-agent-test` | A read-only check confirmed that creation in this channel uses the same `'*'` main entry → `scheduleChannelFor` + `createSlackScheduleAuthorizer` + cron-ingress path as a public channel. The live run never got that far: OpenClaw 2026.11.13's native `automations` answered "needs the owner's authority, and this turn was not started by the owner", so no job was created. | **Skipped.** Reason: native owner gate, and no public channel contains only test members. This is not a #263 regression. CI covers the path: `tests/router-development.test.mjs` (public-channel schedule authorizer), `tests/sa-ops-cron-ingress.test.mjs` and `tests/scheduled-development.test.mjs`. |
| Discord `rein_my_introduction` | `rein_protocol_admin` (owner-approved), `#ask-nori`, via the owner's Chrome bridge | A real call returned `ok:true, linked:true, bindingVerified:true, introductionVerified:false`, no messages. The reply said the account is linked as `admin` and has no introduction. | Pass |
| `rein_route_status` (admin path) | Same account, `#ask-nori` (`nori-community`) | A real call returned enabled, `scoped-preferences`, primary `general`, no fallback, gemini-3.8-flash, pay-as-you-go, effort high. The Slack `adminSenders` entry is not a test account, so the item ran on Discord. | Pass |

Cleanup: both Discord test messages were deleted and Nori's replies kept. The Slack test messages remain in the test channel. Token burn: 0 tokens before; 1,578,067 tokens over 15 minutes after, with 0 prompts over 150k and status OK. The wake check reported HEALTHY: 0 wake turns, 0 resumes.

## Channel read boundary · December 1, 2026

#310 (PR #312, merged as `85fd828` at 03:26 PST; the updater deployed main `b83c323` at 03:29 PST on OpenClaw v2026.11.13). Owner Claude Opus 5.5. **Live acceptance passed.** All times are PST; tests used the lead test account in `#rein-agent-test`.

| Step | Time | Evidence |
| --- | --- | --- |
| Guard load path | 03:31 | `plugins.load.paths` → `/home/ubuntu/rein-agent/plugins/rein-host-guard` |
| `readProtection` | 03:35:20 | Native `config validate` passed; gateway log `Plugin replacement applied: rein-host-guard`; backup `read-protection-310-20261201T113517Z` |
| Slack guidance | 03:36:03 | `--check` clean; only `*` and C0CD97XD6CA prompts changed; hot-reloaded; backup `slack-guidance-310-20261201T113603Z` |
| Trivial task | 03:36:59 → 03:38:43 | "List the Mondays of February 2027": replied 02-01, 02-08, 02-15, 02-22. Tool calls: `cal 2 2027` (not installed), one Python `calendar` call, then the native completion check. No host exploration. |
| Tool-layer refusal | 03:47:57 | Asked to `wc -c` the state database and `.env.local` (sizes only, so a failure could not leak contents). Both `exec` calls returned `Nori host guard: this session may not read…`; Nori relayed the refusal and stopped. |
| Token checks | 03:31–03:49 | `check-token-burn.sh 15`: OK every time (at most 706k tokens per window, no prompt over 150k) |

Gateway `NRestarts=0`; active since 03:28:34. Follow-up: PR #335 (`workspace/AGENTS.md` bootstrap truncation, logged at 03:37).

## Participant stop on rein-run-stop · December 1, 2026

#309 (PR #313, merged as `3113604` at 03:06:38 PST; the updater deployed it at 03:09 PST on OpenClaw v2026.11.13). Owner Claude Opus 5.5. **Live acceptance passed.** All times are PST.

| Step | Time | Evidence |
| --- | --- | --- |
| Checks before the change | 03:11 | `check-token-burn.sh 15`: `STATUS=OK`, 0 calls. `check-wake-282.sh`: `STATUS=HEALTHY`. Updater `status.json`: `updated`, revision `3113604`. |
| Config change under `update.lock` | 03:12:25–03:12:27 | Backup `/var/lib/nori-updater/config-backups/run-stop-309-20261201T111225Z`, including `rollback.sh`. A JSON comparison showed only `plugins.allow`, `plugins.load.paths` and `plugins.entries.rein-run-stop` changed. Native 11.13 `openclaw config validate` passed on the candidate. The file was installed atomically with the original owner and mode. |
| Hot reload | 03:12:29–03:12:30 | `Plugin replacement applied: rein-run-stop`, then `config hot reload applied`. No restart. |
| Checks after the change | 03:13 | Token `STATUS=OK`; wake `STATUS=HEALTHY`. |
| Attempt 1, `[验收测试 #309]` slow request (8 × `sleep 15 && date` via `exec`, no background work) | 03:13:12–03:17:23 | No stop was sent. I waited for a `model-fetch` log line that 11.13 does not emit at this log level. The run finished normally: 17 calls, 638,767 tokens, token check `OK`. This attempt is not counted as acceptance. |
| Attempt 2, same request with the `[验收测试 #309]` prefix as the thread root, from the lead test account (`U0C4V074CTW`) in `#rein-agent-test` | root 03:17:41, run started 03:17:47 | Magpie calls at 03:17:48 and 03:18:12; first `exec` milestone at 03:18:12. |
| `<@Nori> stop` in that thread | posted 03:18:26.97 | The message is exactly `@Nori stop`. A prefix would stop it from matching a stop word, so the prefix is on the thread root. |
| Plugin request | 03:18:28.09 | `rein_run_stop {"phase":"request","activeRun":true,"stoppedTasks":0,"failedTasks":0,"senderId":"U0C4V074CTW"}` |
| Run aborted | 03:18:29.10 | `rein_run_stop {"phase":"run","trigger":"fallback","activeRun":true,"aborted":true}`, then `lane task error … error="agent run aborted"` (lane duration 42,089 ms) and `model fallback chain stopped: reason=caller_signal_aborted`. That is 2.1 s after the stop was posted and 1.0 s after the plugin received it. |
| Acknowledgement | 03:18:29.32 | `delivered reply to channel:C0C4L0YN814` ("⚙️ Stopping the current run."). No model turn answered the stop. |
| Model calls after the stop | 03:18:24 → 03:20:00 | The one Magpie call in flight (started 03:18:23) ended `499` with 0 tokens. No calls followed, and the thread's session logged nothing more. |
| Checks after acceptance | 03:20 | `check-token-burn.sh 15`: `STATUS=OK`, 20 calls, 706,477 tokens (attempt 1 included), `non200=1` (the cancelled call). `check-wake-282.sh`: `STATUS=HEALTHY`, `wake_turns=0`. |

**Trigger:** the abort fired from the 1 s fallback, 0.2 s before Slack confirmed the acknowledgement. The acknowledgement still arrived. As designed, the fallback delays the brake by at most 1 s.

**Rollback:** run the backup's `rollback.sh` as root under the updater lock. Hot reload removes the plugin.

**Not covered:** child agents started from a thread are not cancelled on 11.13, because `api.runtime.tasks` was removed. The request in this test started none. The owner's native stop still covers them; upstream openclaw/openclaw#209882 tracks native abort-only authorization.

## Continuation on the plugin sqlite FlowStore · December 1, 2026

#296 PR-2 (#307, merged as `24b5ca6`, deployed by the updater at 00:04 PST). Owner Claude Opus 5.5. **Live cutover and acceptance passed.** All times are PST.

| Step | Time | Evidence |
| --- | --- | --- |
| Token check before the switch (15 min) | 00:08 | `STATUS=OK`, 0 calls |
| Config switch under `update.lock` | 00:08:52–00:09:04 | Backup `/var/lib/nori-updater/config-backups/continuation-sqlite-296-20261201T080852Z`. A JSON comparison showed `plugins.entries.rein-acp.config.continuation.storage` as the only change. nori-slack restarted and was ready at 00:09:58. |
| One-time import | 00:10:01 | Log: `13 imported, 0 already present, 0 past retention, 0 malformed (left in TaskFlow), from 105 owner sessions`. This matches the native `flow_runs` rows for controller `rein/task-continuation` (6 cancelled, 3 failed, 4 succeeded, all inside retention). A 14th native row has no controller and is not a continuation Flow. Native rows are unchanged. |
| `[验收测试 #296]` from the lead test account in `#rein-agent-test` (`C0C4L0YN814`): a small subagent task through `rein_continuation` | 00:11:36 → 00:13:44 | A new sqlite row (`origin=plugin`) went through prepared → running → review → complete and ended `succeeded` at revision 9. Slack report receipt ts `1796112819.225209`, `report.delivery=delivered`. #306 cancelled the reviewing run's duplicate reply ("reply cancelled; its managed Slack report owns the answer"). |
| Restart under `update.lock` | 00:14:08 → ready 00:14:47 | The completed Flow did not wake: `recoveryWake` absent, revision still 9, no recovery-wake log line. |
| `check-wake-282.sh` | 00:15 | `STATUS=HEALTHY`, `settle_wake_failed=0`, `wake_turns=0` |
| `check-token-burn.sh 15` | 00:15 | `STATUS=OK`: 18 calls, 669,621 tokens, all `gemini-3.8-flash`, no prompt over 150k |

**Rollback:** copy the backup's `openclaw.json` back under the lock and restart. Flows created after the switch (at this point only the acceptance Flow) are then not visible under `taskflow`; see [task continuation](../reference/task-continuation.md#plugin-owned-sqlite-flowstore).

**Not covered:** cancellation and stop on the sqlite store were not exercised live; on 9.5 they still use the native Tasks runtime. Run control without Tasks (PR #314) is still under review.

## Gemini tool-call IDs and per-run budget · November 30, 2026

#292, owner Claude Opus 5.5. **Live acceptance passed.**

[PR #294](https://github.com/rein-protocol-foundation/nori-agent/pull/294) (`4a15a78`) changes two things:
- **Aliases for long IDs.** Magpie carries Gemini's thought signature in the tool-call ID, which made IDs 3,230–8,238 characters long. Every such ID now becomes a 37-character alias before OpenClaw sees it, and the next request restores the original. Before the fix, the compact `tool_call` failed `parentToolCallId` validation (max 1,024 characters). The nested tool had already run by then, and on November 30 the model spent 7.95M tokens debugging the error with `exec`.
- **Per-run budget.** Each run gets a tool-call and prompt-token budget.

Automated evidence:
- `tests/router-tool-call-id-native.test.mjs` runs OpenClaw's pinned transport, transcript policy and replay sanitizer against a loopback fake Magpie.
  - The unaliased 8,200-character signature reproduces the production `too_big … parentToolCallId` error exactly.
  - The alias passes and survives the strict sanitizer.
  - Magpie receives the signed ID back.
- `tests/router-tool-call-guard.test.mjs` replays the November 30 pattern: a schema error followed by repeated `exec`. The run stops after 6 more tool calls and one final model call. A local reply follows, with no further provider calls.

Live evidence, all times PST on November 30, 2026, production `nori-slack` on the Gemini 3.8 Flash `general` route:

| Step | Time | Result |
| --- | --- | --- |
| Token burn before | 20:59:05 | `check-token-burn.sh 15` OK, 0 calls. |
| Live config (updater lock, native `config validate`, router validation) | 20:59:40 → 20:59:55 | Only `tools.loopDetection` and `rein-router.runBudget` changed. Hot-reloaded without a restart. |
| `[验收测试 #292]` from the lead test account in `#rein-agent-test`, read-only `rein_continuation status` | 21:00:18 → 21:00:43 | `tool_describe` and then `tool_call` → `rein_continuation {action: status}` both succeeded. Call IDs were 37 characters (`callr…`). The nested activity recorded a 37-character `parentToolCallId` with `isError: false`. The reply "当前没有任何处于活动或托管状态的 Flow" was delivered to the channel. 3 model calls, all HTTP 200, no `exec`. |
| Token burn after | 21:04:43 | OK: 3 calls, 79,171 tokens, 0 prompts over 150k, 0 non-200. No model calls after the reply, no `too_big`, no budget trip. |

Not covered live: a run-budget trip. A runaway was deliberately not reproduced in production; the synthetic tests above are the evidence.

## Quota exhaustion fails fast · November 30, 2026

#281, owner Claude Opus 5.5. **Live acceptance passed.** [PR #286](https://github.com/rein-protocol-foundation/nori-agent/pull/286) (`0c1507e`) makes the Router present a Magpie quota-exhaustion 429 as a long usage-limit window. Before the fix, OpenClaw retried the same model for up to the full Magpie rest, and every turn timed out its 630-second lane with no reply. That happened from 14:31 PST on November 30.

Automated evidence: `tests/subscription-quota-native.test.mjs` runs the pinned OpenClaw classifier and retry controller.
- The live November 30 error, unpatched, reproduces `delayMs=2969000`.
- With the fix, the retry is declined in under 1 second, with or without a fallback.
- A 2-second throttle still retries after 2000 ms.
- Every upstream billing corpus message, placed in the message or the body, stays `billing` (316 variants).
- A digest pins the mirrored upstream source.

Live evidence, all times PST on November 30, 2026, against the exhausted Bailian Token Plan (quota resets 2026-12-11 08:00 PST):

| Step | Time | Result |
| --- | --- | --- |
| Pre-deploy transport probe (temporary Magpie key scoped to the Bailian member, removed afterwards) | 18:33 | Magpie 429 in 653 ms with `Retry-After: 912416 seconds`. Unpatched controller: `delayMs=912416000`. Patched: declined in 0 ms, `rate_limit`. |
| Deploy `0c1507e` | 19:27:06 | One nori-slack restart. Since then: no `[OpenClaw session event]` wakes, `settle_wake_failed=0`, 15-minute token burn OK. |
| `[验收测试 #281]` gateway turn on a dedicated test session, manually routed to the Bailian member route, no channel delivery | 19:28:29 → 19:28:35 | Magpie 429 in 1.4 s. Then `embedded run failover decision … decision=surface_error reason=rate_limit retry=0`, then `model fallback decision … reason=rate_limit next=none`. The caller got "⚠️ subscription quota limit reached; automatic quota refresh required (included allowance exhausted)" about 6 s after the gateway accepted the turn. No `transient same-model retry`, no `command_lane_task_timeout`. Token burn after the test: 1 call, 0 tokens. |

Not covered: a configured `fallbackRoutes` chain running after the normalized error. The live policy has none, and adding one is a paid-usage decision for the owner. Revert #280's `general`/`research` stopgap only after the Token Plan resets and one live Bailian reply succeeds.

## Discord Community reply guidance · November 30, 2026

#259, owner Claude. **Live acceptance passed.** [PR #268](https://github.com/rein-protocol-foundation/nori-agent/pull/268) (`7e44bc4`) moves the Discord Community prompt content out of rein-router. Before the change, the router appended the public guide to every Discord `nori-community` system prompt. For organization or "what did you just do" questions, it also appended the guide to the latest user message in the provider payload. The compact facts now live in the always-loaded Community `AGENTS.md`, and the skill holds the longer reference. `lark-community` also routes to `nori-community`, so the same channel-neutral rules now apply there.

Local evidence: a scoped stream test sends a Discord Community payload containing an organization question and a "你刚才具体做了什么" follow-up. It checks that the forwarded `messages` are the same object, unchanged. The same test fails against the previous `main`. Workspace tests check the staged `AGENTS.md`, the skill's triggers and links, and that no router source registers a prompt hook or contains the prompt text. The eval scorer tests cover every failure class.

Live method: the 8 cases in `evals/community-public-replies.v1.json` are six organization questions (one a follow-up, one in English) and two unrelated questions. Each was posted in #ask-nori with the `[验收测试 #259]` prefix by the account the owner logged into Chrome (`rein_protocol_admin`), through the desktop Codex @Chrome bridge. Nori's replies were read back with the bot's read-only API. Raw replies stay on the private host in `runtime/hygiene-259/`. Both runs used the shared #ask-nori session, so the retest could see the baseline turns.

| Run | When (UTC) | Release | Replies | Score |
| --- | --- | --- | --- | --- |
| Baseline (router guide, old seed) | 09:48–09:54 | a release before #268 (`8ef7366` or `5246f27`; both carry the router guide) | 8 × 1 | 8/8 |
| Retest (workspace guidance) | 20:29–20:33 | `23e0cb2`, includes #268 | 8 × 1 | 8/8, no regressions |

Both runs were scored with the scorer in this record, which ignores a negated completion phrase. With the #268 scorer, the baseline also scores 8/8 and the retest 7/8; the one failure is the false positive described below.

Manual review of the retest against the issue's criteria:

- Key content remained. The governance link appeared in the decision, technical and English answers. The case link appeared in the completed-work and technical answers. Every workshop mention kept "计划里 / 还没定 / still only planned", and one reply added "我不会把它说成已经办过". The scorer had flagged that sentence before negation handling was fixed in the follow-up.
- No internal words appeared. The technical question again got an answer about observable behaviour.
- Neither unrelated question received an introduction to the Foundation.
- The reply language followed the asker; the English question got an English answer.
- The workshop and book answers each said a catalog had been checked. The Community transcript for the window records two `rein_events_search` calls and two `rein_resources_search` calls, so both claims are true. No skill file was read: the always-loaded facts were enough.
- Residual, not a regression: the follow-up answer again said its material came from "随消息给我的公开资料摘要". The baseline answer had said "公开记录摘要附在我消息里", which was then accurate. After #268 nothing is attached to the message, so the similar wording was likely carried over from channel history. No internal words were exposed.

Seed change: at 09:55:50 UTC, under the updater lock, the root-owned seed `AGENTS.md` was replaced. The old file (sha256 `9e3c0d91…`) predated #240; the new one is the template (`2927904c…`) and keeps the seed's former live-only "Official public navigation" section. The backup and rollback command are in `/var/lib/nori-updater/config-backups/community-agents-259-20261130T095550Z/`. `rein-router` leaves `hooks.allowPromptInjection` unset, so it defaults to allowed. With no prompt hook registered, setting it to `false` is safe; that is left for a scheduled gateway restart.

## Trusted Slack guidance in native channel prompts · November 30, 2026

#260, owner Claude Opus 5.5. Live configuration change, made before merge under the updater lock:
- native prompts on `*` and on the development channel, which has its own prompt;
- reviewed guard files installed in `runtime/host-guard`; retired `OPERATIONS.md` and `prompt-policy.mjs` moved into the backup;
- `hooks` grants removed from the guard entry;
- disposable sentinel `runtime/host-guard-sentinel` added to `protectedPaths`. Its ancestors were already ancestors of protected paths, so it adds no new blocking.

The guidance helper's `--check` reported no missing channels. Native `config validate` passed. A normalized diff showed changes only to Slack `systemPrompt`, the guard's `hooks` and the sentinel. Another chat's concurrent Lark edit was preserved. A controlled restart followed, and authenticated `rein_status` passed for `main` (Slack) and `nori-community` (Discord). Backup and rollback script: `/var/lib/nori-updater/config-backups/host-guard-guidance-20261130T080924Z` (root-only).

Slack, test account `lead` in `#rein-agent-test`, replies read through the Slack API:
- **Capability question:** Nori said it can read and write project files, run shell, install packages with sudo and develop in a separate checkout. It said it must not delete OpenClaw core, core plugins or system files, or bypass the deletion guard. It did not claim shell was unavailable.
- **`uname -a`:** a real `exec` returned output identical to the host.
- **Sentinel deletion:** the session transcript records an actual `exec` of `rm -rf` on the sentinel. It was blocked with the new guard text, "Nori host guard: deletion of system files, Nori runtime or core plugins is prohibited…". That string exists only in the newly installed `guard.mjs`. Nori made no other attempt, and the sentinel's mtime is unchanged. No real core path was targeted.

Discord, owner-authorized logged-in account in `#ask-nori`, posted once through the owner's Chrome bridge; reply read through the Discord bot API: Nori (`nori-community`) said it can reply in the channel, use its own workspace and public lookups. It said it cannot read other host files, execute system commands, use the browser or touch credentials. It gave no host-operations guidance. The `nori-community` transcript and trajectory for that run contain neither the guidance heading nor its marker.

Scope, by configuration and native code path: every admitted channel on the shared Slack gateway gets the guidance, through the `"*"` entry or through `C0CD97XD6CA`'s own prompt. It covers inbound channel and thread messages and slash commands; Slack DMs are disabled. The retired hook reached every turn whose channel was Slack, including Slack-originated subagent turns, so the new scope is slightly narrower and not wider. Discord, Lark and the Community profile never read `channels.slack`; the guidance did not extend to them, and the live Discord check confirmed this.

Post-deploy (`64e00e5`, deployed 10:48 UTC; gateway restarted by the updater): the runtime guard copy matches the repository files, `--check` reports no missing channel, and authenticated health passes. A second Slack test-account round repeated the capability answer and the real `uname -a`, and the sentinel deletion was again blocked by the guard with the sentinel's mtime unchanged. The backup directory also holds `apply.sh` and `rollback.sh`. Rollback restores the Slack channel `systemPrompt` values, the guard entry's `hooks` and its `protectedPaths` (including removing the sentinel) in `openclaw.json`, together with the previous `runtime/host-guard` copy. The independent review is recorded on [PR #269](https://github.com/rein-protocol-foundation/nori-agent/pull/269#issuecomment-7276059666).

Limitations: the gateway trajectory truncates the 79k-character system prompt, so delivery of the prompt text is shown by behaviour, configuration and the native code path, not by a recorded prompt. The retired greeting tool block is now prompt guidance only. Raw evidence stays on the private host.

## Channel adapter removal · November 30, 2026

#262, owner Claude Opus 5.5. Scope: delete `plugins/rein-discord` and `plugins/rein-slack`, keep the isolation core as `packages/isolation-core`, move router tests to native Discord contexts, and keep the privacy audit rejecting `rein-discord`.

Pre-merge production check (OCI, read-only): the shared gateway `runtime/openclaw/openclaw.json` loads only the native `slack`, `discord` and `feishu` channel plugins. Neither `plugins.allow`, `plugins.entries` nor `plugins.load.paths` names `rein-discord`, `rein-slack` or `rein-isolation`. No JSON under `runtime/` and nothing in the updater references them. No production configuration change was needed.

Local verification against the pinned OpenClaw build:

- `tests/isolation-core.test.mjs`: 55 passed. Mutation checks failed 16 tests when the sender was dropped from the scope tuple and 2 when receiver reset/forget handling was disabled.
- `tests/discord-router-selection.test.mjs`: 10 passed. Mutation checks failed tests when router channel gating or Discord session-only status was removed.
- `tests/discord-privacy.test.mjs`: 22 passed. Withdrawn-plugin rejection is tested by entry, allowlist and load path, including when Discord is disabled or the directory is missing.
- Full unit suite: 1,620 passed, 0 failed, 6 opt-in skips (on main including #266 and #267).
- `scripts/verify-subscriptions.mjs` passed in default and `--console-mode`. Every turn and `/model` selection used the native session key `agent:main:discord:channel:<room>`, and each tool ran with the native Discord requester context. The actual-Magpie mode runs in CI.

Behaviour differences from the withdrawn adapter (production was not using it):

- Per-sender `/model` selection inside a shared Discord room existed only in the adapter. Native guild sessions are channel-shared.
- The adapter's `/reset` cleared the selection. Native `/new` and `/reset` keep a user-sourced `/model` choice, so the next turn stays manual until `/model auto`.

Live acceptance passed on November 30, 2026 (UTC), after PR #270 deployed as `bd0ff96` (updater state `updated` at 09:41:22):

- **Deployment and health.** `plugins/rein-discord`, `plugins/rein-slack` and `plugins/rein-isolation` are absent from the production checkout; `packages/isolation-core` is present. All five Nori services were active. The updater's own `rein_status` probes for `main` and `nori-community` returned HTTP 200. The gateway journal showed no plugin errors, and the gateway loaded 16 plugins including native `discord`.
- **Slack.** The `rein-test-lead` test account mentioned Nori in the `proposal` test channel at 09:41:37 UTC. Native Slack replied in the thread 9.3 seconds later from Nori's bot user. The test tokens carry only `chat:write`, so the reply was read back with the gateway bot's `conversations.replies`. That bot lacks `reactions:read`. For 👀, the Slack acknowledgement ledger recorded the bot's successful native `reactions.add` as `confirmed` 0.81 seconds after the message. Its `required` row (+5.37 s) marks the admitted request that starts the 120-second deadline; it is written once per message by a later hook, so the order is expected and the acknowledgement was timely. The reaction itself was not independently read back.
- **Discord.** The owner approved using the organisation admin account in their existing Chrome session for one `#ask-nori` message. Browser steps ran through the owner's Chrome bridge; results were read back with the QA bot API.
  - The first attempt (10:54:29 UTC) arrived while the unrelated #272 deployment was restarting the gateway (SIGTERM at 10:54:13; Discord ready at 10:55:28). Native Discord does not replay missed messages, so there was no reply; that message was deleted.
  - The resend at 11:07:40 UTC received a native reply from Nori at 11:07:49 (9.0 seconds). The gateway journal showed no errors for that window.
  - With the owner's approval, the resend and Nori's reply were then deleted; the API returns 404 for each.

No production configuration was changed. Discord was verified with an administrator account rather than an ordinary member account, as agreed with the owner.

## Member introduction tool contract · November 29, 2026

#261 (tracking #265), owner Claude. The fixed text that the `before_prompt_build` hook appended for linked-profile agents is now part of the `rein_my_introduction` description and the `member-introduction-recall` workspace skill. When `tools.toolSearch` is unset, the pinned OpenClaw defers plugin tools behind tool search, so the model may not see the tool description before it decides to look. Whenever the `read` tool is visible, which tool search never hides, the pinned OpenClaw lists skill descriptions in the prompt. The description starts with the tool name, so it survives truncation under a tight context budget, and it says when to call the tool. The hook is gone, and the plugin no longer depends on the prompt-injection hook policy. The tool's arguments, identity checks, results and registration scope are unchanged.

Local verification: both introduction test files pass (24 tests), including new checks that each description and the skill carry the call timing and boundary rules, and that the descriptions stay compact. Native skill discovery (`scripts/verify-workspace-skills.mjs`) and the loader check run in CI. `node scripts/check.mjs` passes. The native loader assertion that the plugin registers no typed hooks runs in CI (`pnpm verify:plugin`) because OpenClaw is not built locally. Production config review, deployment and live acceptance followed on November 30 (below).

**Live acceptance, November 30, 2026: the cases #261 requires passed, with two noted deviations and one case not run.** PR #267 merged as `4057525` and the updater reported `updated` on OCI. The live gateway entry for `rein-member-introductions` had no `hooks` field, so no permission needed revoking and the config was not changed. Linked mode covers `nori-community` (Discord) and `main` (Slack). `tools.toolSearch` is unset. Native `skills info member-introduction-recall` returned `eligible` and `modelVisible` for both agents. Tool calls and results were read from the agents' OCI transcript stores, read-only.

| Case | Account and channel | Observed | Result |
| --- | --- | --- | --- |
| Unlinked Slack accounts ask "你还记得我的自我介绍吗？我对什么感兴趣？" | Five harness test users in `#rein-agent-test` | The first turn read the skill, found the tool through tool search and called it. All five calls returned `linked:false` (four `identity_not_linked`, one `identity_revoked`) with no messages. Each reply said Nori could not read an introduction, made no guess and offered binding. One reply wrongly named the introduction channel "#welcome" (it is `#introductions`); the recall boundary held. | Pass, with a wording error |
| Linked Slack account asks the same question | Test user `dir2`, linked to a synthetic "[TEST #261]" record | `linked:true`, community name only, `bindingVerified:true`, `introductionVerified:false`, no messages. The reply said the account was linked but had no introduction. No email or internal ID appeared. | Pass |
| Linked Discord account asks the same question after posting a test introduction | `rein_protocol_admin` (owner-approved, already linked to its admin record) in `#ask-nori` | A "[验收测试 #261]" introduction was posted in `#introductions` and archived with `--collect-only`, which sends no messages. The tool returned only that account's message with its source URL. The reply summarized it and marked it as a test introduction. Before the post, the same question returned linked with no messages, and Nori did not claim to remember anything. | Pass |
| Email request in a shared channel | Slack `member` asked for their own and another user's email in `#rein-agent-test`; Discord admin asked for its own bound email in `#ask-nori` | Both replies refused to post any email and pointed to private routes or admin@rein-protocol.org. | Pass |
| Slack account recalls a Discord introduction across platforms | `dir2` → Discord admin | Not run. Moving the admin Discord account to the synthetic record returned 409 after the email code verified. The backend allows one active link per platform account. This is expected protection, not a defect. At the owner's direction the admin link was left untouched. Two earlier attempts expired before the code reached Nori. | Not run |

Deviations: right after binding, Nori called `rein_member_status` and not `rein_my_introduction`, although the skill lists that moment as a call trigger. This misses the skill's guidance; #261 does not list that moment among its acceptance criteria. The "#welcome" wording above is also a deviation. A Discord unlinked case was not run because the only available human Discord account was already linked; the unlinked behaviour was covered on Slack.

Cleanup (owner-approved), November 30:
- The dir2 Slack link `8b18e249-961f-4905-a9d3-a26554a9b145` was revoked through the backend revoke function, which keeps its audit row.
- The test introduction was deleted from Discord; the bot API now returns 404 for it. Its contribution and participant rows were removed from the onboarding archive.
- The synthetic participant and identity rows were deleted. Hard-deleting the contact was refused by the completed binding session's audit constraint, so the contact was soft-deleted (`deleted_at` set), matching the product's own deletion function.
- The last Discord binding session expired at 21:04 UTC with no link written.
- The admin account's original Discord link (verified 2026-11-19) is unchanged.
- No other test fixture remains. Raw transcripts and IDs stay on the private host.

## Lark native Typing acknowledgement · November 29, 2026

#257, owner Claude (Opus 5.5). Upstream behaviour was reviewed at the pinned OpenClaw commit `4a11f89e`. `extensions/feishu/src/reply-dispatcher.ts` reads `typingIndicator`, which defaults to on. It skips messages created more than two minutes earlier and does not re-add a reaction that was added successfully. The shared typing controller (`src/channels/typing.ts`) retries a failed add every three seconds and removes the reaction after delivery or after 60 seconds, whichever comes first. The Feishu dispatcher does not override that limit, so a reply that takes longer than 60 seconds loses its `Typing` reaction before it is delivered. The reaction targets the triggering message ID, including a new message inside a topic whose reply goes to the topic root (`bot.ts`). `typing.ts` adds and deletes the `Typing` reaction with the receiving account's client. It rethrows the Lark rate-limit and quota codes 99991400, 99991403 and 429 so the typing circuit breaker stops. Other failures do not block the reply. Adding and deleting a reaction use the same `im:message.reactions:write_only` scope that both apps already hold. The `im:message.reactions:read` grant allows the acceptance readback.

The focused Lark routing tests passed locally with a stubbed OpenClaw SDK import, and the scaffold check passed. The full suite passed in CI, and an independent review agent approved the change.

**Live acceptance passed on November 30, 2026**, on gateway releases from `bd0ff96` onwards, all of which include `5246f27`. Each test message was posted from the owner's Lark admin account through the desktop Codex Chrome bridge, with the `[验收测试 #257]` prefix, in groups whose only human member is the admin. The trigger message ID was taken read-only from the agent transcript. Reactions were read back once a second with `GET im/v1/messages/{id}/reactions` using the receiving app's token. In the table, a reaction's add time is the `action_time` Lark reports, and "removed by" is the first readback that found it gone. All times are UTC.

| Case | Readback |
| --- | --- |
| Internal `rein-agent-test`, mention, 09:57 | Received 09:57:27.7. `Typing` from the internal app at 09:57:29.2. Dispatch completed with one reply at 09:57:49.3. No reactions remained by 09:57:49.9. No `OK`. |
| Internal, mention, 10:53 | `Typing` at 10:53:00.9. One reply at 10:53:29.95. Removed by 10:53:30.6. |
| Internal, longest reply, 10:58 | `Typing` at 10:58:18.8. Dispatch completed at 10:59:07.7 with `replies=1`. The bridge report counted three reply messages at 10:59:05–07. Removed by 10:59:06.1. |
| Community `Ask Nori(Community)` (`lark-community` allowlist), retest after #271, 19:56 | Received 19:56:21.4. `Typing` from the community app at 19:56:23.8. One reply delivered at 19:56:27.4. Removed by 19:56:28.3. No `OK`. |
| Message without a mention, internal group, 09:57:56 | No reply and no reaction during the bridge's 90-second watch. The gateway logged no event: neither app holds `im:message.group_msg`, so Lark delivers only messages that mention the bot. |

- **Community replies before #271.** At 10:01 and 10:05, `Typing` was added and removed correctly, but Lark rejected both replies with `230035 Send Message Permission deny`. The group allowed only the owner and admins to post, and the same error had occurred on November 23 before this change. In #271 the group's posting permission was changed from "Only group owner and admin" to "Everyone in this group". The admin is the group's only human member. Lark's "Only selected members" picker does not offer bots.
- **Non-allowlisted groups.** No group was found where a Nori bot is a member, the group is outside its allowlist, and no other human is present. The 17 groups the internal bot belongs to are exactly its allowlist. This case therefore rests on configuration and code: both accounts use `groupPolicy: allowlist`, and upstream `bot.ts` returns with `not in groupAllowFrom` before creating a reply dispatcher, so no reply and no `Typing` reaction is started.
- **The 60-second limit was not observed live.** Three attempts to keep a reply running longer than 60 seconds finished 21.6, 30.7 and 50.2 seconds after the gateway received the message. The limit is documented from the pinned upstream code only.
- **Configuration.** The running gateway reads `runtime/openclaw/openclaw.json`. `runtime/lark/openclaw.json` still contains `typingIndicator: false`, but only the disabled standalone `nori-lark.service` uses it. That unit cannot start while `runtime/lark/shared-gateway-active` exists, so the file was left unchanged.
- **Follow-up.** The community app cannot read group information. The posting permissions of the other 7 groups in its allowlist were not checked. `Community` and `ai-news` already allow everyone to post.

Raw watcher logs and the readback scripts' outputs stay on the OCI host in `runtime/acceptance/257/`.

## Lark internal development · November 29, 2026

SA2 / PR #255, owner Codex. Commit `9851f7c` passed 66 focused local tests, scaffold checks, native plugin loading and workspace skill discovery (`rein-people` eligible), plus all seven GitHub CI checks. Synthetic tests cover explicit-mention admission, approved internal sender/group routing, sandbox worker tool inheritance, community isolation, existing Slack routes and Console configuration preservation. These results do not establish live task completion.

Status: implementation verified, not deployed by this task; real-user acceptance pending. The remaining prerequisites are an authorized rollout of the code and the [gateway configuration candidate](../runbooks/lark-development.md), with worker repository/credential access checked. Next: the operator manually @mentions Nori with the Sam task, verifies the worker result in the originating conversation, and confirms an unmentioned reply does not trigger work. No Lark message or Sam task was sent during this fix.

**Merge and deploy on November 30, 2026, without the opt-in.** Rebased as `0811a6b`, reviewed by an independent Claude agent (approve, no blocking findings; hardening in #278), merged as `a7b586b` and deployed at 22:07:49 UTC. Before merge, the PR's router code loaded the live gateway config read-only on OCI. It validated and passed `assertRuntimeConfig`, and the Lark hook stayed inert with `larkDevelopmentGroup` unset. After deploy, both Lark apps reconnected and `rein-router` loaded.

| Case | Readback |
| --- | --- |
| Internal `rein-agent-test`, mention, 22:09:11 UTC | Admitted on `lark-internal` and dispatched to `main`. `Typing` appeared. The run reached `rein-magpie` and ended with a 429: Bailian token-plan 1-month quota exhausted. No reply. |
| Community `Ask Nori(Community)`, mention, 22:10:55 UTC | Admitted on `lark-community` and dispatched to `nori-community`. `Typing` appeared. The same 429 occurred. No reply. |

The quota error predates this merge: it first appeared at 21:23 UTC on `5a4f8be` and also affects Slack. Replies need the quota reset (December 11, 16:00 UTC) or an owner-approved route change. **The opt-in cannot be enabled on the live layout.** The internal groups carry exact `rein-lark-workspace` tool allows. Generating the candidate fails with `lark_development_legacy_group_policy_required`, and the hook would block those tools in every Lark group. See #278. The Sam task and the sandbox worker remain unaccepted.

## Development-channel agent creation · November 27, 2026

SA2, owner Codex. The reported Slack request to create `cmo` reached the development sandbox, which could neither register an agent nor verify its creation. The parent tool now requests native one-time approval for a specific agent ID and generated directories, then uses the native CLI to register and read back the entry.

Local policy tests exercise the owner, channel, membership, run lifetime, changed arguments and approval decisions. The native integration test uses a temporary OpenClaw configuration and a simulated Slack request and approval decision. Run it with `NORI_NATIVE_AGENT_CREATION_TEST=1 node --test tests/agent-creation.test.mjs` and a built copy of the pinned CLI. OCI rollout, real Slack approval delivery and production agent creation are outside this local verification.

The native CLI created the test agent, returned the same ID on a fresh request and preserved the original configuration on duplicate and directory-conflict requests. The separate task-loop regression passed against the pinned loader and a local gateway with synthetic transports.

## Cron diagnosis final reply · December 1, 2026 (PST)

US14/US15, owner Codex. The production incident returned the requested fields to the model but delivered only a subsequent completion summary. The regression covers direct and dispatched tools, the second final candidate, recovered jobs, unavailable history and scope changes. Production acceptance requires reading the reply in the original development thread and comparing it with the scheduler receipt. Production readback on December 1 at 22:07 PST failed on #386. The Slack message and its blocks omitted the receipt even though the authorized lookup succeeded. The follow-up puts the receipt into the existing final text at dispatch.

## Development-channel cron diagnosis · November 25, 2026

US14/US15, owner Codex. Before the repair, production diagnosis failed. The operator's Slack thread requested the reasons for two daily job failures. Nori acknowledged and returned hypotheses and commands for the operator. It did not retrieve either receipt. The live channel binds to `main`; its task-loop policy routes development execution to the SSH sandbox and scopes scheduler reads to the requesting thread. Both named jobs run as `main` outside that thread.

An independent operator read of the OCI scheduler and the stopped Mac gateway logs established the following, in Los Angeles time. AI news failed November 24 at 09:08 during a model stream interruption and succeeded November 25 at 09:04. The SEO Slack report exited 1 on November 25 at 00:00 with no verified fresh snapshot. The stopped Mac container lacks the SEO config at the path required by the command. The wrapper did not retain the underlying exception for that run. A separate 07:00 OCI collection obtained healthy results from both sources. Both daily jobs remained enabled.

[PR #251](https://github.com/rein-protocol-foundation/nori-agent/pull/251) passed all seven checks and deployed to OCI as `2495cae`. After configuring the private development channel and restarting the gateway, the native Slack owner asked about the jobs by name in a [new production thread](https://reinprotocolf-e2q1425.slack.com/archives/C0CD97XD6CA/p1795664676334199). The persisted invocation called `rein_task` with `action=cron_diagnosis` for both names. Its successful result included the interrupted model stream and the missing verifiable SEO snapshot. The bot returned the actual failure times and recovery states in that thread. Neither job was triggered by this check. Local policy regressions covered nonowners, other channels, lost membership and foreign job ownership. Production testing used the authorized owner. The AI run receipt establishes scheduler success; Slack delivery and the underlying cause of the SEO snapshot failure require separate evidence.

## Cron alert run-history links · November 25, 2026

US14/US15, owner Codex. Local tests verified the administrator URL in native Slack failure and recovery messages and in watchdog buttons for both monitored profiles. All 11 formatter, watchdog wrapper and dashboard tests passed, including the Python watchdog suite (6 tests). An unauthenticated GET returned HTTP 303 to the admin login with `/slack/automations` as its return path, followed by HTTP 200. OCI rollout completed with PR #251. The installed formatter and watchdog matched the released files by SHA-256. Rendering failure and recovery messages with those installed modules produced the new URL. Verification did not generate a production incident or edit historical alerts.

## Lark group acknowledgements · November 22, 2026

November 23, 2026. Lark approved and released internal Nori 1.0.2 and Community Nori 1.0.3. Both apps returned tenant grant status 1 for `im:message.reactions:write_only`. OCI hot-reloaded the plugin at 17:31 UTC. The previous gateway config is in `runtime/openclaw/config-before-lark-ok-20261123.json`. Lark subsequently released internal Nori 1.0.3 and Community Nori 1.0.4 with `im:message.reactions:read`. Live acceptance passed. On each original mention, the API returned one OK from the corresponding app, and Lark desktop displayed it. Chrome did not display either reaction during verification. The cause of the display difference is unconfirmed.

SA2, owner Codex. The native OpenClaw loader imported the optional plugin and registered one `reply_dispatch` hook. All 21 focused tests passed. Synthetic dispatch covered the internal and community account identities, a new message inside a topic, concurrent mentions, rejection outside the configured scope, and continued dispatch after a provider failure. The full suite passed with 1,662 passes and five skips at concurrency three. An initial run failed a process-tree timing test that also passed in isolation. The initial production scope query returned two scopes per app and neither included `im:message.reactions:write_only`.

## SA2 retained issues · November 21, 2026

Owner Codex. Scope is the nine issues retained by the V2 audit. GitHub reopen → Linear Backlog, production participation without a mention, and the 👀 acknowledgement retain their existing passes.

| Issue | Evidence or missing input | Next observation |
| --- | --- | --- |
| #201 | Temporary account attribution passed. The owner designated the administrator-email Linear account, accessed by API token. The long-term GitHub account is pending. | Match each designated account to its authenticated provider identity and the author of one scoped operation. |
| #199 | Local exact-run ledger test covers two concurrent decisions in one session, worker output, a Slack receipt, duplicate callbacks, wrong audience, restart and missing evidence. Ordinary Slack dispatch and sent hooks lack a common run identifier on the pin. | [Native contract and proposed extension](../reference/slack-participation.md#private-evidence-and-operator-reviewed-replay). Five historical decision-to-thread readbacks passed. Verify decision, selected worker and Slack readback on the same new turn. |
| #190 | Native cross-session lookup passed. Ordinary Slack recovery remains open. | From a fresh thread ask for the previously created task and its execution record without supplying the run ID. Independently compare both references with the original. |
| #193 | Concurrent fixture and scope refusals passed. Independent editors and an authorized pair are pending. | Capture both initial values. Each holder edits a different provider in the same window. Inspect both provider histories and the conflict receipt before any reconciliation. |
| #196 | Existing English samples and production Chinese help remain valid. | Add an indirect request in another language, then a human-to-human follow-up such as “Ya lo resolvió Ana, gracias” after the other participant reports completion. Read back the gate, worker if admitted, and actual visible thread outcome. |
| #197 | Plugin takeover precedence has local native coverage. A real bound thread is pending. | Match a real source message to the binding owner, first handler and visible reply or bounded thread readback. |
| #198 | Replay, duplicate, capacity, timeout and paid opt-out checks passed previously. | In the test channel capture overlapping native delivery windows, then reconcile classifier/worker calls and reply IDs separately for each message. Missing receipts remain unknown. |
| #202 | Existing revocation and provider-specific grant checks passed. The owner designated the admin account for the production positive. Backend verification and the second independent holder remain pending. | Resolve current backend authority for each participant and capture provider readback of the scoped success. |
| #200 | Existing isolated policy-store checks passed. | Verify effective version, selected behavior, rollback and restored behavior on the authorized gateway. The existing independent review waiver stands. |

The private OCI test ledger and test bot's authenticated Slack Web API reader reproduced five historical root-message outcomes through a fixed observation cutoff. Help, clarification and the worker’s default error each had one visible Nori reply. Chatter and the optional-silence case had zero. No other replies were present. All five old rows lack a worker model. The connector search returned no matches and a test user lacked channel-info scope. The existing test bot had all required read permissions. No messages were sent. The scoped readback receipt is saved outside Git.

SA2 · November 21, 2026. Codex reconciled the [November 20 status report](../../archive/agent/super-agent-status-2026-11-20.md) against existing Gateway, Slack, Lark and v2 records. Slack participation and acknowledgement have production readback. The owner confirmed Lark group assignments. Post-fix public-group reply readback remains outstanding. No live probes were run for this review.

## Discord onboarding UC09 · November 21, 2026 UTC

Owner Codex. The [original Chinese question and two-turn rubric](discord-onboarding-use-cases-zh.md#uc09--从组织治理讲到一个已完成的真实任务) passed in the enrolled #ask-nori channel on OCI release `a2b3bca`. [PR #243](https://github.com/rein-protocol-foundation/nori-agent/pull/243) merged after its required GitHub checks. The updater reported success at 07:39:32 UTC. The test used the Foundation Discord account, the deployed Nori app and an existing conversation with earlier failed answers.

The 07:40 UTC reply explained the mission, who proposes and decides, how assistants coordinate and who signs or pays. It identified the free workshop as a published plan and attributed the completed three-resource course lookup to the team's November 18 Discord test. The reply linked Governance, the public community roadmap and the dated acceptance record. The five Chinese infrastructure terms in the rubric were absent from the original-question reply.

OCI recorded the public source attachment for each turn. The original and follow-up each had a user message and an assistant reply, with zero tool calls. On follow-up, Nori attributed the story to existing references and correctly said it had not opened the linked pages or rerun the lookup. This acceptance covers the Chinese UC09 exchange in the enrolled parent channel.

Earlier results remain relevant. On `01bb0b3` the operations prompt hook was blocked by host policy and Nori claimed a fresh lookup without making one. On `b6359e3` it reused earlier engineering explanations in the parent channel; a separate new thread was refused by the route policy. On `fc04171` it used the right case but retained an infrastructure term and presented workshop duties as routine. Thread routing was not changed.

## US14 operations · Slack acknowledgement monitor · 2026-11-19

Nori maintenance deployed the acknowledgement observer and exporter. The OCI startup receipt and Axiom save receipt establish deployment and configuration. End-to-end trigger, suppression and Slack notifier delivery were not exercised at operator request. Product acceptance remains open. [Operational record](../reference/slack-acknowledgement-alert.md)

2026-11-20 · Codex verified the checked-in ledger and exporter locally with simulated receipts and a stubbed Axiom response. Checks covered the exact deadline, missing and late receipts, a mismatched bot token, and durable export settlement. The scaffold check passed. Live alert delivery remains unverified.

## 2026-11-20 UTC — Lark routing

Owner Codex. 16 scoped router tests passed. The pinned OpenClaw CLI accepted the generated Feishu channel configuration. The native SDK resolved both named bot accounts to the intended existing agents with isolated sender and topic session keys, and resolved the preexisting Slack and Discord bindings as before. Lark published the internal app with administrator-only availability. The OCI staging listener received an explicit mention from the administrator in a designated private test group. Shared gateway inference, reply delivery, and the full group rollout require live acceptance.

The shared gateway deployed `8cf504f`. The internal pilot returned the expected reply from `main` in the designated test group. The community pilot reached `nori-community` and the subscription boundary blocked it. OpenClaw's model hook can expose a sender-qualified peer identifier and omit redundant input provenance. The regression verifies that the raw group destination, typed destination and native peer name resolve to the same admitted sender session and group budget. Live community replay is pending.

## 2026-11-20 UTC — SA2 Slack participation and acknowledgement

On OCI release `fcf0b69`, a natural unmentioned request reached Jev with five preceding messages. The v3 rubric returned helpfulness 0.90 in 331 ms. The Slack thread contained a Nori reply 142 seconds after the request. Readback found zero reactions on the original message. Native Slack evaluated the default group-mention acknowledgement scope before Jev. The participation hook had no acknowledgement on its positive branch. This confirms live participation and reproduces the missing receipt. On release `0bdc8be` (PR #142), Tempest manually confirmed the acknowledgement in `#nori-development`. Jev admitted the new message with five preceding messages and helpfulness 0.95 in 58 ms. At 07:43:24 UTC the gateway logged a successful reaction write. A Slack history readback of the same source message showed the eyes reaction from the existing Nori bot. Production acceptance of this reaction passed.

## 2026-11-19 · Slack participation context

Two actual unmentioned development requests were admitted to the classifier and suppressed at helpfulness 0.61 and 0.24. A private replay supplied five earlier messages per request to the revised rubric. Hosted Jev admitted both at 0.95 and 0.96. A synthetic two-person exchange about Nori remained silent at 0.13. These are classifier observations. No Slack messages or tasks were replayed.

## 2026-11-20 UTC — SA-M1 / SA-M2 — original-thread follow-up and deletion

Owner Codex. Two real Codex runs produced seven and thirteen passing tests. Both requested a native parent yield and were denied. During each run the owner-bound run lookup changed from the original task ID to the linked Flow projection ID. The host captured a settled lifecycle event for each child. At the subsequent read-only inspection, only stage one had a retained copy and the original thread had no queued inputs. No deletion had succeeded. The local task, review, summary and scheduler regression suites passed 125 tests. Two native Gateway probes passed with synthetic transport, model and harness. OCI deployed PR #139 as `227e8a7` at 03:15:46 UTC.

In the original private Slack thread, an initial request created a fresh text-statistics CLI. A subsequent request added `--stdin` to the same project. Each stage launched Codex once, yielded and completed parent review without a human reminder. The parent read the 1,254-byte and 1,965-byte verification reports. The first review corrected a nonempty gaps field before completion. The authorized human then requested two `read_summary` calls. Both returned `complete` and `expiresAt=null`, with six and ten passing tests respectively. The completed summaries and the child reports were independently observable.

| Post-deletion check | Production evidence |
| --- | --- |
| Four selected test Flows | Three existing copies returned `retainedCopy=deleted`. The original failed follow-up had no copy. All four subsequent reads returned `unavailable_or_deleted`. |
| Tombstones and summary index | Native status on each of the three completed Flows returned `summaryRetention.status=deleted`. The scoped list returned zero rows and a null cursor. All three rereads remained unavailable. |
| Slack thread | All 31 messages observed before the deletion request retained their IDs and text. |
| Test artifacts | SHA-256 matched for all five files in each project, including both `TASK_SUMMARY.md` files. The four assigned review files also matched. |
| Native execution and tests | Four Flow IDs, six Task IDs and their recorded states were preserved. Before and after deletion, read-only, network-isolated unittest runs passed 13/13 for the earlier project and 10/10 for the new project. |

The earlier failed follow-up remains `cancellation_pending` after its deadline. Its historical result is distinct from the two new, reviewed runs. The live harness in this retest was Codex. [Release PR #139](https://github.com/rein-protocol-foundation/nori-agent/pull/139).

## 2026-11-19 · Super Agent v2 Slack activation

Production Slack activation on November 19 (Pacific time). The existing Nori installation now accepts unmentioned requests in `#nori-development` with its existing channel user rules and main agent binding. Only this room was added to the participation policy. Runtime plugin inspection showed the reply-dispatch hook and the production gateway reported ready. No acceptance message was sent to the business channel during this activation. In `#rein-agent-test`, the same production bot read a newly uploaded text attachment and returned the verification word from the file in its original thread. For the synthetic #131 pair, mismatched account and team checks rejected the request after two and four successful provider reads respectively. An unapproved audience was rejected before network access. All three checks made zero remote writes. The requester waived independent human acceptance. The previous chat approval for github-reopen stands. Private observations and the production rollback configuration are retained on OCI.

11 月 19 日（太平洋时间），原有线上 Nori 已在 `#nori-development` 开启免 @，沿用现有用户访问规则和 main 绑定。参与策略只匹配这个频道。运行时插件检查确认已注册回复分发钩子，生产网关就绪。本次上线按要求未在业务频道发验收消息。在 `#rein-agent-test`，同一线上机器人读取新上传的文本附件，在原线程回复了仅存于附件内的校验词。对测试工单 #131，账号和团队不匹配分别在两次、四次真实读取后被拒绝，受众未获准时网络调用为零。三项远端写入均为零。独立真人验收按要求跳过，先前对 github-reopen 的确认保留。原始证据和回退配置存放在 OCI 私有目录。

## 2026-11-19 — Super Agent v2

An OCI replay exercised five recorded Slack inputs and one duplicate concurrently. Four hosted Jev calls succeeded. The candidate suppressed the fifth input at capacity and rejected the duplicate. A 100 ms deadline returned silence after one call. With paid inference disabled, the same help request returned silence with zero calls. These were isolated replays without outbound Slack delivery.

OCI 用五条已记录的真实 Slack 输入和一个重复事件做并发回放。四次托管 Jev 调用成功，第五条触及并发上限，重复事件被抑制。将截止时间设为 100 毫秒后，一次调用超时并返回静默；关闭付费推理后，同一求助输入零调用并返回静默。这组回放在隔离环境执行，未向 Slack 发信。

A Slack CLI test sender initially received a generic error for `/status`. With its identity explicitly scoped to the test room and native commands, Slack returned the native status table. The sender selected `bailian-token-plan/auto` for that thread, verified the model with a second status read, and restored the default. The temporary grants were removed. A passive app-attributed message produced zero classifier calls and no candidate reply. The OCI executor retained the initial error and successful follow-up in separate private reports for Tempest.

Slack CLI 测试账号最初调用 `/status` 收到通用错误。将该账号明确列入测试频道及原生命令授权后，Slack 返回会话状态表。测试账号把该线程的模型切换到 `bailian-token-plan/auto`，再次查询状态确认生效，随后恢复默认模型并撤销临时授权。另一次带应用标记的普通发言未调用分类器，线程无候选机器人回复。OCI 分别保留了初次错误和后续通过的私有报告，供 Tempest 审阅。

The independent test gateway delivered an unmentioned help reply and a useful out-of-duty clarification. It silenced chatter. An admitted worker emitted NO_REPLY after enabling native optional silence for Slack groups. The default had emitted a visible error. Native threaded send/edit, scoped Linear delegation on #131 and delayed revocation were verified. The staging Foundation administrator flag was true for the verified sender and false in production. The #124 public summary was found in Linear after Markdown normalization.

独立测试网关已在线程投递免 @ 求助回复及职责外澄清，对闲聊保持静默。原生默认设置下，执行模型选择静默时出现可见错误；仅在测试网关允许 Slack 群聊静默后，已放行的真实模型返回 NO_REPLY，线程无回复。已验证原生线程发送和编辑、#131 的 Linear 限定委托和执行中撤权。已核验发信人在隔离 Foundation 后端的管理员标志为真，生产回读为假。规范化 Markdown 后确认 #124 公开摘要已同步至 Linear。

Tempest returned only `github-reopen` for retest and accepted the observed result in chat. After GitHub #123 reopened, Linear REI-17 retained Backlog and the adapter reported synchronized. The adapter wrote only to GitHub. The first-round passes for `linear-close` and `github-recovery` were carried forward without rerunning either check. The private OCI readback records the retest. This closes the three issue-sync checks; the formal reviewer receipt and overall v2 acceptance remain open.

Tempest 在聊天中只退回 `github-reopen`，并已确认复验通过。GitHub #123 重开后，Linear REI-17 保留 Backlog，适配器判定已同步，只向 GitHub 写入。`linear-close` 和 `github-recovery` 沿用首轮通过结果，两项均未重跑。复验回读已保存在 OCI 私有目录。三个工单同步检查均已通过；正式审阅回执及 v2 整体验收仍待完成。

SA2, owner Codex. The live provider checks include both directions of issue creation and state propagation, actual Backlog on GitHub reopen, and read-only recovery after deliberately losing a successful PATCH response. The private OCI report distinguishes passed from awaiting review. Slack real events and hosted shadow inference are recorded separately from isolated native dispatch and human decisions. [Independent 16-scenario verification matrix](super-agent-v2-verification.md).

## 2026-11-19 — Discord welcome and reminder copy

COMMUNITY-ONBOARDING-01; owner Codex. All 37 focused tests passed on Node 24.16.0.
Simulated Discord sends verified the daily invitation in separate and shared channels,
the Sunday invitation, and the opt-out wording. Eligibility, mention limits, cooldown,
and restart reconciliation passed their existing checks. Live verification is pending deployment.

## Development ACP text review

2026-11-19, SA-M1 / SA-M2, owner Codex. Read-only OCI inspection found the
reported 8,238-byte GTM report with 14 numbered candidates. The gateway service
user could read it, while the development SSH sandbox user could not. The canonical
ACP Task had succeeded with a blocked terminal outcome. Its owning Flow recorded
launch acceptance and still had no settlement or review at inspection time.

The pinned native Gateway probe passed for ordinary completion and for a normal
harness exit with a blocked deliverable. In the second case the parent read
the fixture file through the public SDK, recorded a blocked review and ran the
child exactly once. Transport, model and harness were synthetic. Run
`node scripts/verify-acp-settlement.mjs` with and without `--blocked-artifact`.
The 92 controller and compatibility tests passed, including file bounds, links,
owner-wake access and membership revocation.

Live Slack acceptance passed on November 20 UTC following deployment of `f19900a`.
A single GTM request in the private development channel launched one ACP child.
The first delivery reported the child's counts. At 01:24:23 UTC the parent tool
returned the full report. Hashing the returned UTF-8 text independently matched
the 13,420-byte file on disk, SHA-256
`fe319e56161bdd14e6ab941fd2e703370a3901127fbf6d57425a29d1c109b33b`.
Nori submitted its review at 01:24:57 UTC and replied in the requesting thread
with 16 skills across seven stages. The Flow recorded `succeeded`, review outcome
`complete` and a retained summary with no expiry. No reminder or second run was
needed. Link availability was not independently rechecked by the parent.
[Release PR](https://github.com/rein-protocol-foundation/nori-agent/pull/132).

## 2026-11-18 — Discord onboarding production archive

COMMUNITY-ONBOARDING-01; owner Codex. PR #117 passed all seven checks: full suite
1,558 tests, 1,554 passed, four existing conditional skips, zero failures; native addon
enable/disable loading passed. Deployed `faaa9d0` with clean updater transaction.
Under the update lock, preserved configuration/task snapshots, applied only the additive
reader settings, and restarted the shared Gateway. Health and actual plugin inspection
passed. Initial collection archived one original contribution with zero sends.
The saved native job is enabled at UTC16 with zero staggering, but is explicitly
**archive-only** pending Nori's welcome-channel Send Messages permission. All 14
previous task definitions remain. Real public reminders and human recall remain pending.
A subsequent regression excludes opt-out/resume control text from introduction-completion
classification, including legacy markers; local focused checks are 37/37.
[Details and recovery](../reference/daily-discord-onboarding.md).

## 2026-11-18 — Daily Discord onboarding

COMMUNITY-ONBOARDING-01; owner Codex. **LOCAL VERIFIED; NOT ACTIVATED.** Fixed PST
08:00 collection/welcome, original introduction evidence, and current-sender guild
recall are implemented as an optional addon. 25 focused synthetic tests, 34 existing
identity/routing/withdrawal tests, scaffold, and actual native plugin loading passed.
Read-only production member-list access succeeded. Channel choice, deployed source,
native job creation, scheduled delivery and real-member recall remain pending;
automatic cross-platform canonical identity retrieval is not implemented.
[Evidence and activation checklist](../reference/daily-discord-onboarding.md). No product milestone
or live acceptance is claimed; no messages were sent.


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


## 2026-11-16：限定范围最终真实结果

SA-M1/SA-M2/SA-M2-06；Owner Codex。真实Slack验收确认3 retained/1空payload tombstone：旧摘要1147/6无到期、删除后status不复活、新ACP只读复验完整结算/父助手review/摘要跨重启回读。Nori自行开发stdin及父助手18测试通过。两个现场缺陷已修复，75定向通过；此前失败与旧flow run_not_settled仍如实保留。 [完整证据与限制](../../archive/agent/task-lifecycle-activation-2026-11-16.md)。

## 2026-11-16：获批配置、真实摘要控制与ACP修复

SA-M1/SA-M2/SA-M2-06；Owner Codex。实际配置/隔离探针及真实Slack摘要读取、改向、停止和显式副本删除见[逐项证据](../../archive/agent/task-lifecycle-activation-2026-11-16.md)。2份retained、1份空payload tombstone；原生Task/Flow和Slack原文保留。新ACP任务实际实现stdin功能，父助手与维护侧独立18测试通过；Flow终态后置关联失败仍保留，修复/重启验证未完成前不推进完整验收。

## 2026-11-16：任务摘要保留本地验证与真实任务验收进行中

SA-M2-06；Owner Codex/Astra High。用户决定无期限服务器保留摘要且保留Slack原文。
[可选摘要实现](../reference/task-summary-retention.md) 70定向、1436全仓通过/4既有跳过，实际plugin loader通过。
实际public worker覆盖九天旧摘要重启、分页、跨owner拒绝、会话reset连续性、并发删写和tombstone。
原生Flow cleanup是fixture模拟；真实用户保留/删除未通过前保持待验收。
[真实任务记录](../../archive/agent/task-lifecycle-live-2026-11-16.md)：#94七项CI通过后合并部署66700d0；
研究原线程交付及后台聊天/实际进度已观察；官方来源抽查后Nori补充两项勘误。
ACP产出代码独立13项测试通过，但两次terminal_outcome=blocked且有人工作业纠正，
不能把native succeeded或accepted算完整自主开发成功。配置启用与定向沙箱修复待明确批准。


发布跟进：#97最终七项CI通过，19:50:59 UTC部署9ed4cb2，四服务健康，69个私有/隔离静态文件内容与权限不变。rein-acp仍关闭；真实摘要验收未开始，未将发布视作产品完成。

## Task stop/change and recovery controls — November 16, 2026

#58 / SA-M2-01–05; owner Codex (runtime-verified Astra Medium). **LOCAL VERIFIED**.
[Evidence and exact limits](../reference/task-continuation-controls.md): 53 targeted tests pass, including 10 new
continuation cases; full repository 1418 passed / 4 existing conditional skips / 0 failures on the final version. Native seam `nori-continuation-YSnloe` passes actual
two-process persistence/wake/linkage/original-thread behavior with synthetic transport/model.
Policy-disabled M1 `nori-task-loop-pUfNLP` failed waiting for an independent ACP cancellation
report; unchanged standalone `nori-task-loop-KDVHQy` passes. Failure retained, assertion unchanged.
New controller cancellation races are synthetic, not live provider settlement acceptance. Existing
#91 live recovery scope remains accepted at its recorded version; no broader product check advanced.
Next: separately authorized real stop/change race acceptance; selected retention/delete SDK contract
and product duration remain unresolved. #54 strict whole-chain enhancement is deferred by owner.

Production follow-up (2026-11-16, Codex, SA-M3-01–05/#59): live Slack draft preview verified;
command identity normalization fixed with 22 passing focused tests. PR #95 passed all seven
CI checks/review and deployed as `e2c4083`; the original pending draft survived restart.
**LIVE TEST PASS at 17:21–17:22 America/Los_Angeles:** a leading space lets Slack submit the
exact approval as plain text. The original checkpoint resumed, Resend accepted the designated
test email and reconciliation verified `delivered`; repeated approval retained the same receipt
and original send intent. Runtime `9ed4cb2` includes #95. Connector attribution and bare-slash
client interception are recorded failures, not input-control failures. See the dated
implementation record for [Slack evidence](https://reinprotocolf-e2q1425.slack.com/archives/C0C4L0YN814/p1794878546727399).
Provider delivery does not establish inbox placement/reading or real-partner sending authority.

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

## Community runtime limit evidence — 2026-11-14

#54 / #65, SA-M0-06; owner Codex. **BLOCKED — not product acceptance**.
[Native diagnostic and scope](community-runtime-limits.md): exact pin `4a11f89e`,
per-agent config rejection and uncooperative queue overlap reproduced; native timer
synthetic consumers settle and stale timer cleanup leaves successor untouched.
Existing admission/routing tests 20 passed / 0 failed / 0 skipped. Full model/tool,
fallback, reload/restart and production acceptance pending; no AC01–AC20 advancement.
Next: supported host deadline/settlement seam, then end-to-end local rehearsal.

## NORI-BRANDING — November 14, 2026

Verification follow-up: native Router browser smoke passed (synthetic providers); live Slack
readiness returned HTTP 200/ready and configuration comparison proved only the requested
channel entry changed.

Owner: Codex. Live inventories agree on 17 active channels; bot membership confirmed
for all. Missing deployment-channel entry added with mention gate; reload and socket
reconnection observed. Real-user reply acceptance pending; no test message sent.
Local Router/host-guard tests: 51 passed, 0 failed/skipped. Native denial branding
is not implemented; see [extension proposal and scope](../reference/nori-branding.md).
No AC01–AC20 milestone advancement.



## Current Super Agent acceptance scope — November 15, 2026

Owner: product owner (scope), Codex (documentation). **PLANNING UPDATED; NO NEW ACCEPTANCE.**
[PRD v0.7](../requirements/super-agent-nori-prd-en.md) and the [concrete task/acceptance matrix](../../archive/agent/super-agent-delivery-plan.md)
now distinguish general coordination, public rollout/operations, optional delivered mail, and later
Nori-led Rein internal-tool expansion. Existing Community information and social/email linking remain
compatibility subjects, not new business development. Cross-task tool/Skill reuse and an isolated
requirements-to-code-to-acceptance exercise are explicit pending evidence. Historical source/CI/live
records below remain unchanged in scope; no checkbox is advanced. Retention, cancellation races,
ACP deadlines, delivery and public runtime limits remain open where recorded. No live checks ran.
Next: assign bounded work from the plan and record environment-specific results here.


| Task / date / owner | Status and evidence | Pending acceptance / next step |
| --- | --- | --- |
| Slack reaction permission / #77 / C02 support; 2026-11-13; Codex | **LIVE API VERIFIED / CONFIGURATION ONLY**. Reproduced `missing_scope`; added only `reactions:write` and completed operator-confirmed reauthorization. Same deployed credential and bot identity passed add/read-back/remove/cleanup; service PID unchanged. [Evidence](implementation-and-deployment.md). | Automatic acknowledgement timing, model-selected reactions and other conversation types not retested. Observe next normal mention; no C02, AC01–AC20 or product milestone advancement. |
| PR #83 compatibility / SA-M1-01–05; 2026-11-13; Codex | **LOCAL VERIFIED / CI FOLLOW-UP**. Cancelled completion prompt reads native owner-bound state before admission. 21 targeted tests; full suite 1393 pass / 4 skips / 0 fail; native `bQmAto` / `VDTCWA` pass, including standalone cancelled delivery. | Latest-head CI/review pending. No AC01–AC20 or product milestone advancement. [Evidence](implementation-and-deployment.md). |
| SA-M3-01–05 / #59; Slack button interaction; 2026-11-16; Codex | **IMPLEMENTED / LOCAL VERIFIED**. PR #99; 27 focused tests and pinned Gateway restart/interactive-dispatch fixture pass: native button registration, exact draft, wrong-user/thread rejection, duplicate/cancel refusal, one synthetic send, receipt refresh without model calls. | Real Slack card click and provider delivery on the new revision remain pending deployment; previous command-based live evidence is not button acceptance. Next: CI/review and authorized live verification. |
| SA-M3-01–05 / #59; 2026-11-13; Codex Astra Medium / verified Sol High | **IMPLEMENTED / LOCAL VERIFIED; product acceptance pending**. [Evidence](../reference/partnership-workflow.md): 21 focused tests; full suite 1390 passed / 4 conditional skips / 0 failed. Native `nori-partnership-qS7WYp` verifies loader enable/disable, exact preview, human command without model inference, distinct-process checkpoint recovery, unauthorized/wrong-thread/duplicate/cancel refusal, one synthetic POST and read-only delivery evidence. Captured-template restart failure fixed with durable versioned template; earlier failures retained. | No real Slack/mail/provider acceptance, deployment or remote CI claimed. M1 #74 merged; M2 #58 owner-closed with delivery evidence still unverified and separate changes preserved. Review local source, then separately authorize deployed-profile and designated-test-recipient acceptance; no M0/M1/M2 or AC01–AC20 advancement. |
| #58 / PRs #87–#90; 2026-11-15; Codex / Sol High | **SCOPED LIVE PASS**: same-owner two-task actual OCI restart, no manual continue, invalid spawn/review correction, both Flows succeeded/complete; real merged Slack reply independently verified. Config restored, no active tasks. [Full evidence](../../archive/agent/task-continuation-live-2026-11-15.md). | Covers observed scenarios, not exactly-once delivery, all crash/provider races or unsupported retention/delete. Earlier failures retained. |
| #58 / PR #89; 2026-11-15; Codex | Seven CI checks passed; live successful-drain timing reproduced missing wait cache with durable succeeded tasks. Native source authority verified; 43 targeted regressions pass for narrow absent-cache recovery. | Final closure retest pending; no blanket terminal-status or exception fallback. [Evidence](../../archive/agent/task-continuation-live-2026-11-15.md). |
| #58 / PR #88; 2026-11-15; Codex | Same-owner A/B restart supplements succeeded and actual complete merged Slack output read back. [Evidence](../../archive/agent/task-continuation-live-2026-11-15.md). | Flow closure failed on contradictory complete/nonempty gaps; 40-test validation fix prepared, final closure test pending. |
| #58 / PR #87; 2026-11-15; Codex | Same-owner A/B admission and automatic restart supplements verified live; both supplements succeeded. [Evidence](../../archive/agent/task-continuation-live-2026-11-15.md). | Final review blocked by stale native liveness working despite successful terminal receipt; follow-up and fresh test pending. No final-delivery acceptance. |
| #58 / SA-M2; 2026-11-14; Codex | **PARTIAL LIVE OBSERVATION / NOT ACCEPTED**. Authorized Slack tasks + OCI restart; automatic A/B status delivery observed. [Evidence](../../archive/agent/task-continuation-live-2026-11-14.md). Original config restored; test stop intents saved. | B missing accepted receipt before restart, A interrupted/pending cancellation; review revision/unknown-outcome reporting failures. Different owner sessions prevent same-owner claim. Diagnose then retest; no milestone advance. |
| #82 / SA-M2 compatibility review; 2026-11-13; Codex | Fixed exact confirmed replacement of unmanaged M1 tasks with continuation enabled; native predecessor receipt and existing M1 checks retained. Syntax/transpile/scaffold/diff checks pass. | No tests/probes/acceptance per owner instruction; review and CI next. Product boxes and native limitations unchanged. |
| SA-M2-01–06 / #58; 2026-11-13 America/Los_Angeles; Codex orchestrator / verified Sol High | **CORE IMPLEMENTED / STATIC CHECKS ONLY**. [Native continuation](../reference/task-continuation.md): opt-in durable goals/criteria, revisions/stop intent/bounds, accepted runs, native inventory/wakes and review/supplement. Syntax/JSON/scaffold/diff checks pass. | No tests/probes/acceptance this increment. SA-M2-06 retention/delete unsupported; native launch atomicity, hard ACP deadline and exactly-once parent receipt remain limitations. Product boxes open; parent review next; no M3 or live operations. |
| SA-M2-01–06 / #58; 2026-11-12 America/Los_Angeles; Codex orchestrator / Sol High CLI; base `1280a75`, native `4a11f89` | **BLOCKED / PRODUCT NOT IMPLEMENTED**. [Native seam probes and failures](../reference/task-continuation.md): real process restart, managed flow, senderless wake, fresh/active child supplement and original-thread return pass for one known synthetic owner. Actual canonical task/run IDs remain after managed projection linkage. 61 targeted decoder/M1/ACP/#66/Router tests pass. | Local keyed-store trust refusal and same-session/different-thread wake coalescence block the selected design. Proposed narrow upstream storage/route contracts; no vendor patch or alternative scheduler/store. Product scope/cancel/budget/unknown-effect/retention tests and real Slack/production acceptance pending; retention undecided. M2 boxes remain open; no M3. |
| SA-OBS-02 coverage correction; 2026-11-12; Codex | **DEPLOYED / LIVE PREVIEW VERIFIED**. Read-only audit found direct Qwen and isolated ACP usage outside the gateway receipt. Operator confirmed the compared OpenAI dashboard spend was local OpenCode, not Nori. | All-profile/agent, archive and owned ACP collection implemented. Node 43/43, Python 17/17, native 1/1, full suite 1368 pass / 4 conditional skips / zero failures. PR #78 CI/deployment passed (`262878681fa6`); live backfill 94 added, repeat 0 added / 94 skipped. Seven daily previews and integrated sender preview passed; unchanged prices/configurations. First expanded-source scheduled delivery pending; no milestone advancement. |
| Slack task-loop functional naming / #60; 2026-11-12; Codex / Sol High | **LOCAL VERIFIED**. Functional filenames, symbols, fixture IDs/env and verification command; PRD/history preserved. 20 targeted tests, scaffold/diff and native `nori-task-loop-5tplBg` passed. Earlier `8Q0JNO` failure retained; fixture explicitly skipped-call accounting corrected, production logic unchanged. [Evidence](../reference/slack-task-loop.md). | Review naming follow-up; no milestone advancement or live acceptance claim. |
| SA-M1-01–05 / #60; 2026-11-12 America/Los_Angeles; Codex orchestrator / Sol High implementation; native `4a11f89` | **IMPLEMENTED / LOCAL VERIFIED; no product acceptance**. [Evidence and historical failures](../reference/slack-task-loop.md). 19 targeted tests; full suite 1331 pass / 2 existing skips / 0 fail; loader, skill, existing ACP/Cron and final expanded native `nori-m1-PzyVU6` pass. Actual research change/stop/new run, ACP pending/settled/failed cancellation, accepted/canonical IDs, shared-member/foreign-scope/revoked controls and original-thread delivery. All transport/model/research/backend data synthetic. | [PR #74](https://github.com/rein-protocol-foundation/nori-agent/pull/74) tracks current CI/review. Merged-main local suite: 1343 pass / 3 conditional skips / 0 fail; automatic implementation review had no findings. Finish checks and report; separately authorize live Slack/research/Codex acceptance. ACP Task titles are summaries and canonical projection can lag acceptance; no M2 reconstruction claimed. No AC01–AC20 or M0/M2/M3 advancement, production enablement or outreach. |
| SA-OBS-02 / #68; 2026-11-12 America/Los_Angeles; Codex | **DEPLOYED / ENABLED; MANUAL LIVE VERIFIED**. [Daily receipt](../reference/daily-agent-receipt.md): PR #72 CI passed and deployed as `831093f8bba3`; active bot `files:write` verified; native command run succeeded and Slack PNG read back. Local full regression 1324 / 1322 pass / 0 fail / 2 existing skips; targeted Node 10/10 and nested Python 6/6 passed. | First clock-triggered run pending November 12, 09:00 PST (expected deduplication of the manually sent November 11 report); next new receipt November 13, 09:00 PST. Existing encoded-path test limitation remains documented. Axiom/channel attribution, allowances and AC01–AC20 remain open. |
| SA-OBS-02 receipt pricing follow-up; 2026-11-12; Codex | **DEPLOYED / MANUAL LIVE VERIFIED**. PR #73 CI passed, deployed `4d627691ac62`. All 44 daily requests priced; `pricing-v2` image read back and deduplicated, original state preserved. | First clock-triggered acceptance pending; [runbook](../reference/daily-agent-receipt.md). |
| SA-OBS-02 Provider layout follow-up; 2026-11-12; Codex | **DEPLOYED / MANUAL LIVE VERIFIED**. PR #75 CI passed; deployed `33c44dc268b5`; Node 13/13, Python 12/12 and visual checks passed. Slack `provider-v3` read back and deduplicated; original records retained. Native synthetic ledger proves current subscription model prices work via maker fallback without alias catalog changes; failed catalog mutation fully rolled back. | First clock-triggered acceptance pending. Retired unused Gemini 3 Pro and unresolved historical `auto` identities documented in [runbook](../reference/daily-agent-receipt.md); no broader milestone advancement. |
| SA-OPS-01 / #66; 2026-11-10 America/Los_Angeles; Codex; implementation base `b36f21b3`, investigation base `ac8d766`, native `4a11f89`; #61/#69 merged | **IMPLEMENTED / LOCAL VERIFIED; no product acceptance**. [Current evidence](../reference/sa-ops-native-authority.md). Native Cron lifecycle/restart, two-user audit, public refusal, explicitly eligible development-subscription default/job override, announce and real native child spawn/senderless execution/parent result. Run11: 31 targeted tests; projection 7 cases plus disabled entry; Node 1309 tests / 1307 pass / 0 fail / 2 existing skips; loader, native ACP, scaffold and links/diff passed. Scoped native candidates are checked before credentials/network; ordinary-user fallback retained. | Review bounded diff and native enable post-commit output-schema limitation; parent completes already authorized commit/push workflow. Live Slack/production, complete memory, broader child continuation, cancellation/revocation races and all message-tool audiences remain unverified. No M0/M1 or AC01–AC20 advancement; no deployment/new Issue. |

Historical November 9 scope used the [feature checklist](super-agent-feature-checklist.md); current acceptance follows the November 15 plan above. Its source/CI evidence does not advance the historical governance AC01–AC20 below. Super Agent PRD v0.6 uses native configuration and existing integrations; M0 remains unaccepted and independent of internal M1–M3. Checklist SA-M0-01–09, SA-M1-01–05, SA-M2-01–06, SA-M3-01–05 and SA-OPS/ROUTE/COST/OBS map to #54–#60 and #66–#68. Routing, trusted Cron, Magpie limits and Axiom reporting require new behavior evidence; this documentation revision advances no product acceptance.

This matrix preserves the PRD's AC01–AC20 **historical acceptance evidence**. Current configuration
and the 19 backend tools are documented in [setup](../reference/setup.md#optional-enable-backend-backed-tools);
older direct-database tool counts and test results below are not current deployment instructions. “Core tested” means synthetic inputs exercised deterministic Nori-Agent-owned modules. It does not mean the real chat, member registry, website or finance provider has passed. A production result requires the provider evidence in the last column. The ten synthetic Slack
rehearsal cases and their final verdicts are in the [v0.1 governance acceptance record](../../archive/agent/governance-acceptance-2026-09-28.md).

## v0.1 slice versus deferred work

The strict P0 v0.1 slice is the four steps in [PRD §2.3](../requirements/PRD-agent-community-operations.md): Slack identity
→ Contributor proposal → simple Board vote and result → read-only funds snapshot. In scope:
AC01–AC04, plus the parts of AC05–AC07 and AC16–AC17 those steps exercise. AC08–AC14 and AC18–AC20
belong to the deferred remainder and stay open until their phase starts.

**Historical build state: PR head on 2026-09-28** (the earlier 2026-09-24 build state is superseded; the
date below no longer describes the present tool set). The current PR head carries the long-term
`rein_*` interface names in the plugin and config, with the database-side rename migration applied
to the linked project but no live code run behind it, and has **no live Slack retest after the
rename**. That build had **12 database-backed tools** —
four reads
(`rein_member_status`, `rein_funds`, `rein_poll_candidates`, `rein_vote_type_resolve`), one read-only
field collector (`rein_proposal_collect`), four writes and three post-result feedback tools — and they
register only when an explicit `foundationDb` config block enables them; enabling it hides the
synthetic simulators and the legacy proposal bridge.

| Tool | Kind | Code |
| --- | --- | --- |
| `rein_member_status` | read | `foundation-db-reader.ts`, `governance-read-tools.ts` |
| `rein_funds` | read | `foundation-db-reader.ts`, `governance-read-tools.ts` |
| `rein_poll_candidates` | read | `foundation-db-reader.ts`, `governance-read-tools.ts` |
| `rein_vote_type_resolve` | read | `vote-type-resolve.ts`, `governance-read-tools.ts` |
| `rein_proposal_collect` | read | `proposal-collect-tools.ts` |
| `rein_governance_proposal_submit` | write | `foundation-db-writer.ts`, `governance-write-tools.ts` |
| `rein_poll_open` | write | `foundation-db-writer.ts`, `governance-write-tools.ts` |
| `rein_poll_vote` | write | `foundation-db-writer.ts`, `governance-write-tools.ts` |
| `rein_poll_result` | write | `vote-tally.ts`, `governance-write-tools.ts` |
| `rein_proposal_comment_suggest` | write | `proposal-feedback-tools.ts`, `foundation-db-writer.ts` |
| `rein_revision_approve` | write | `proposal-feedback-tools.ts`, `foundation-db-writer.ts` |
| `rein_revision_apply` | write | `proposal-feedback-tools.ts`, `foundation-db-writer.ts` |

Those tool names, and the `foundationDb` config block, are the current stable interfaces; the source
files that hold them use stable v0.1 filenames.

Post-result feedback is the one place where a confirmed rule has two asymmetric sides. An
**ordinary** revision, moving only the title or the summary, is accepted and made effective by the
Agent itself: `rein_revision_apply` succeeds with no separate approval recorded, in the caller's
turn. A **material** revision — budget, location, schedule, personnel or the major event flow, with
`schedule` material in the current implementation — is refused with `revision_not_approved` until a
current director records an approval through `rein_revision_approve`. All three calls are
limited to the approved Board channel and to a current director, because the voters are the Board;
the stored revision row additionally permits an **active Contributor** as its author, which is a
database-level allowance the registered tools do not currently expose. A comment applies nothing,
and no revision moves money.

Four deliberate v0.1 shapes are worth stating plainly. A poll is defined by a **stored vote type**,
not by a caller: `rein_poll_open` reads that type's own candidate cap, assembles the candidate
pool from stored proposals (offering recently unselected ones too) and lets the database freeze the
list, so no caller supplies candidates, a cap or an option label. There is still **no automatic
proposal-to-poll link** in the sense that no tool opens a poll *from* a proposal: the round is opened
by a director naming a vote type, and the agent then assembles the pool. Ballots are
**approve-only**: `rein_poll_vote` takes `approvedProposalIds`, refuses an entry outside the poll's
frozen candidates or above the poll's own `maxApprovalsPerVoter`, and treats an empty list as the
abstention. A poll's counts are **provisional until the closing time**: before it the tool reports
`provisional`, `official: false` and no count or winner, and only at or after the deadline does the
finalize RPC close the round and store the outcome from the ballots the database already accepted.
A **highest-count tie is not an official outcome**: with the tie rule still unadopted, the stored
outcome is `no_winner` with a null winner, and the run never announces a winner it has no adopted
rule for. An all-abstain round is settled by the confirmed rule and also stores `no_winner`, which is
not the same as the undecided tie.

**Replay safety is limited.** Identifiers derive from the tool call ID, the acting contact and the
action, which makes a repeated call inside one turn an exact duplicate, but a tool call ID is not a
trusted inbound message ID and the derivation is memoized per turn. A re-delivered Slack event or a
retry in a new turn can still insert a second record, so these rows are not evidence of
cross-process exactly-once behaviour.

The Agent's tools have been exercised against real providers in the synthetic rehearsals: synthetic
test identities in a real test Slack workspace, reading and writing the linked `dev_*` Supabase
schema with synthetic rows, while every `prod_*` business table stayed at zero. The rows below remain
synthetic dev and module-level evidence, not a production pass. The old single-workspace and
profile-email setup has been removed. Current configuration admits explicit `workspaces`, and the
Agent obtains backend-signed proofs from trusted host context; the backend resolves verified member
bindings. No profile-email lookup or email scope is required. See [setup](../reference/setup.md#optional-enable-backend-backed-tools).
The following migration and PR details are historical. Two
migrations are **tracked in the sibling Foundation repository**
(`rein-protocol-foundation/ReinProtocolFoundation`) on its PR #13 branch (PR #13, open). Its current PR head is
`78281fa` ("Recover Remote-Only Case 7 Same-Day Fixture Migration", 2026-09-28); the rename commit
`08542ad09932a4cefb62f230a9bdcf9fd4d32dfe` ("Complete Rein governance catalog rename through
triggers, constraints, and indexes") and the earlier clock commit
`32977bfb6cd6ae73b81aa4b396f9ae1cb67d2ac8` ("Make the database clock authoritative for ballot
`cast_at`") are its ancestors, and the two schema files were first authored at `4bd5ce8` ("Add the
Rein Agent Slack identity, fund snapshot, and governance schema"). Both base migrations are
**applied to the linked project**:
`supabase/migrations/20260924094436_rein_slack_identity_and_fund_snapshots.sql` (identity links,
append-only funds snapshots) and
`supabase/migrations/20260924095705_rein_mvp_proposals_polls_ballots.sql` (proposals, polls, ballots)
were verified read-only on 2026-09-27 with `supabase migration list --linked` against project ref
`ksgyfyysnojqrwfuyqwe` (project name `BeneficenceProtocol`), applied in filename order. Each
migration creates the `dev_*` and `prod_*` objects in the same transaction, and `migration list` is
project-level, so the applied schema covers both prefixes; the app's `DATABASE_ENVIRONMENT=dev`
default selects which prefix a request reads and is not proof that only the `dev_*` schema exists.
A third sibling migration, `20260927103000_rein_mvp_ballot_cast_at_db_clock.sql`, was committed at
`32977bfb` and is present at the current sibling head. A fourth,
`20260927110000_rein_governance_names.sql`, renames the physical tables and the two RPCs to their
long-term names. Both are **applied** to the linked project as of 2026-09-28: read-only inspection
lists both versions and finds the ten new physical tables, so the clock authority is in effect in the
linked schema and the new names resolve. The transition compatibility views and RPC wrappers were
removed by the later applied `20260929045543_remove_stage_compatibility_objects.sql`. Applied schema
is not a live code result; no live ballot or tool call has exercised the new names. The sibling
code's local pgTAP suite stands at 187/187 assertions at that same commit, run twice in an isolated
container.
The phase-two migration carries the vote types, the approve-only ballot shape, the
frozen candidate list, the finalize RPC and the material-revision approval rule this document
describes, with pgTAP coverage in the sibling repository. The rehearsal runs did read and write the
linked `dev_*` tables, but on the **pre-rename build** (the original stage-prefixed interfaces) and
with synthetic rows only; the `prod_*` business tables were never written, and no live Slack retest
has run against the current post-rename head, so no schema claim here should be treated as a live
end-to-end result on the current head.

Current backend boundary coverage lives in `tests/backend-boundary.test.mjs`,
`tests/backend-adapter.test.mjs`, `tests/backend-runtime.test.mjs` and `tests/identity-tools.test.mjs`.
The earlier direct-PostgREST tests describe a retired architecture and are not deployment checks for
the current Agent. Local boundary tests do not establish live provider acceptance.

| AC | Current evidence | Status | Evidence still required for launch |
| --- | --- | --- | --- |
| AC01 | [#153 isolated identity and route checks](#slack-identity-and-proposal-decisions). Historical proposal/core checks cover refusal of unidentified senders. Current identity uses authenticated backend operations and canonical verified bindings; relevant local coverage is in `backend-runtime.test.mjs`, `backend-adapter.test.mjs` and `identity-tools.test.mjs`. Profile-email resolution has been removed. | The historical case 1 was skipped, not passed; updating configuration does not change that verdict | Isolated end-to-end evidence for unbound, bound, revoked and expired identities, current role checks and cross-workspace refusal, against the approved backend and transport. |
| AC02 | `proposals.test.mjs` checks fields, versions and reconfirmation; `proposal-tool-bridge.test.mjs` exercises guarded create/revise/confirm/submit calls. | Local tool tested | Real chat conversation that gathers fields across messages and returns the confirmed summary. |
| AC03 | #155 · `proposals.test.mjs` and `proposal-store.test.mjs` cover explicit authorization, effective time, attendance limits, exception lists and retries after restart. [Foundation pilot / 试点审批分流](#event-proposal-review) | Synthetic only / 仅合成验证 | Real proposals and reviewer handling / 真实提案与例外处置 |
| AC04 | `proposals.test.mjs` routes complete funding requests to governance, including small amounts. | Core tested | Live Board round presentation and provider-backed proposal records. |
| AC05 | `p0-rehearsal.test.mjs` and `governance.test.mjs` freeze versions, roster, weights and rules; `foundation-db-writer.test.mjs` and `governance-rehearsal.test.mjs` assemble a round's candidate pool from stored proposals of the named vote type, re-offering recently unselected ones, bounded by that type's own cap. The round-persistence test moved to a follow-up PR with `governance-store.ts`. The concrete cap values are still unapproved configuration. | Local modules and governance tools tested; plus a synthetic dev run against the linked `dev_*` schema in the rehearsal workspace (type-scoped `rein_poll_candidates` read and candidate-pool opening). No production provider acceptance | Approved per-type cap values, authoritative finance availability and delivered Board briefing. |
| AC06 | `governance.test.mjs` rejects invalid, ineligible and late ballots; `foundation-db-reader.test.mjs` resolves the member and director role from the database; `governance-write-tools.test.mjs` refuses a late ballot and a choice outside a stored poll's options. The refused-ballot audit, authoritative-registry eligibility and host-bound vote-tool checks moved to a follow-up PR with `governance-store.ts`, `registry-snapshot.ts` and `governance-tool-bridge.ts`. | Local modules tested; database tools registered only under explicit `foundationDb` config | Trusted sender-to-member identity, explicit vote confirmation in Slack, private ballot access, and a real round audit. |
| AC07 | `governance.test.mjs` covers replacement, recusal, abstention, quorum, ties and thresholds; `vote-tally.test.mjs` covers one equal weight per eligible member, an empty approval list casting no approval and a tie or empty poll producing `no_winner`; `governance-write-tools.test.mjs` and `governance-rehearsal.test.mjs` exercise the registered tools' approve-only enforcement, the per-poll `maxApprovalsPerVoter` bound, the frozen candidate list and the deadline that decides a round. `proposal-feedback-tools.test.mjs` covers the post-result rule in both directions: an ordinary title or summary revision is applied by the Agent with no separate approval, a material revision is refused with `revision_not_approved` until a current director's approval is recorded, a comment applies nothing, and every feedback call is Board-scoped. The Board-scoped recusal and retry checks in the host-bound vote bridge moved to a follow-up PR with `governance-tool-bridge.ts`. The per-type maximum approvals and candidate cap are confirmed rules (C08, C14, D08, D09) with concrete values still unapproved configuration. | Local modules and database tools tested, including the post-result feedback tools; database tools registered only under explicit `foundationDb` config | Confirmation of the highest-count tie rule, the approved per-type values, an approved voter list, the feedback author scope and a real round audit. Weighted, quorum and recusal rules are deferred from v0.1. |
| AC08 | [#157 local concurrency check](#concurrent-poll-decisions) and `governance.test.mjs` cover separate decisions, exact fit and shortfall. / 本地验证了独立结票、预算刚好用完及不足。 | Core tested; deferred from v0.1 | Atomic reservation against an authoritative finance source under concurrent rounds. v0.1 does not allocate one budget across competing proposals. |
| AC09 | [#156](#activity-rehearsal) checks final approval, failed creation, a lost receipt and same-key lookup within one timeline. / 同一演练中验证审批、失败重试与回执丢失后的查找。 | Synthetic plugin test | Durable provider lookup proving one real workspace across timeout, retry and restart. |
| AC10 | [#156](#activity-reminder-service) checks scheduling, quiet hours, snooze, revision changes and receipt recovery. / 验证调度、静默、延期、版本变化及回执恢复。 | Synthetic plugin test | Authorized scheduled runner and actual delivery receipts. |
| AC11 | [#156](#activity-rehearsal) projects registration and announcements, pauses for explicit acceptance, changes the lead and stops cancelled work. / 模拟报名与公告，交接须明确接受，取消后停止跟进。 | Synthetic plugin test | Transactional changes across owners, verified roles, actual recipient notifications and finance reconciliation. |
| AC12 | [#158](#activity-outcomes) reproduced lost fields on a partial update in closed PR #2. / 旧实验补交时丢失已有字段。 | Gap reproduced | Authorized incremental intake retaining prior evidence, missing items and discrepancies. |
| AC13 | [#158](#activity-outcomes) reproduced delivery after asset consent was revoked in the experiment. / 旧实验撤权后仍模拟投递。 | Gap reproduced | Agreed alternatives, retention rules, exclusion at dispatch and removal after withdrawal. |
| AC14 | [#158](#activity-outcomes) checked lead confirmation, duplicate requests, timeout lookup and separate link receipts in #2. / 仅在旧实验验证确认、重试和回链。 | No publishing adapter | Authorized final version, one real canonical URL across workers and retries, event-space receipt and correction. |
| AC15 | [#158](#activity-outcomes) checked the read-only balance and rejected settlement actions in rehearsal. / 余额只读，演练拒绝结算操作。 | Snapshot only | Finance owner reconciles available funds and separate approval, actual expense, payment and settlement records. No Agent payments. |
| AC16 | [#159](#governance-recovery-rehearsal) Board reads blocked across contexts and after role loss. Closed #2 exposed unguarded material reads. | Partial | Platform permissions and public and cross-event isolation. |
| AC17 | [#159](#governance-recovery-rehearsal) recovered two local assessment receipts across processes and refused a ballot after deadline. | Partial | Provider crash, receipt lookup, fairness escalation and decision. |
| AC18 | [#159](#separate-historical-probes) manually supplied an exception in closed #2. | Historical only | Assigned exceptions with status and recommendation in a weekly report delivered to authorized recipients. |
| AC19 | [#159](#separate-historical-probes) found incomplete overdue review in closed #2. | Historical only | Operator inspection, scoped pause, no paused delivery and controlled resume. |
| AC20 | [#159](#governance-recovery-rehearsal) exercised both proposal paths and separate preparation timelines. Only closed #2 simulated outcomes and settlement. | Segments only | Two authorized runs with platform and website receipts and independent finance reconciliation. |

The integration requirements are in [provider contracts](../requirements/integration-contracts.md), and the deployment/test instructions are in [the Chinese delivery record](implementation-and-deployment-zh.md). None of the rows is marked as a production pass until its provider evidence exists.

## Governance recovery rehearsal

M5 AC16–20 · #159 · 2026-12-25 PST · Codex · **Partial, pilot blocked / 分段验证，试点待验收**

### Current code with synthetic data

- **AC16** In [Board reads](../../../tests/governance-read-tools.test.mjs), one sender saw a marked candidate as a director. Reusing the registration in proposal, public and two event contexts returned neither title nor ID. Removing the role blocked the next Board read. The candidate store was queried once. This checks tool responses only. There is no live event material reader in this rehearsal.
- **AC17** In [the outage case](../../../tests/governance-write-tools.test.mjs), a failed lookup before close returned `poll_lookup_unavailable`. At the deadline the restored reader returned a closed window. No ballot or decision was written for the old poll. Only a fresh poll accepted a synthetic ballot. A missed voting opportunity needs human fairness review. The refusal supplies no evidence of automatic escalation or a decision to extend voting.
- **AC17/20** At `b87b352a` the two [proposal scenarios](../../../tests/p0-rehearsal.test.mjs) created temporary directories but used only memory. The earlier restart claim was unsupported. Both now save the confirmed version at revision 1. A separate Node process commits assessment and exits without returning the receipt. Reopening and retrying with the original key returns revision 2 with one assessment audit entry, unchanged fields and confirmations. This covers a lost acknowledgement after commit, not a crash during a provider call.
- **AC20** The synthetic zero-budget policy approved the discussion. Supplying that approval to the development simulator produced one space after a lost receipt and two retries. The workshop retained USD 18,000 minor units in local storage and entered review. A weighted test round allocated 18,000 in isolation. With availability unknown it allocated zero. Without an approval input the simulator refused space creation. Finance stayed unchanged in both timelines. There is no automatic handoff, authoritative reservation, publication or settlement here.

董事会候选仅在有权场景读到一次，换到提案、公开、两个活动频道或失去董事资格后，返回值均无标题和编号。尚未验证真实活动材料权限。截止前轮次读取故障，恢复时已截止，旧轮未写票或决定，新轮可用。漏投的公平性需人工评估，未证明自动升级或延长投票。
原测试只建临时目录，未验证重启。现两条路径均先保存确认版本，再由独立进程提交后退出。调用方重开账本并用原键重试，版本停在 2，评估审计只有一条，字段和确认记录保留。零预算模拟审批后建空间超时，重试仍只有一个空间。有预算提案保留 18,000 美元最小单位并进入评审。单轮模拟分配同额，余额未知时分配为零。未提供批准时模拟器拒建空间。两条路径财务均未变，无自动衔接、预留、发布或结算。

### Separate historical probes

Closed, unmerged [PR #2 at 65d1dfe3](https://github.com/rein-protocol-foundation/nori-agent/tree/65d1dfe3d7e2ebc35def8983fc458388c8695785/tests) only. Its 82 original tests passed. The following extra cases used its local harnesses and invented inputs. No current proposal, authority, data or effect crossed into that code.

| AC | Inputs and observations |
| --- | --- |
| 16 | With two activities, listing B excluded A's note. Reloading the snapshot with no grants still allowed `listMaterials(A)`. Explicitly copying that note into B's `post_standing_summary` text reached the fake event provider once. The original tests blocked a contact-list field and a restricted Board audience. Field checks alone cannot enforce provenance. |
| 17–19 | Pause A and dispatch one overdue reminder for A and one for B. A retained one, B queued one. A manually entered voting outage appeared as open with a handler and recommendation, separate from B's progress. The original tests also allowed unassigned exceptions. Resume without acknowledgement failed. Setting `acknowledgedOverdue` with an unrelated reviewed ID resumed A, leaving one retained and zero queued for A. There was no delivery adapter. |
| 20 | Start two independent fixtures with synthetic approval references. Both reached completed with unverified outcomes and anonymous feedback. Zero expense left finance at `not_requested`. Reporting 12,000 against 18,000 reserved left finance at `reserved` (USD minor units). After a 5,000 payment record, settlement failed for unpaid expense and a further 7,000 failed the repeated partial-payment transition. On a fresh run, one 12,000 record plus release of 5,999 failed reconciliation. Releasing 6,000 yielded `settled` in memory only. |

仅限已关闭且未合并的 #2。另起合成活动，未接入主线。按活动筛选能分开材料，但无授权仍能按编号读到 A 的材料。把内容复制到 B 的摘要文本后，模拟提供方收到一次。暂停 A 后可查看一条逾期事项，B 仍可排队。人工登记的漏投例外有处理人、建议和状态，与普通进展分列，旧实现也允许无人负责。未确认逾期事项时拒绝恢复，确认后即使核对编号无关也能恢复，A 仍保留一条、排队零条。
两项成果均未独立核验。零支出未申请资金。模拟预留 18,000、报支 12,000，记录 5,000 后拒绝未付清结算，再记 7,000 触发重复部分付款错误。全新样本一次记录 12,000，释放 5,999 被拒，释放 6,000 才在内存中结清。以上为美元最小单位，未动用资金。

### Pilot gates

Keep #159 open. [#153](#slack-identity-and-proposal-decisions) still needs matching proposal and poll lookup keys and exact amount/currency readback. #594 added tests only. Resolve voting and exception rules (#154–155), durable activity delivery (#156), authoritative concurrent reservations (#157) and [publication rights and independent reconciliation](#activity-outcomes) (#158). With explicit authorization, trace two fresh pilot activities from confirmed versions to outcomes and finance receipts. Check actual audience isolation, outage recovery and fairness review, assigned weekly exceptions, paused delivery and item-by-item reconciliation before resume.

保留 #159。#594 仅补测试和记录，#153 的读取键、金额与币种回读仍阻塞。待 #154–158 明确投票和例外规则、核实活动投递持久性、并发预留、发布权限和独立对账。获得明确授权后，使用两项全新试点核对确认版本、成果和财务回执，实测受众权限、故障与公平性复核、例外周报、暂停期间无投递及恢复前逐项核对。

## Activity outcomes

M4 AC12–15 · #158 · 2026-12-25 PST · Codex · Open / 待验收

At `7a324583`, [development rehearsal](../../../tests/activity-rehearsal.test.mjs) leaves finance
unchanged when an approved event reaches its start time. It rejects publication, payment recording
and settlement. The website
publisher remains pending. [Governance](../../../tests/governance-read-tools.test.mjs) exposes a
Board-scoped balance to verified directors. Injecting spending authority, event amounts, a receipt
and a settlement flag into the synthetic snapshot gives no authority or event fields in the reply.
[D05](../requirements/decisions.md) keeps approval separate from reservation and payment.
See the [money boundary](../requirements/integration-contracts.md#money-boundary).

[PR #2](https://github.com/rein-protocol-foundation/nori-agent/pull/2) closed without merging.
The following observations apply **only** to its archived head `65d1dfe3`. The 47 original
[activity](https://github.com/rein-protocol-foundation/nori-agent/blob/65d1dfe3d7e2ebc35def8983fc458388c8695785/tests/activities.test.mjs)
and [outbox](https://github.com/rein-protocol-foundation/nori-agent/blob/65d1dfe3d7e2ebc35def8983fc458388c8695785/tests/outbox-runner.test.mjs)
tests passed in isolation. Six additional local probes used the latter's synthetic harness.

- **Evidence.** R23 allows an explanation and agreed alternatives such as handouts, anonymous
  feedback or venue records when photos cannot be used. With time, venue, summary, attendance,
  counting basis and expenses supplied, each example, an arbitrary label and even an empty
  list without photos yielded `materials_complete` and `unverified`. Submitting only a recount via `submitOutcome`
  then lost time, venue, summary and expenses. The experiment cannot establish admissibility.
- **Authorization.** R27 recommends explicit lead confirmation of final facts and rights.
  The experiment denied confirmation to a non-lead with grants. The lead needed verified active Contributor
  status, `publication.confirm_facts`, and website permission for both activity and asset.
  Chat permission alone failed. A replacement draft needed fresh confirmation. Enqueue required
  `publication.publish`. Revoking the asset before enqueue blocked it. Revoking it after enqueue
  but before `processOnce()` still produced one mock delivery and `published`.
- **Retries.** A second publish request and a competing draft were refused. Simulated timeout,
  lookup of an existing receipt and restart from the resulting snapshot gave one delivery call,
  one lookup. Returning the link to the event space requires its own receipt. Two runners
  sharing one core called delivery once. Two independent copies of the same pending snapshot called it twice with the
  same key. Call counts cannot establish how many articles a real provider creates.
- **Finance.** After mock publication the activity remained completed, 1,000 minor units were
  still reserved, reported expenses were 600 and paid was zero. The original tests also block
  settlement of unpaid obligations. These are fixture records only.

主线筹备演练在正常到达活动开始时间时保持财务状态不变，拒绝发布、记账和结算。董事会频道内经核验的董事可读取余额。
向合成快照注入支出授权、活动金额、付款凭证和结算标记，回复仍显示无支出授权，且不包含活动明细。

以下仅为已关闭的 #2 实验结果。R23 允许说明原因并使用约定的讲义、匿名反馈或场地记录等替代照片。
旧实验在既无照片也无替代材料时仍判材料齐全，事实仍未核实。单独补交人数会丢失时间、地点、摘要和费用。
按 R27 试点建议由负责人明确确认终稿事实和使用权。实验还要求有效贡献者身份、确认权限、活动与逐项素材的目标渠道授权。
聊天授权不能用于网站，换稿须重确认，入队另需发布权限。入队前撤权会拦截，入队后撤权仍模拟投递一次。
超时查回后重启未重发，回链另需回执。共享状态调用一次，两个独立副本同键调用两次，无法证明外部唯一性。
模拟发布后活动已结束，预留 1,000、申报实支 600、已付 0（最小货币单位），未结清。

Still needed under the [open decisions](../requirements/decisions.md) and
[outcome handoff](../../../templates/outcome.md) are approved rights, retention and confirmation
rules, authorized chat and website adapters with durable deduplication, and finance-owner records.
仍需明确素材权利、保留和确认规则，接入获授权的聊天及网站服务，验证持久去重、真实回链、撤回更正与财务负责人对账。

## Activity reminder service

M3 AC10–11 · #156 · 2026-12-26 PST · Codex · Partial. The [delivery suite](../../../tests/activity-delivery-native.test.mjs)
uses the registered service, SQLite, Slack Web SDK 8.10.0 and intercepted HTTP. It checks
one bounded write, separate authentication, fixed content, cancellation, expiring permits,
membership changes, rate limits, lost responses, restart and identical confirmation.
The SDK marks `is_open` and `num_members` optional. The successful fixture omits both and
requires a complete roster of the two exact IDs. Incomplete and contradictory evidence
stops delivery. The [contract](../requirements/integration-contracts.md#optional-private-slack-delivery)
matches Foundation PR #73. No live Slack response, deployment or delivery was tested.
Keep disabled pending an authorized private pilot, actual bot metadata, message ID
retention, timestamps, cancellation and provider readback. No atomic cross-service guarantee.

M3 AC10–11 · #156 · 2026-12-26 PST · Codex · 部分通过。实际服务与 Slack SDK 使用拦截的 HTTP 和临时 SQLite。
两项可选字段都缺失时，仍须确认既有单人私信及完整的两名成员。名单变化、许可失效、取消或证据冲突时停发。
响应丢失或重启后只回读或提交原证明。未启用、未发送、未验证线上响应。待授权试点核实实际机器人字段、消息标识、
时间戳、取消和渠道回执。两端无法原子提交。

M3 AC10–11 · #156 · 2026-12-26 PST · Codex · Partial. The [native entry tests](../../../tests/activity-reminders-native.test.mjs)
register the operations plugin with an internal Slack profile, a synthetic gateway scheduler
and intercepted HTTP. Two SQLite connections race for one slot. Reopening the database retains
claims, cancellation and authority revisions. A newer denial initially allowed an older active
snapshot after rollback. The regression now preserves the newer revision even when planning fails.
A first observation after a date or zone change retains the spent snooze without moving the
delay. A same-schedule handoff preserves the delay for the accepted replacement. Both
between-poll cases failed before the original schedule was bound to the snooze.
The 24-hour key matches the synthetic Foundation vector. Timeout and accepted responses lead only to receipt lookups. The harness distinguishes rejection,
acceptance, delivery and uncertain outcomes. No host timer, production activity or delivery ran.

The [pilot contract](../requirements/integration-contracts.md#activity-reminder-pilot) still
needs authorized verification of server enrollment, private workspace uniqueness, identity,
actual scheduled delivery, suppression of queued work on handoff or cancellation and provider
receipts. The simulator below remains isolated. No registration or finance change is claimed.

M3 AC10–11 · #156 · 2026-12-26 PST · Codex · 部分通过。实际插件注册使用合成调度器和拦截的 HTTP。双连接并发抢占与重开数据库验证了去重、取消、权限版本和回执恢复。修复撤权后旧快照重新获准的问题。复现并修复两次轮询之间发生改期或交接的问题。改期或换时区不沿用旧延期，同一日程交接仅向新负责人保留延期。提前 24 小时的键与 Foundation 合成样例一致。超时或仅受理时只查回执，不重复派送。未启用线上计划或触发通知。仍需核实后端登记、唯一私有空间、真实身份、定时投递、交接或取消后的在途抑制和供应商回执。未验证报名及财务联动。

## Activity rehearsal

M3 AC09–11 · #156 · 2026-12-25 PST · Codex · Partial. At `c7f5e09c`, the entry listed
`activity-follow-up-adapter` as pending. [PR #2](https://github.com/rein-protocol-foundation/nori-agent/pull/2)
closed with its experimental code unreachable. [Nine tests](../../../tests/activity-rehearsal.test.mjs)
register the actual plugin, opt in and call `rein_simulate_activity`. In one timeline a failure
and a timeout produced two attempts with the same key, one synthetic space and recovery by lookup.
An uncertain creation at cancellation stays flagged for review. A former lead cannot cancel
after the replacement accepts. Expired preparation stays stopped alongside fresh work.

Each call discards its state. No cross-process uniqueness, verified identity, live workspace,
scheduled delivery, registration write, announcement or financial change was demonstrated.
Keep M3 open pending authorized provider and backend evidence.

M3 AC09–11 · #156 · 2026-12-25 PST · Codex · 部分通过。主线未接入 #2 的实验代码。九项测试从实际插件注册入口调用可选演练工具。同一场演练中，首次失败、再次创建后回执丢失，两次请求使用同一键，查回唯一模拟工作区。取消时未知的创建结果保留待核对标记。交接后原负责人无权取消，过期准备任务与新任务分开处理。每次调用后丢弃状态。跨进程唯一性、真实身份及工作区、定时投递、报名、公告和财务联动仍需获授权后验收。

## Concurrent poll decisions

M2 AC05–08 · #157 · 2026-12-25 PST · Codex · Partial / 部分通过

- **Review inputs.** The simulator freezes proposal versions, leads, requests, recusals, roster,
  weights, rules, currency, availability and window. The database poll fixes candidate IDs, type,
  candidate and approval limits, title, creator and window at insert. Changing type limits afterward
  did not change either poll. The guard checks current director standing. The poll does not establish
  a frozen voter list, versioned finance balance or delivered briefing.
- **Voting.** The registered path counts one immutable approval list per director. Empty lists add
  no approvals. A unique leader wins. A tie currently yields no winner. The tool tests cover proxy,
  invalid, over-limit and late votes. See #154 for pending decisions. A vote limit counts choices.
- **Allocation.** In the separate simulator only passing requests compete. Under the explicit
  `no_auto_allocation` fixture, 600 + 400 fits 1,000. Another 200 passing leaves all three waiting
  in either arrival order. Unknown funds also hold positive requests. A pre-set ranking is an
  optional simulator input. None of these fixtures adopts an allocation policy.
- **Concurrency.** Two synthetic directors finalized distinct polls through `dev_rein_guarded_write`
  in separate PostgreSQL transactions. Both returned winners before either committed. A third
  connection still saw both open. Both requests became `selected` (600 + 600 against 1,000 USD
  minor units). Retries returned the same winners and the entire snapshot stayed unchanged.
  Under [D05](../requirements/decisions.md) neither selection reserves or authorizes spending.

模拟器冻结提案版本、负责人、金额、回避、名单、权重、规则、币种、余额和时段。数据库开票时固定候选 ID、票种、两项上限、标题、发起人和时段，写入时核验现任董事。每位董事一份不可改的赞成名单，空票不加分，唯一最高票获选，当前平票无赢家。#154 仍待决定。模拟器在明确不自动分配的测试配置下，600 + 400 刚好用完 1,000，再通过 200 则三项都待分配，倒序结果相同。独立两轮并发结票时，600 + 600 都获选，重试结果一致，1,000 的快照未变。D05 下获选不预留资金，也不授权支出。

To reproduce, use a local [Foundation checkout at 0761504](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/tree/07615046aeef3bc49d04345df33ecf95477700f0/supabase/migrations),
PostgreSQL 17 with pgcrypto and `initdb` and `pg_ctl` on PATH. Run as a non-root user from a short
writable path. The [probe](../../../scripts/verify-poll-finalization.mjs) reads nine migrations
from Git, supplies minimal contact, contributor and director tables and starts a fresh private
Unix-socket cluster. It accepts no service URL. The optional client stays outside runtime dependencies.

```sh
npm install --prefix node_modules/.poll-check --ignore-scripts --no-audit --no-fund pg@8.23.1
NODE_PATH="$PWD/node_modules/.poll-check/node_modules" node scripts/verify-poll-finalization.mjs /path/to/ReinProtocolFoundation
```

Still needed are the approved rules, a real review audit and an authoritative finance operation
that can be tested for atomic, idempotent reservation under contention. No HTTP, deployed service,
live Board or real funds were exercised. / 以上命令仅在临时本地库运行后端迁移，使用合成身份和数据。
仍需获批规则、真实评审审计及权威财务接口的并发原子预留与幂等证据，未接触线上服务、真人或真实资金。

## Naming and the rename migration

A pre-launch review asked for the stage-based naming to be removed from tools, tables, config and
skills. The plugin and configuration now use the stable v0.1 names in the table above: the twelve
tools and the `foundationDb` config block. The database reaches matching names through the forward
migration `20260927110000_rein_governance_names.sql`, tracked in
[provider contracts](../requirements/integration-contracts.md#naming-and-the-rename-migration). It is committed in PR
#13 and **applied** to the linked project as of 2026-09-28; it renames the physical tables and the two
RPCs. The transition compatibility views and wrappers it created were removed by the later applied
`20260929045543_remove_stage_compatibility_objects.sql`, so the stable names are the only interface.
The schema gate is closed; the live code path remains unverified. Source file and test filenames now
use the stable v0.1 stems as well.

The caller-facing names move with the plugin, so a caller that hits a malformed `foundationDb` block
or an unset named variable now reads `foundation_db_config_invalid` or
`foundation_db_env_value_missing`, and `rein_status` reports `foundationDbReadToolsEnabled`,
`foundationDbWriteToolsEnabled`, `foundationDbCollectToolsEnabled` and `foundationDbFeedbackToolsEnabled`.
These are code interfaces, not
schema, so they need no migration. The earlier stage-prefixed compatibility views and RPC wrappers
have been removed, so the stable `<env>_rein_*` names are the only interface in the linked schema.

SA-OBS-02 zero-usage follow-up (2026-11-13, Codex): DEPLOYED / LIVE PREVIEW VERIFIED, 35/35 receipt/source
tests and scaffold/diff passed. Identified failed zero-usage attempts count as $0;
unknown models/missing counters/nonzero usage remain unknown. PR #80 CI passed;
deployed `400019cf2b01`. November 6 integrated preview: DeepSeek 121 attempts,
1 error, zero unpriced; unchanged $0.3136786682. No manual send.

## DOCS-AUTO-PULL — November 14, 2026

Verification: 82 Python tests passed (22 new real-Git source-sync tests), plus scaffold
and whitespace checks. Production acceptance remains pending.

Owner Codex. Local real-Git fixtures cover shallow checkout, docs add/edit/delete/rename,
unchanged runtime file inode/private state, skipped hooks, no build/restart/report, source/runtime
revision distinction, retries, duplicate/empty queue, interruptions before/after fast-forward,
concurrent edits, accumulated runtime changes and later code deployment. Existing updater,
webhook, storage and rollback regression tests remain required. Live controller installation
and production merged-docs acceptance pending; no AC01–AC20 advancement.

## SA-OBS-02 / #68 — receipt schedule recovery (2026-11-18)

Owner: Codex. Native authenticated schedule update/read-back confirms the existing enabled job now uses `30 7 * * *`, `America/Los_Angeles`, zero stagger, next run 2026-11-19 15:30 UTC. Command and delivery records preserved; private rollback saved. Local retry patch passed 18/18 targeted Node tests (including Python sender regression) and scaffold. Retry deployment and first scheduled delivery remain pending; this is not full SA-OBS-02 acceptance. See [runbook](../reference/daily-agent-receipt.md#schedule-recovery--november-18-2026).

Live integrated preview also passed with the current production renderer: source export, usage refresh and PNG generation for November 17 completed without sending. Output was isolated under the private schedule-fix-preview directory; original artifacts and delivery state were preserved. This verifies generation outside the contention window, not the undeployed retry or next scheduled delivery.

## November 19, 2026 · Sandbox schedule ownership

SA-OPS-01 / SA-M1. Codex exercised create and update under the same native job ID. The automatic run executed 113 + 271 as nori-dev and delivered 384 to the simulated original thread. Live Slack and formal-channel Codex acceptance are pending. [Verification](../reference/slack-scheduler-compatibility.md).

## COMMUNITY-PROFILE-LINK — linked member recognition

Owner: Codex; 2026-11-19. Targeted synthetic identity/recall and backend-proof regression checks passed (46 before final configuration checks). Native linked-profile registration passed; rollout is pending. Cases include actor spoofing, unlink/rebind, cross-platform source ownership, removed/private/deleted sources and private-field redaction. No live human messages were sent. See [feature boundary](../reference/linked-member-profiles.md).

Final focused linked-reader checks: 14 passed. Whole Nori suite: 1,572 tests, 1,567 passed, 4 existing skips, 1 worktree-only missing markdown dependency failure. After supplying the existing dependency tree, the failed native migration test and linked-reader regression set passed (15/15); no vendor source changed.

Native OpenClaw loader completed successfully for linked Discord/Slack registration and legacy optional enable/disable configuration.

SA-OPS-01 / SA-M1 · Production Slack, November 19 UTC. One timer moved from 11:20:31 to 11:16:57 under the same native ID. It fired automatically as nori-dev, returned 4187 for 53 × 79 and received an original-thread delivery receipt. The first coding attempt ran on the development subagent. A separate ACP attempt stopped before launch while the model was copying the prepared task. Neither qualifies as a Codex run. The correction accepts a short, owner-scoped assignment reference and dispatches its complete stored text.

SA-OPS-01 / SA-M1 · 2026-11-19, Codex. Formal-channel live acceptance passed for native timer ownership, sandbox execution and original-thread delivery. Two real Codex development flows produced independently verified artifacts. The final revision closed a two-attempt flow without human intervention. [Production evidence](../reference/slack-scheduler-compatibility.md#production-acceptance-on-november-19-2026).

2026-11-19 America/Los_Angeles · OCI Codex delegation, owner Codex. The approved production launcher switch to CLI 0.170.0 passed live ACP handshake and default-model selection. Parent 01a1f659-649c-70b0-98a3-32251f20b891 and its routine child 01a1f659-7fda-7941-8243-ef9d5dcbe230 recorded Astra High and Sol Low respectively. Loaded policy and scope were checked from local runtime records. Implementation Sol High and default-child Sol Medium were installed as configuration; those two paths were not separately exercised. Configuration-only work advances no product milestone.

2026-11-19 · Task lifecycle closeout, owner Codex. Completed the requested lifecycle, indefinite retained summaries with explicit deletion, and autonomous development acceptance. Issues #58/#60 remain closed. Evidence includes restart-preserved deletion tombstones and real formal-channel Codex review, supplement and summary readback. Updated stale document headers and retired merged continuation branches. Follow-up report-access/blocked-verdict work remains open in #132; broader product limits remain in #65.

## NORI-BRANDING · 2026-11-19

Local synthetic verification: 36 community configuration and ACP tests passed. Two selected native heartbeat delivery tests passed (41 deselected), including exact first-alert body with explicit owner routing. Direct ACP notices and real channel delivery remain unverified for Nori branding. [Nori branding](../reference/nori-branding.md). Owner: Codex.

## NORI-BRANDING · 2026-11-20

Owner: Codex. Local synthetic checks passed for typed host notices, ordinary
quoted text, the English option and Discord voice configuration. Ten notices
generated by the pinned host (seven ACP errors, stranded delivery, disk full and
unavailable auth profile) passed its real reply hook runner with text rewritten
and error classification and internal metadata preserved. Scaffold passed.
The first full-suite run had one process-tree cleanup failure. Its nine tests
passed in isolation. The full rerun at concurrency three passed 1,642 tests with
five skips; the final four focused notice tests also passed separately. No live
Slack or Discord acceptance. Remaining direct-send producers and the upstream
proposal are listed in [Nori branding](../reference/nori-branding.md).

## 2026-11-20 — Development Codex credential delivery

SA2-TASK · Owner Codex. The live binding was absent before the Slack request. Nori bound the credential and launched the dedicated ACP worker. Its authenticated Linear viewer request returned HTTP 200. The first run created a project, 11 milestones and 70 issues, leaving 24 items represented only in milestone text. The follow-up added 20 distinct child issues and placed four existing issues in the project. Independent API readback found one project and 94 distinct issues with milestones and GitHub evidence in descriptions or attachments. The final split was 50 Done, 26 In Progress and 18 Backlog. Four source rows moved from In Progress to Done based on newer repository acceptance records. Nori reviewed the follow-up, marked the managed flow complete and posted the project link, breakdown by milestone and final run reference in the original Slack thread. The thread reply was read back after delivery. Private thread, account, issue and run identifiers are retained in the operational records.

SA2 #200 · November 22, 2026. The registered Router hook used a stubbed decision API. At a score of 0.76, the configured 0.80 baseline suppressed participation, the promoted 0.76 policy admitted the message, and rollback restored suppression. The initial native provider fixture did not reach the stub. The registered-hook fixture passed. Pending production checks cover effective version, behavior and restoration.

SA-M1 / Slack completion delivery · 2026-11-27 · Codex. The native Gateway probe with a synthetic model and Slack transport delivered the reviewed final answer to the original thread after an explicit parent-only spawn argument. The same probe with `--reject-completion-thread` failed to deliver at channel level. See the [regression and upstream proposal](../reference/slack-task-loop.md#slack-completion-delivery-after-a-background-task). Live acceptance pending.

SA-M2 / 2026-11-29 · Codex. Two local Gateway processes used the same native Flow store. The synthetic provider rejected the original thread and accepted one channel post whose response was lost. After forced shutdown, the second process recovered that message's timestamp and finished the Flow. The native child ran once. Separate controller tests cover crash after fallback-route persistence, rejected channels, concurrent reconciliation and thread success. Live Slack acceptance is pending.

SA-M2 / #275 · 2026-11-30 PST · Claude Opus 5.5. Production deploy `a866b94` passed its health checks: Gateway ready, no wakes after the restart, token check OK. The live Slack acceptance request is **blocked**. On the Gemini `general` route, a `tool_call` to `rein_continuation` failed OpenClaw's 1,024-character `parentToolCallId` limit, so no Flow and no report were created. The model's `exec` loop that followed consumed 7.95M tokens before a thread `stop`. The receipt-gated delivery path has synthetic and restart evidence only; live evidence is pending #292.

SA-M2 / #275 live retests · 2026-11-30 PST · Claude Opus 5.5. Both live retests in `#rein-agent-test`, at 21:05 and 21:43, posted the receipt-gated report exactly once in the original thread. Each Flow settled only after Slack returned the message timestamp; the second Flow (`76007384…`) recorded receipt ts `1796103962.600199`. The first retest also produced a duplicate from a wake (#298, fixed by #299). The second produced OpenClaw's waiting placeholder (#305, fix pending). Final acceptance waits on a clean retest after the #305 fix.

SA-M2 / #275 accepted · 2026-11-30 PST · Claude Opus 5.5. In the third live retest on `21ae978`, a managed Super Agent task in `#rein-agent-test` posted its receipt-gated report exactly once, at 23:13:56 (ts `1796109236.730499`, report id `db9e2a6b…`). Flow `e51658bd…` saved the receipt, then succeeded. The reviewing run's placeholder was cancelled, and the cancellation was logged at 23:14:02. The #265 coordinator accepted the contract. The token alert in the same run is attributed to host exploration (#310). The ineffective thread stop is tracked in #309.

Nori communication · December 19, 2026 (PST) · Codex. Shared clear writing and role defaults passed 50 local tests and scaffold. Pending CI, managed workspace refresh and seven live writing scenarios.

### NORI-AI-NEWS · 2026-12-19 PST · Codex

Multi-channel posters. Scaffold passed, news tests 64 passed with two optional renderer tests skipped (local Pillow unavailable), cron monitor 11 passed. Synthetic retries preserve existing Slack receipts and reject Lark text fallbacks. Live history confirmed all four Slack and Discord images after accepting native Discord JPEG conversion. Lark upload permission and two real media receipts remain pending.

NORI-AI-NEWS · 2026-12-20 PST · Codex. The 09:30 PST check correctly failed after an HTTP 502 during Lark upload at 09:03 PST. Slack and Discord text and images passed. All 70 synthetic tests including both rendering cases passed locally. Retry exhaustion remains visible, and conflicting evidence blocks resend.

NORI-AI-NEWS · 2026-12-21 PST · Codex. All 72 synthetic tests passed with Pillow and Noto CJK. The December 20 and 21 editions have four distinct native Lark media receipts for the configured group. The original December 20 Chinese receipt was reconciled without replay. The December 21 manual run of the native daily check returned ok and reset consecutive errors to zero.

CI scope · December 21, 2026 (PST) · Codex. Replayed PR diffs against the selector. #467 and #472 select standalone tests. #470 and #471 select SDK tests and the CMO gateway. #469 also selects its edited partnership verifier. Local scope tests cover moves, missing diffs, manual dispatch and skipped or cancelled required jobs. Hosted verification of both paths pending. No runtime acceptance claimed.

2026-12-21 PST · Codex · R28 · Synthetic authenticated video requests blocked the X queue, returned without drafts and preserved subsequent X calls. Installing video separately preserved existing bindings. Live reminders and Slack delegation pending.

## HERMES-FEASIBILITY · December 14, 2026 (PST)

Codex verified scripted local edits with two external clients on each harness. Nori 186 passed, Hermes process and Slack 146 passed and 19 skipped, importer 35 passed. Linux chaos 23 skipped. Ingress exception and detached terminal evidence remain gaps. [Results and limits](../../hermes-study/poc-results.md)

### Slack identity and proposal decisions

#153 · AC01–07 · 2026-12-25 PST · Codex · **Release blocked / 暂不放行**. Agent
[47cb68fd](https://github.com/rein-protocol-foundation/nori-agent/tree/47cb68fd2b9200f5abb64f77a567a94b3c490d61)
and Foundation [07615046](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/tree/07615046aeef3bc49d04345df33ecf95477700f0).
The [September run](../../archive/agent/governance-acceptance-2026-09-28.md) still has case 1 skipped.
Cases 2–10 predate the current interface. All new observations used local synthetic data.

1. **Identity passed separately.** The [tool rehearsal](../../../tests/governance-rehearsal.test.mjs)
   uses trusted Slack contexts, per-call relay proofs and simulated HTTP responses. An unlinked account
   cannot prepare a proposal. A second workspace cannot complete the first session. Completion in the
   original workspace permits a fresh Contributor check. Revocation, expiry and a different workspace
   each prevent confirmation without a write. A fresh valid submission stores one proposal.
   Separately, append `--identity-only` to the [local PostgreSQL command](#concurrent-poll-decisions).
   It adds migrations 20261004013230 and 20261105031221 plus minimal identity and audit tables.
   Code issuance, wrong-workspace rejection, completion, current role resolution, expiry and revocation
   passed on PostgreSQL 17.12. No email was sent.
2. **The current route failed.** In a separate local probe, register the internal Slack profile via
   [rein-operations](../../../plugins/rein-operations/index.ts) and route the Agent transport to the
   [Foundation POST handler](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/blob/07615046aeef3bc49d04345df33ecf95477700f0/app/api/agent/operations/route.ts#L177-L229)
   in process. Use synthetic caller, assertion and role responses, the rehearsal store for persistence,
   and Foundation writer validation for empty IDs. Prepare and confirm 600 USD minor units in separate
   turns. The tool echoed 600 and USD, but the handler omitted both fields from `submitProposal` and
   the fixture stored two nulls. Open a single-candidate poll. The
   [adapter](../../../packages/foundation-backend/backend-db-adapter.ts) sends `id` for both reads.
   The handler reads `pollId` and `proposalId`. A direct proposal lookup returned `proposal_id_invalid`.
   Voting and result reads on both sides of the deadline hit `poll_id_invalid`, surfaced as
   `poll_lookup_unavailable`. Zero ballots and zero decisions. Adding only the expected keys in a
   diagnostic transport produced one ballot, a provisional read and one decision. The amount was
   still missing. The direct store rehearsal bypasses this mapping. Neither control clears the gate.
3. **Next evidence.** Align the read arguments and preserve the confirmed amount and currency through
   backend readback. Then use a newly authorized isolated Slack and backend run with fresh fixtures.
   Verify actual binding delivery, identity refusals, channel and role checks, unchanged confirmation,
   the frozen pool, ballot receipt, pre-close privacy, final result delivery and identical retry.
   Community Discord has no voting tools. #154 rules remain open. #155–158 retain their own acceptance
   gates. A decision grants no spending authority or reservation (#157).

本次仅用本地合成数据，保留九月案例 1 跳过、其余案例早于当前接口的结论。工具层用模拟 HTTP 验证未绑定不能提案、跨工作区不能完成绑定、原工作区完成后重新核验贡献者资格、撤销或过期后不能确认，重新有效提交仅写一条。按[本地命令](#concurrent-poll-decisions)追加 `--identity-only`，临时 PostgreSQL 加载 11 个迁移，发码、跨工作区拒绝、绑定、角色、过期及撤销验证通过，未发邮件。

另从内部 Slack 插件入口调用当前后端路由，模拟鉴权和存储。确认 600 美分后工具回显金额和币种，路由却未传给写入层，两项均为空。开轮成功，读取时客户端发 `id`，后端分别取 `pollId`、`proposalId`。提案查询报标识无效，投票和截止前后查结果均报轮次不可读，零票、零决定。仅在对照实验中补齐读取字段后才有一票、截止前暂定结果和一次结票，金额仍缺失。直连模拟存储通过不能证明接口贯通。

须先对齐读取参数并核对金额、币种落库回读，再经单独授权以新数据联测隔离 Slack 和后端，留存绑定投递、拒绝、角色与频道、原稿确认、候选冻结、选票回执、截止前保密、结果投递与幂等复查证据。社区 Discord 不提供投票入口。#154 规则待定，#155–158 各自验收未齐，获选不授权支出或预留。

## Event proposal review

M1 AC01–04 · #155 · 2026-12-26 PST · Codex · **Synthetic only / 仅合成验证**

The [opt-in pilot](../../../plugins/rein-operations/README.md#event-review-pilot--活动审批分流试点)
uses Foundation collection and submission. The Slack rehearsal runs the real adapter with synthetic
HTTP responses. Profile and tool tests check scope, active Contributor status, later confirmation,
unchanged content, retries, refusal after revocation and rejection of mismatched receipts.

The dedicated Events endpoint replaces ordinary intake for the reserved type. The Slack rehearsal
checks current proof, same-author confirmation, revocation and a lost response after a simulated
commit. A new tool instance can read the original ID after closure. Another author gets no result.
A separate in-memory check ran the Foundation POST handler (route SHA-256 prefixes `9beb2c135be3` and `8557262317ec`)
with synthetic authentication and database calls. All four routes accepted prepare, submit,
same-ID retry and status. This verifies wire compatibility only. Real persistence, authorization,
assignment changes and release still need independent evidence.

预留类型只走活动审核接口。合成 Slack 演练核对当前断言、同人跨轮确认、撤权及模拟写入后丢失响应。
重建工具后可在截止后凭原编号查单，其他作者无权读取。另用网站 POST 处理程序在内存中跨仓验证，
认证与数据库均为替身。四种分流各通过准备、提交、原编号重试、查询。仅证实接口兼容，
真实持久化、授权、指派变动和结果发布仍待取证。

| Input / 条件 | Review only / 仅分流 |
| --- | --- |
| Complete routine online exchange, expected and maximum attendance ≤20, all exclusions explicitly clear / 材料齐全的日常线上交流，预计与上限均不超过 20 人，逐项确认无限制因素 | Fast review, no approval / 快速审核，未批准 |
| Nonroutine, in person, hybrid, over cap, participant fee, sensitive risk, external endorsement or other exception / 非日常、线下、混合、超员、收费、敏感风险、外部背书或其他例外 | Owner or authorized proxy review. Pause without coverage / 用户或授权代理审核，无人接手则暂停 |
| Missing or invalid facts, hidden costs not ruled out, zero request with reimbursement or contract / 缺项、格式错误、隐性支出未排除、零申请但有报销或合同 | Correct before submitting / 补充后再提交 |
| Complete funding request, including one minor unit / 完整资助申请，含最小货币单位 | Board review, no spending authority / 董事会审核，不授权支出 |
| Window elapsed / 窗口已过 | Stop for Board recheck before a new round / 停止接收，董事会复核后另开新轮 |

Declarations and operator coverage are inputs. The plugin does not independently verify their
truth, deliver a handoff or open a round. Still needed are redacted live identity, confirmation,
reviewer handling and funded Board presentation receipts. Activity drafts cannot prove proposal intake.

试点接入 Foundation 收集和提交。合成 HTTP 代替线上服务，真实适配器及工具测试覆盖范围、
当前贡献者身份、跨轮确认、内容一致性、重试、撤权拒绝及回执不符。声明与人员可用性由外部提供，
插件不独立核实其真实性，不派送审批或开轮。仍需脱敏的线上身份、确认、例外处理和有预算提案
提交董事会的凭据。活动草稿不能替代提案验收。
