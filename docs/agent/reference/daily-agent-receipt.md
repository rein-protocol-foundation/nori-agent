# Daily Nori AI receipt — SA-OBS-02 / #68

Owner: Codex. Date: 2026-11-12, America/Los_Angeles.
This is the daily receipt slice of #68, not completion of channel attribution,
Axiom dashboards or allowance alerts. Apply through a dedicated PR.

## Daily API equivalent · December 27, 2026 PST

With `--sources-config`, the receipt recomputes USD at standard published API rates
per event. The [price snapshot](../../../scripts/receipt-api-prices.mjs) is dated on
the receipt. Models without a verified rate keep their tokens and an unavailable
price. Provider and model totals include each event once. The CMO and CLI rows
are subtotals. A CLI turn can cover multiple HTTP requests. No subscription
payments, allowances, search, Firecrawl or local PNG rendering enter the estimate.
The gateway-only diagnostic without a source config retains native pricing.
For configured receipts, gateway rate lookup applies `providerAliases` once, then
maps `gemini` and `antigravity` to Google and `chatgpt-api` and `codex` to OpenAI.
Google model names may include `models/`. The original gateway labels, authentication,
routing and deduplication keys stay unchanged.

- [Alibaba Cloud Qwen](https://www.alibabacloud.com/help/en/model-studio/qwen3-8-flash)
  and [DeepSeek](https://www.alibabacloud.com/help/en/model-studio/deepseek-v4-1-flash)
  use Beijing USD rates. DeepSeek peak windows use Beijing local time and the
  [2027 holiday calendar](https://www.forestry.gov.cn/lyj/1/szxx/20261105/695102.html).
  Extend the calendar before 2028. Unverified peak days stay unpriced.
- [OpenAI standard prices](https://developers.openai.com/api/docs/pricing) cover
  [6.2 Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra),
  [6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol),
  6.3 Astra, 6.2 Sol and [5.4 Mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini).
  GPT-6 rates assume 30-minute writes. The 272,000 threshold applies to inclusive input
  per record. When only a CLI turn is available, its context tier is approximate.
  [Image 2.5](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare)
  and Image 2.6 require separate tool usage with text and image input counts.
- [Gemini](https://ai.google.dev/gemini-api/docs/pricing) uses the January 1,
  2027 UTC rate change for 3.8 Flash. For 3.1 Flash Image, price image output at
  $60/M and text plus thoughts at $3/M. No explicit cache is requested.
  The host listens for the native Google HTTP response only within the render
  invocation. The bounded observer also handles compressed responses and never
  saves payloads. A transport without diagnostics needs SDK usage metadata.
  A mixed output without modality counters remains unpriced.

## CMO direct calls · December 24, 2026 PST

The host creates a private 0600 SQLite file next to the configured editorial
database by appending `.usage.sqlite` to its full name. Each dispatch reserves
a UUID and a start time. The host records only fixed operation, provider and
model names, status, counters and an opaque hash of a provider response ID
when supplied. It never reads draft history to reconstruct missing usage.
A failed write logs a generic warning. Check for those warnings during reconciliation.

After the first fresh dispatch, an authorized operator can add `cmoUsage` to the
private [source configuration](../../../config/nori-usage-sources.example.json).
Use the canonical sidecar path and its actual numeric owner UID. The receipt
reader needs existing read access. Keep both ACP imports, provider aliases,
gateway IDs and profile registrations. Remove only `cmoUsage` to stop reading
this source. Preserve the ledger and sent receipts. An unsafe or unreadable
registered file blocks accounting refresh. A missing registration, a day before
capture began and a partial first day are identified on the receipt.

Each rewrite, second review, Gemini visual check and sandbox Responses
request is observed separately. The host reads the upstream stream before
forwarding it. Matching provider response IDs join gateway and ACP evidence.
The collector checks the preceding 120 seconds of sandbox dispatches against
the current ACP export before selecting the day. This covers the sandbox
deadline across midnight. A matching immutable native record keeps its original
timestamp when its counters agree. Otherwise new sandbox rows use dispatch time.
Within one Google render, each matching POST retains its own HTTP status and
counters. The SDK result can supply missing IDs and counters for a single
unambiguous success or supplement a matching successful response by ID.
The optional `operation_counters` table preserves numeric candidate, prompt,
cache, output, modality and thought counts, an image-only constraint and a
conflict flag. This distinguishes text from
reasoning even when both totals and image counts agree. Older ledgers need
no backfill. Defaults apply after reconciliation. A matching gateway or
imported response contributes once. A dispute excludes that response from
receipt subtotals. Image splits remain local to the receipt. Independent retries count separately. For image and CLI operations,
matching response evidence can fill missing details. Disagreement on a known
counter, modality split or tool model excludes the disputed operation from
the known subtotal and marks coverage incomplete. Conflicting accounting
blocks refresh before any import.
Independent attempts without IDs retain their dispatch UUID. The additive `direct_details` table records cache writes
and image token splits. Existing rows remain readable. An interrupted request
or missing usage leaves a visible gap. A partial first day remains partial.

The operator bridge reports the generation and visual review turns independently,
including rejected drafts. Use the current bridge on the next attended session.
If the CLI gives an independent image model and usage in a completed image item,
the host adds a separate tool row. Otherwise the receipt shows a tool gap alongside
the known language tokens. PNG dimensions alone cannot establish quality or cost.
Do not replay jobs or rewrite previous receipts. Rollback can retain the new table.

For live acceptance, use a full subsequent Los Angeles day with fresh CMO
activity. Compare dispatches and each gap against gateway IDs, both ACP exports,
the native reported ledger and the scheduled receipt. Verify retries, the
known subtotal and the exclusion of unknown charges. Retain only aggregate
evidence. Do not refresh historical days, replay work or resend receipts.

## Registered databases outside the profile root

For a custom agent directory, set `externalAgentDatabases` on the corresponding
entry in `profiles`, for example `{"cmo-nori":"/srv/nori/cmo/agent/openclaw-agent.sqlite"}`.
Use the canonical absolute filename registered for that agent. The main receipt
still reads each in-profile database and deduplicates by file and usage identity.
The exception covers only that database. External cold archive files remain
outside the profile boundary and will produce a coverage gap if required.

## Coverage correction under verification — November 12, 2026

The original gateway-only receipt is **not total Nori usage**. A read-only audit
of all registered agent databases in the Slack, Discord and director-pilot
profiles found direct Qwen calls outside Magpie. The isolated ACP account also
has Codex usage outside both Magpie and ordinary OpenClaw assistant usage rows.
The OpenAI account screenshot originally compared with the weekly receipt was
confirmed by the operator to be **local OpenCode usage**, not Nori. Do not import
account-wide totals or unrelated CLI/development usage into Nori receipts.

The original follow-up kept the Provider → model layout. Unknown
items remain explicit; the total displays the known subtotal with a superscript
`*` and an exclusion footnote. Historical Bailian `auto` rows that contain no
actual served-model identity cannot be assigned a guessed model or price. A
separate failed, zero-token request is counted as $0 under the operator-approved
reporting policy: identified model, failed request, explicit zero input/output/cache
counters, zero reasoning and zero recorded cost. Missing counters, unresolved
models and nonzero usage remain unpriced. The source ledger is not rewritten.

The optional `--sources-config` supplements gateway records using explicit
trusted profile roots and their native `agent_databases` registries, rather than
a fixed list of agents or a channel filter. See
[source configuration](../../../config/nori-usage-sources.example.json). A profile root
is the OpenClaw state root: its registry is `state/openclaw.sqlite`. Do not point
it at a backup, release copy or generic home directory. Database reads are
read-only, including compressed transcript payloads. Gateway-routed transcript
usage must not be added a second time. An explicit refresh submits only owned,
deduplicated direct requests to Magpie's native reported-usage API, omitting
cost so Magpie applies its own catalog and configuration. Stable opaque request
IDs make retries idempotent. The report reads only the exact owned request-ID
set, not all reported/log usage. The daily API estimate is independent of native ledger prices. A native offline check confirmed historical GPT-5.4 Mini and Codex
auto-review price correctly even when absent from the current model picker.

Native aggregate usage APIs do not supply the per-call identity needed for this
cross-source accounting join, and do not cover the separate isolated Codex home.
The bounded metadata reader therefore follows the pinned native SQLite/journal
formats. It does not modify OpenClaw, restore archived conversations, replace
channels or disable memory. Reset/deleted and cold archives require verified
checksums and the same identity deduplication as current rows. Assistant rows
that OpenClaw writes under its own `openclaw` provider (delivery mirrors,
background `automation-result` rows, `command` replies, `gateway-injected` rows)
are transcript bookkeeping with zero usage, not inference. The run that produced
the text records its own provider usage, so they are excluded as placeholders;
a nonzero one is a coverage gap. Unsupported,
unreadable or conflicting evidence is a coverage gap, not zero usage.

### Native counter checks

For a standalone call, both input and output must be reported. Explicit zeros
are valid. Copies with the same stable identity and compatible metadata can
supply missing counters. A total alone cannot establish either side. OpenClaw
reports uncached input, so add cache reads and writes once. Codex includes
both in its prompt. For example, 4 uncached tokens, 6 cache reads, 1 cache
write and 100 output tokens total 111 in either format. Reasoning is part of
output. A missing side, conflicting total or impossible subset leaves coverage
incomplete, excludes the row from known charges and stops refresh before any
write. A broken cumulative checkpoint cannot serve as the next delta's baseline.

A cumulative Codex journal can start with a copy of the last snapshot
in a longer journal. The optional `origins` entries carry a transition
ID, its implicit-zero ID when applicable, and an opaque provider and
model tag. Identical IDs mark a confirmed reset. Even a repeated
nonzero snapshot with no new tokens can identify a truncated copy.
Include the preceding advancing checkpoint in the identity of an
unchanged nonzero observation. This keeps equal repeats on opposite sides
of a reset separate even at one timestamp. The first advance keeps its
original ID. When a reset repeats an entire sequence at the same clock,
number later occurrences of each identical positive transition within
that journal. Copies start their own count so a complete copy adds no
charge. A truncated journal can number identical resets differently.
If its initial total also appears as an increment, check its position
against every matching reset in the same thread, turn and millisecond.
Use the original turn for this comparison. A copy may lack the explicit
zero that gave another copy a local interval. Different import orders
must produce the same result. Conflicting turn assignments invalidate
the affected step. When the start is itself a reset, use the enclosing
journal's evidence.
Refuse the refresh if the reset counts leave the initial charge ambiguous.
Keep the subset counters each file actually reported at the endpoint.
If two advances reach the same input and output in the same thread,
turn and millisecond, a copy's local occurrence number cannot identify
which advance owns a missing cache or reasoning count. Exclude disputed
usage and refuse the refresh if merging copies would fill such a gap.
Identical copies still count once.
A repeat can share a timestamp with an earlier charge even if its own
increment has a different timestamp. Match each observation at its
recorded time and follow its physical predecessor to identify the charge.
One repeat on the same receipt day can complete the subset counts of
that increment. A neighboring repeat only constrains the interval.
Bind a same-day report to its increment within each file before comparing
copies. If a shortened file would assign that report to an earlier
increment across a reset, refuse the refresh.
When a standalone snapshot matches several physical observations, check
its subset counts against every candidate before folding the copy. A
missing field and an explicit zero differ. Changing file order must not
select which charge receives a late report.
When a file resumes at a repeated total, trace that observation to the
preceding increment before comparing it with later totals after a reset.
Follow the same predecessor through any ordinary increments between
the shared observation and the reset, including opaque ledger links.
Several files can form a loop when one file starts at another's last
total. Trace the reset through all shared physical steps, even when
the reset and the later increase are in different files. If more than
one order fits and the orders imply different initial charges, refuse
the refresh unless a continuous journal establishes the starting point.
For successive resets, compare each proposed start with the start of
the entire observed chain. A later reset alone cannot settle an earlier
choice between two possible copies.
Before removing copies, check the reset links, increments and proposed
matches together. If they form a cycle, exclude the disputed starts and
the steps that depend on the cycle. Refuse the refresh even when each
fragment on its own has valid counters. This also applies when no reset
was observed. Repeated totals in two or more files can identify each
other as copies. Check neighboring observations before folding any
rows so a cycle cannot erase every candidate for the initial charge.
If the clock crosses midnight and back during a reset, follow the
verified order of the checkpoints, including a shared step between
files. A neighboring reset can separate two equal totals on this day.
Its own usage stays on its recorded date.
An unchanged closing snapshot identifies its last advance. It cannot
prove that an earlier increment in another file came before the reset.
Trace the observed steps after the reset before removing any copies.
If two histories imply different first charges, exclude both and refuse
the refresh.
If a separate export has already merged that increment and the combined
history places the reset after its own successor, refuse the refresh.
If copies of that repeat disagree, check the last advancing step in the
same sequence even when the repeat belongs to a later turn. Exclude the
disputed usage and refuse the refresh.
Match the thread, turn, timestamp and both primary
endpoint counts. Check provider, model and optional endpoint evidence
before counting the longer journal's increment once. A leading zero alone
does not establish a reset. Distinct threads and confirmed resets retain
their own charges. Physical transition IDs stay in the export.
The optional fourth element of an origin is a rejection tag for the
thread and cumulative primary counts. An optional fifth element gives
the checkpoint time in epoch milliseconds within the exported interval.
For a confirmed reset the optional sixth element gives the start of the
interval in which the new sequence could have begun. Use the first zero
after nonzero usage or, for a direct decrease, the preceding observation.
Never expose a reset outside the export or substitute the receipt start.
Those counts span turns. If a prefix
and an apparent first step share an endpoint but the observation proving
the copy is missing, refuse ambiguous usage. A confirmed reset remains
independent. Optional `resetPairs` link the initial physical step to the
first advancing step after a reset observed in the same journal. A copy
can continue from that exact step. Before removing a suspected copy or
comparing equal totals, follow the verified chain across consecutive
resets, even when the clocks coincide. Apply this check before comparing
per-call totals with the increments in a mixed journal. When a file starts at a copied total, keep its
historical keys attached to the surviving step and trace the reset back
to the last advancing step, even through repeated totals. Preserve the
verified initial step in the export if the local start disappears.
Rebuild cross-file
relationships on each import from the original evidence. A matching amount or turn
alone cannot establish a reset. The optional `repeats` list
pairs a repeated step with packed older five-counter keys. Resolve these
only after all roots have supplied their reset evidence.

New cumulative-only ledger IDs use `nori-usage:g1.` and the unpadded
base64url encoding of the original 32-byte ID plus a 12-byte rejection
tag. Keep the physical ID for receipts and use the exact stored ID for
retries, including older entries. Per-call IDs stay identical whether
or not a cumulative journal is present. Mixed charges and confirmed reset
sequences can carry `:acp-end-` and the 24 hex digits of the endpoint tag
on the native reported agent label. When known, append a dot and the
signed offset in milliseconds from the reported row to the earliest
observation of its endpoint. A final `.r` marks a proven reset. In that
case the offset identifies the earliest of the reset boundary and the
observations through this step, including any repeated snapshots.
A timestamp inside that interval cannot prove an independent charge.
When a repeat and a confirmed reset end at the same instant in separate
journals, preserve the distinct transition preceding the repeat.
A mixed charge also carries `:acp-step-` and the full 64 hex digits of
the terminal transition ID immediately before `:acp-end-`. If calls
disappear but their cumulative history remains, refuse a new charge for
that transition even when it has a predecessor or follows a reset.
An older 24-digit prefix can only veto a write.

For each confirmed reset, the optional `ledgerResets` list pairs the digest
of the first advancing step after the reset with the digest of the last
advancing step before it. Follow these pairs and ordinary predecessor links
across files only where the exact physical step matches. A neighboring
charge is exempt from the equal-total check only if the path to the
initial step crosses at least one confirmed reset. A missing link, branch,
cycle or disagreement about a reset cannot establish independence. Other
charges still count against that check. These links never establish a
price or credit a row.
Native agent groupings can therefore split by endpoint and offset. The
daily receipt always uses the original agent label. No raw thread or
response ID is included.

For an appended mixed journal, use the complete set of calls validated
against its checkpoint sequence. Each new charge carries that sequence's
terminal tag, even when the first two calls already have ledger entries.
Only the historical-key ambiguity check uses a two-call sample. Prefer a
confirmed successor to its predecessor when timestamps disagree.
Record journal order before filtering copied checkpoints. If a copy
precedes a reset, trace the copy through any repeated snapshots to the
original increment. Preserve that ordering without adding the copied total.

A matching tag alone cannot establish ownership or pricing. If a longer
log disappears, an apparent first step at the same cumulative counts
cannot establish an independent charge by its timestamp alone. A repeat
may be backdated and arrive after the original charge. A later scan can
prove that the first step preceded a reset if the charged ID, endpoint
tag and accounting all match. Without that physical link, a separate
observation must strictly precede the earliest verified reset boundary.
Apply this rule both across roots and on retries. Keep the ledger intact.
Older entries or call-only writes without this evidence
cannot establish that link once the matching IDs disappear. Keep a reader
that recognizes tagged IDs when rolling back after the first such write.

同一线程、轮次、时间及输入输出终值相同的累计快照，可能是长日志的末条副本。
可选字段 `origins` 保存增量标识、适用时的零起点标识和供应商与模型的匿名标签。
两个标识相同表示已确认重置。非零累计值重复出现时，即使没有新增用量，也要核对截断副本。
对非零累计值的零增量观察，标识中加入前一次实际增量的标识。即使时间戳相同，也能区分
重置两侧的重复快照。首次实际增量沿用原标识。重置后若在同一毫秒再次出现完全相同
的增量序列，按该增量在单份日志内的出现次数区分后续记录。各副本独立计数，完整
副本不会增加费用。截短日志中相同重置的序号可能错位。若短文件的首个累计值也对应
其他文件中的增量，核对该起点与同一线程、轮次、毫秒内每次同值重置的先后关系。
比较时使用原始轮次。副本可能缺少另一份日志划分区间所用的归零记录，读取顺序
不应影响结果。若原始轮次互相矛盾，排除该步骤。起点本身也是重置时，使用包含
该起点的更完整日志核对。归属不明时拒绝刷新。
保留每份日志在累计端点实际报告的分项。若同一线程、轮次、毫秒内两次增量达到
相同的输入输出总量，不能只凭副本内的序号判断缺少的缓存或推理计数归哪一次。
此时若合并副本会补入缺失分项，排除争议用量并拒绝刷新。相同副本仍只计一次。
重复快照的时间可能与较早一笔费用相同，却与本次增量不同。按每次观察的
记录时间匹配，再沿日志前驱核对实际归属。同一账期日内，一次重复快照就能
补全对应增量的分项。邻日重复快照只用于约束区间。
先在各文件内把同日补报关联到对应增量，再核对副本。若截短文件把同一份补报
关联到重置前的另一笔增量，拒绝刷新。
独立快照能匹配多次观察时，合并前逐一核对各候选的分项。字段缺失与明确报告零
含义不同，不能由文件读取顺序决定哪一笔获得补报。
若另一份日志从重复快照续写，先回溯到前一次实际增量，再与重置后的终值核对。
若续写后先产生普通增量再重置，也要沿普通增量和账本中的匿名关联回溯到同一前驱。
多份日志首尾相接时可能形成循环。即使重置和后续增量分属不同文件，也要沿共享的
实际步骤追溯重置。如果多种顺序都成立却会计入不同的重置前首笔，必须由连续日志
证明起点，否则拒绝刷新。
连续重置时，要把每个推测的起点与整段实测历史的起点核对。后一次重置本身不能
消除前一次重置中哪条是副本的歧义。
删除副本前，一并核对重置关系、实际增量与拟合并的副本。若这些关联构成循环，
排除有争议的起点和依赖该循环的步骤。即使单独看每份日志的计数都有效，也要拒绝刷新。
没有重置时也要检查循环。多份文件中的重复累计可能互相指认为副本。合并前一并核对
邻日观察，避免所有候选首笔都被删除。
若重置时的时间戳跨过午夜又退回，按已核实的日志顺序判断，可通过文件间
共享的步骤衔接。邻日重置可以证明当日两次相同累计各自独立，重置步骤的用量
仍归记录所在日期。
重复末条只能指向上一次实际增量，不能证明另一文件中更早的增量发生在重置前。
删除副本前，先沿重置后实际记录的步骤核对顺序。若两份历史各自证明的首笔不同，
则排除两笔并拒绝刷新。
若单独导出时已经合并了该增量，合并历史后又发现重置指向自身后续的增量，则拒绝刷新。
重复快照的副本有冲突时，即使轮次已经改变，也要核对同一序列中最近的非零增量，
排除争议用量并拒绝刷新。
核对供应商、模型及分项后只计长日志中的一次增量。开头的零值本身不能证明重置。
独立线程和真实重置分别计量。导出保留增量标识。`origins` 第四项可带终值防重标签，
第五项可记录导出区间内的快照时间，单位为自 Unix 纪元起的毫秒数。
已确认重置的第六项可记录新序列可能开始的最早时间。显式归零取非零用量后的
首次归零时间，直接下降则取前一项观察时间。区间外的重置时间不导出，也不以
导出起点代替。
`resetPairs` 可记录同一日志的首个增量和确认重置后的首个非零增量的标识。
其他副本从同一步骤续写时，先沿实际前后关系核对连续重置，再去重并比较终值。
混合日志也要先完成这一步，再核对逐调用合计与累计增量。
文件以副本开头时，旧账本键随实际步骤保留。跨过重复终值追溯到重置前最后一次增量。
若合并后不再保留本文件的首条副本，导出中保留已核实的原始起点。
每次导入都从原始证据重新核对跨文件关系。即使时间和累计量相同，也保留重置前的
独立用量。仅计数或轮次相同不能证明重置。
`repeats` 保存重复步骤与旧五计数键，汇总各根重置证据后再核对。
`allocations` 可在第三项按严格递增顺序记录从零开始的步骤下标，表示同一日志、同一组
调用中后面还有非零增量。时间倒序时按日志顺序确定终值，重置前的计数不参与下一步相减。
若混合日志已经包含重置步骤，只核对其独立副本的终值和旧账本键，不再单独计价。

累计计数跨轮次延续，终值标签按线程及累计输入、输出生成。日志轮换后，前缀与单独的
起始快照终值相同但缺少证明副本的中间记录时，拒绝有歧义的写入。纯累计新账本键在
`nori-usage:g1.` 后用 base64url 编码完整 32 字节标识与 12 字节防重标签。逐调用记录
始终沿用原请求标识。混合日志和已确认重置的序列可在原生 agent 名称后附加
`:acp-end-`、24 位十六进制标签和时间差。时间差以点号分隔，单位为毫秒，
取该终值最早观察时间减去入账时间。末尾的 `.r` 表示已确认重置，此时时间差采用
重置边界与后续各步的最早时间，包含重复快照。落在该区间内的时间无法证明用量独立。
不同日志的重复快照和明确重置终值恰好同时出现时，保留重复快照之前的独立增量。
混合记录还在 `:acp-end-` 之前保留 `:acp-step-` 和末次增量标识的全部 64 位十六进制字符。
调用记录消失、累计记录仍在时，即使该增量有前驱或位于重置后，也拒绝再次入账。
旧版 24 位前缀只能阻止写入。可选字段 `ledgerResets` 依次保存重置后首个非零增量
和重置前最后一个非零增量的标识摘要。跨文件核对时，只有完全相同的步骤才能接续。
沿重置和普通增量的前驱回溯到首步，途中至少有一次已确认的重置，才能证明邻日账目独立。
缺失关联、分叉、循环或重置证据矛盾都不能证明独立。只有通过核验的后续增量可从同终值检查中排除，
其余同终值账目仍需核验。不能据此认领账目或推算价格。
原生账本按 agent
统计时可能分组。日报仍使用原名称，不含线程或响应原文。

混合日志追加调用后，按已核对的完整调用集合，为每笔新账保留相应序列的终值标签。
即使前两笔已经入账，也要检查后续调用。只在判断旧键是否有歧义时取两个候选。
时间戳与已确认的先后关系不一致时，以累计序列为准。
过滤累计副本前先记录文件内的顺序。若副本之后发生重置，沿重复快照追溯到原始增量，
保留该增量与重置的先后关系，不再计入副本的累计值。

重试沿用账本原键。标签仅可阻止重计，不能认领金额。重复快照的时间戳可能早于
首次入账的增量。新读到的完整日志可证明首步发生在重置前，但须核对已入账标识、
终值标签和计价字段。没有直接关联时，独立观察必须严格早于已确认的最早重置边界。
跨根读取和重试都遵循此规则，不改写账本。旧账和仅含调用的写入没有该标签，
若匹配键丢失，无法恢复该关联。首次写入新标识后，回退时须保留能识别该格式的读取逻辑。

Adding optional reasoning or cache counters cannot create
another charge. A protected version-one export may include `checkpointKeys`,
a bounded list of pairs of old and current opaque IDs for these rows. The
reader accepts older exports without this field. It reuses a reported old ID
only when it identifies one step and the accounting matches. Ambiguity or a
changed amount blocks refresh. No mapping is sent to Magpie. Use the updated
reader with the updated exporter so the old IDs are checked before writing.

The optional `turnKeys` list links a hashed thread and turn to an opaque
call or step ID when the two formats live in separate roots. To check either
order of adjacent receipts it includes keys up to 25 hours on each side,
covering a Los Angeles daylight-saving transition. These include possible
pre-upgrade IDs. The `invalidStep` and `invalidAdjacentStep` markers preserve
only opaque turn and checkpoint IDs. A broken step excludes linked calls,
their fallback copies and the delta that would use the broken baseline.
A separate neighboring call may own a neighboring step. The first valid
checkpoint after a break restores the baseline without creating a charge.
The `recoveryStep` and `adjacentRecoveryStep` markers distinguish this case
so later independent deltas remain visible. The `resumed` marker identifies
an increment from a baseline restored in the preceding 25 hours. Prefer a
selected increment. If only a response falls on the selected day, check
it against the preceding restored increment. An older call cannot own a
step after recovery.
The `earlier` marker identifies previous calls and steps. Each source marks
steps in its restored sequence with `continued`. For calls and continued
steps, `callWindows` and `recoveryWindows` carry opaque hashes of
aligned time blocks within the thread. Each lookup also requires the
same turn key. Repeated blocks can therefore compress across turns
without letting one turn match a different turn's recovery window. The reader checks the marker and size of
each block list. It includes a neighboring point only when it matches
every applicable recovery window for that turn. This selects the latest
recovery through the start of the day, excluding midnight itself. A short
copy cannot restore older capacity. When narrowing a wide export, use
the preceding call's dated block for this same test, even if the recovery
is in a different file. A call at the recovery instant counts toward the
restored interval. Distant ledger keys supply no capacity. Neighboring
timestamps stay private.
A selected increment establishes the restored sequence even when either
side lacks per-call records. Older steps cannot increase its capacity and
older calls cannot consume it. The reader still checks earlier ledger IDs.
Repeated snapshots and intervening increments preserve the restored
baseline's scope.

A verified zero after a nonzero increment starts a new sequence, even if
the turn ID stays the same. The reader chooses per-call records or cumulative
fallback separately in each sequence. A repeated reset still represents a
baseline. The optional `sequences` list identifies the original opaque turn,
the earlier sequence, and the portion of its interval inside the export.
Time blocks cover neighboring portions without exporting their timestamps.
Calls and checkpoints in other roots follow the same boundary, even
when the root with the reset has no copy of the checkpoint. The optional
`stepWindows` list pairs a physical transition ID with its opaque time
blocks. The reader checks the block length and requires each ID to name
a unique entry in the window list and a known transition. A continued
step reuses its recovery blocks. A daily selection uses the enclosing
file's inventory. A dated step beyond the daily 25-hour window retains
its ledger association without adding to the day's capacity.
A copy that stops before
the reset follows the matching physical step in the longer copy. Ledger
identities retain the original turn. Without a verified boundary, a late
response must still be checked against the earlier checkpoint.

Magpie queries whole calendar dates in UTC. Outside the 25-hour window,
but within those dates, each optional `ledgerGuards` entry carries an
opaque turn, the opposite record type, 12-byte prefixes of candidate
ledger IDs and the observation's 27 opaque time blocks. Use the same
half-open reset intervals across roots for these entries and for daily
rows. Cover the extra parts of each queried date in separate blocks.
A guard hit blocks refresh. It supplies no counters, timestamp, credit
or pricing evidence.
For a continuation outside the window, optional `ledgerLinks` pairs
carry separate digests of the full step and predecessor IDs. These
digests expose neither native request keys nor times or quantities.

Magpie 按 UTC 自然日查询。超出前后 25 小时但仍在查询日期内的记录，通过
可选的 `ledgerGuards` 提供匿名轮次、对应记录类型、账本标识的 12 字节前缀和
该次观察的 27 个匿名时间块。查询日期超出窗口的部分单独分块，与日内记录按同一套
左闭右开的重置区间跨根核对。命中只会阻止写入，不能提供计数、时间戳、抵扣或价格依据。
窗口外的续写关联可用 `ledgerLinks` 保存，分别对本步和前驱的完整标识取专用摘要，
不导出原生请求键、时间或计数。

The optional `priorGroups` field groups legacy IDs by neighboring step.
Readers also accept groups keyed by neighboring turn. For a delayed
snapshot, check both the declared turn and the active context used by
older collectors. Copies may have different active contexts, but still
represent one physical step. A neighboring step keeps its ledger keys
even if its journal also contains a per-call fragment outside this day.
The exporter keeps neighboring IDs on their own steps. The reader links
them to calls only after applying the reset boundaries from all files.
A reset between a call and a step allows both to be recorded. Without
that reset, the step and its historical IDs still guard against a second
charge in either date order.
When narrowing a wider export, retain the aliases of a neighboring
response if another source selects that response on this day.

For an isolated Codex export spanning Los Angeles dates, a per-call record
can displace a checkpoint on another day of the same turn. The optional
`receiptDays` array stores separate sanitized selections for the affected
full calendar days, including their coverage, constraints and ledger keys.
Always include the date of a displaced increment. Each root records
these dates before reconciliation, even if a second root contains the
same checkpoint. Another root may place
a reset between that step and the call that displaced it, even when the
call is beyond the daily lookup window.
A file with a reset may contain only the first few checkpoints in that
sequence. Its reported subset totals still constrain those steps. Check
the calls against all distinct increments in the aligned sequence,
counting a shared prefix once.
When a turn contains checkpoints and a call, include the receipt dates
that can see the call within the 25-hour window. Even if this file has
only one date, another file may supply an increment on a neighboring
date. A zero baseline contributes no charge or ledger key.
The scan also selects days that can see a call or checkpoint just outside
the export. The closest observation on either side determines which days
are in reach. Its timestamp stays private.
One response can have complete copies on separate Los Angeles dates.
Different timestamps still conflict when reading the entire interval.
For daily selection, each date must have one consistent timestamp and
independently complete input and output. All copies must agree on the
model and any shared counts. When several times belong to one response,
match each private window against reset boundaries independently.
All selections use one scan. A failed scan or a missing primary counter
prevents this fallback. At most 32 affected days can be projected per
export. A daily selection keeps candidate rows until the reader compares
turn identities and reset boundaries across all files. A call and a step
separated by a verified reset belong to independent intervals. If they
remain linked and one falls outside the daily 25-hour lookback or
lookahead, the reader blocks refresh.
This includes checkpoints visible only in a different daily selection.
For a neighbor beyond the enclosing interval, the reader compares missing
identities and opaque time blocks without exporting the neighbor's time.
Inside the enclosing interval, compare the originally reported call times
against both enclosing and daily reset intervals when combining files.
Match checkpoint identities in the same pass, even if only the enclosing
file includes a reset at or beyond the daily lookahead. Keep each file's
time with its own reference. Copies of one response can straddle a
reset, so sharing one timestamp across files can hide a ledger match.
Within a wide export, each dated call window points to one position
in the turn inventory and includes that observation's in-range time.
Keep the reference even when the response has no billable row. Only
a checkpoint identity includes its time, so a response ID alone cannot
assign a call to a reset interval. Out-of-range times stay private.
Match anonymous windows per observation in each file, in call order.
An earlier marker shares the following call's window. A dated copy
outside the closed intervals cannot inherit another copy's match.
Check each observation against all intervals that contain it across
the daily and enclosing views. Preserve gaps and separate reset identities. Files may omit different resets. When
several intervals cover the same call, the earliest confirmed reset
after the call closes its interval. A call at the reset belongs to
the next interval. For clipped intervals, the optional `resetWindows`
list identifies the closing instant by opaque blocks. A reset inside
the receipt day precedes a reset after the day. When both intervals
end at midnight in the daily view, compare their actual closing
instants. If one still lies inside the other interval, it closes first.
No neighboring timestamp is needed in the daily export. When the
order cannot be established, refuse the affected charges.
If a private call window appears in both views, it is outside the
enclosing export. It cannot inherit the time of a different copy with
the same response ID. Compare both the ID and the opaque window when
checking whether a private observation survived narrowing.

Two files may cover different dates. A time visible in one can fall in
the private part of the other. Wide ACP exports include opaque blocks
for the visible parts of reset intervals in segments of at most 25 hours.
The optional `datedCallWindows` list pairs each visible call reference
with its time and opaque blocks so the reader can match a private reset
in another file.
These blocks establish interval membership only. They supply no counters,
new ledger identities or timestamps outside the export.
A file with no matching daily selection retains its full key inventory.
Check those keys against the dates requested from the reported ledger.
Check each private observation separately, even if another copy of the
same response has a row in this file. The earlier marker applies only
to the call that follows it. Use the possible time range on that side
of the export. If the query cannot rule out a prior charge, exclude the
related row and refuse refresh. A reset separates counter intervals,
but copies of the same response still have one ledger ID. If a copy
lies outside the reported query dates, block a checkpoint linked to
that ID. In the other direction, block the response if a distant copy
could correspond to a checkpoint whose legacy keys cannot be checked.
Distant counts never enter the receipt.
The normal single-day scheduler needs no extra selections.

After checking ownership, freshness and the enclosing interval, the reader
checks the `receiptDigest` over the enclosing data and selections, then
uses only the exact matching day. This checksum detects inconsistent
copies. File permissions still establish trust. The whole interval keeps
its own reconciliation result. Existing exports without these fields
retain their original interpretation. The reader never infers a missing
row from an old export or combines a daily selection with its parent.

Above 4,096 selected alias pairs, `checkpointGroups` groups them by target
row instead of repeating the target in each pair. Each group uses canonical
base64 for the concatenated full 32-byte IDs. Readers also accept the original
`prior` and `checkpointKeys` entries. For more than 32 legacy counter combinations
per step, `legacyConflicts` separately indexes old variants whose primary counts
disagree with the step. It stores 12-byte prefixes grouped by opaque row or turn
ID. A hit, including a coincidental prefix match, can only block a refresh.
Reuse still requires the full identifier and identical accounting. The scheduler's
8 MB limit still applies.

For validation lists of at least 1 MiB, the exporter uses `packedConstraints`
if it reduces size. It contains the original byte count, a SHA-256 checksum
and base64-encoded Zstandard data. Only the projected lists are eligible.
Usage rows, ownership and interval remain in the original envelope. The reader
limits decompression to the declared size (at most 64 MiB), checks the exact
length and checksum, rejects duplicate or unexpected fields and applies the
same checks to each decoded list as to an uncompressed export.

When copies reveal a contradiction
only after import, the reader checks the affected interval against linked
calls on the selected day. A disputed endpoint cannot serve as the next
step's baseline, even if the conflicting copy stops at that endpoint.
Neighboring calls never become rows in the selected day.
An omitted reasoning field remains unknown across the protected boundary.
The optional `inclusiveInputs` list identifies Codex rows whose original
prompt count included cache reads and writes. Omitted cache subsets stay
unknown until the reader joins copies. The optional `explicitTotals` pairs
preserve the total or the equivalent constraint when both prompt conventions
are known. The optional `reasoningRanges`, `cacheReadRanges` and
`cacheWriteRanges` lists hold bounds with the opaque IDs they constrain.
When turns share several intervals, `sharedLimits` keeps their joint bounds
using local indices and capacities. Optional `checkpointRanges` preserve
the order of the selected increments with opaque step and turn IDs so
interleaved copies must also agree on intermediate checkpoints. The reader
combines the endpoints across copies and checks that the resulting increments
can satisfy the per-turn counts together. Across midnight, contributions
from earlier turns also reduce the allowance for the selected day.
Optional `allocations` tie each set of increments to its response IDs.
The optional third field lists zero-based step indices in strictly
increasing order. Each listed step has a later nonzero increment in
the same journal and allocation. This preserves physical order when
a counter decreases and timestamps run backwards. It never carries a
numerical baseline across a reset. A standalone copy of the reset step
retains its endpoint constraints and old ledger keys even when the mixed
allocation already accounts for its usage. A longer copy may add responses and increments together. Conflicting assignments
block refresh. For a closed interval spanning a receipt boundary, `boundaries`
preserves the connected intervals and the contribution each participating
turn can make to each interval. A turn cannot reuse the same allowance
in two intervals. Within the 25-hour window on each side, `turnLimits`
carries the known input and output token counts of neighboring calls as
upper bounds. It also preserves explicit totals, one-hour writes and a
flag for malformed or contradictory counters. The `adjacent` list carries explicit cache reads, cache writes
and reasoning counts. They use the same opaque call IDs so the reader can
combine fragments from different roots before checking a related interval.
When a neighboring ACP record has the same provider and response ID as a
selected native call, compare the counters even without a checkpoint
or turn ID. Without a turn or a local checkpoint, a response uses its own
opaque reference. If the thread has snapshots without a turn, the reader
keeps those snapshots and the corresponding calls together across files
and receipt boundaries. An explicit response model takes precedence.
Otherwise a delayed response uses the context of its own turn, even if
another turn has started. A malformed neighboring response ID leaves
only an opaque conflict marker for related checkpoint validation. It
cannot supply counts or match a response.
Each `turnLimits` and `adjacent` tuple may end with a response-specific
model hash. Conflicting known models block refresh. An absent model or an
older tuple without that hash can reveal a contradiction but cannot supply
a priced split. Only copies with matching model evidence can supply explicit
cache or reasoning subsets. Apply those verified subsets before checking
whether the call is complete enough to match a cumulative step. The
selected call still needs its own primary counts. Check the final priced prompt and total against the neighboring
counts again. For OpenClaw, an unverified cache split cannot supply the
difference between net input and the reported inclusive prompt. A conflicting copy
excludes the response and stops refresh. A copy of that response cannot
consume the same cumulative allowance twice.
For an incomplete neighboring call, a reported total less the known side
limits the other side. With neither side known, cache reads, writes and
reasoning share the total. The reader checks that the fragments fit within
the turn's input and output capacities separately, including the sum of
all linked calls with only one primary count. They need not account for every
token of the neighboring turn. When a selected day has only a cumulative
step and the related calls fall outside it, retain the selected step and
check it against the neighboring fragments. This applies within one journal
and across roots. A conflict excludes that step and prevents refresh. A
related call already recorded across midnight still blocks a second charge.
A selected call can likewise be checked against an adjacent step. A step
that may belong to a different call outside the day cannot, on its own,
constrain the selected call. These bounds cannot fill in missing primary
counts or establish prices.
Neither list includes the model, timestamp, raw identifiers or text.
Neighboring calls stay out of the receipt, pricing and Magpie writes.
An unrelated neighboring error does not invalidate the selected day.

The optional `endpoints` list links primary counter transitions by opaque predecessor
ID, preserving input and output increments and the reported start and end
counts for each subset. The optional `contextSteps` list preserves the
same constraints for neighboring checkpoints within the 25-hour window.
It lets the reader follow a sequence past midnight to an earlier known
endpoint. A wider export read for one day also treats the excluded steps
as constraints only. A step with zero input or output can close an interval.
A repeated snapshot with new subset evidence can also close it without
creating an extra charge. Missing endpoints remain null. Each reset starts
a new sequence. Explicit endpoints across several increments constrain
the whole interval. They cannot allocate the difference to an individual
response. Only matching endpoints of a single increment or its verified
reset can establish that increment's subset count.
Cache reads and writes share the input budget of each increment. A single
allocation must satisfy both cumulative intervals and per-turn call bounds,
even if their endpoints differ. The reader tightens the integer bounds,
checks a candidate allocation and limits the search for alternatives.
If it cannot establish feasibility within that limit, it marks a gap and
refuses the refresh. No candidate allocation sets prices or fills in missing
counts. A neighboring call's input and output limit its contribution even
when it reports no subsets.
The reader rechecks the bounds after joining sources, including when a
receipt covers only part of an export.
An unallocated cache total cannot be charged to the final step. These
checks stay inside the protected reader and exporter.
A shared turn alone cannot identify several calls as one step or supply
missing input or output for an individual call. Ambiguous matches block refresh.

Both dedicated Nori Codex account exports now include `acpx`, `codex_exec`,
`codex_cli_rs`, `codex-tui` and `nori-policy-check` at their exact private home paths.
No change to the protected exporter files is needed. Other roots retain their
configured originators (default `acpx`). For a shared Codex home, configure an
absolute `projectRoot` on the `codexRoots` entry and an explicit `originators`
list. Only sessions started within that project qualify. Another workstation
requires a separate trusted export. No personal home is automatically imported. The isolated ACP account retains
its private transcript permissions. Its exporter emits only usage metadata and
opaque deduplication keys; no prompts, responses or raw session IDs leave the
account. See [export configuration](../../../config/nori-codex-usage-export.example.json).
The sender's optional `sourceExports` invokes this fixed exporter as the named
account with `sudo -n -u`, feeds the fixed repository exporter to Node over stdin,
captures sanitized stdout and atomically writes a 0600
import file owned by the receipt runner. It does not grant new sudo rights or
relax transcript or checkout ACLs. The isolated account uses its already-installed
Node binary; no second copy of the exporter is installed. Export failure stops generation before sending; imports
must match the requested interval, expected owner and freshness limit.

Example optional fields in the private sender configuration:

```json
{
  "sourcesConfig": "/home/ubuntu/rein-agent/runtime/daily-agent-receipt/sources.json",
  "refreshSources": true,
  "sourceExports": [{
    "user": "nori-acp-pilot",
    "nodeExecutable": "/opt/nori-acp-pilot/node",
    "configPath": "/var/lib/nori-acp-pilot/usage-export.json",
    "outputPath": "/home/ubuntu/rein-agent/runtime/daily-agent-receipt/imports/acp.json"
  }]
}
```

`refreshSources: true` explicitly enables local accounting writes before
rendering, including sender previews. Calling the renderer directly remains
read-only; use it for a preview without ingestion. Refresh failures stop before
delivery. No provider request, route selection or price-setting change is needed.

The native daily schedule and durable delivery keys remain unchanged. Remove
these optional fields to restore gateway-only reporting; retain existing send
receipts and native reported history and mark the reduced coverage honestly.
Do not reset the Magpie ledger to undo a reporting configuration. Source collection, synthetic
tests, a production preview and an actual scheduled delivery are separate gates.
PR #78 deployed as `262878681fa6` at 2026-11-13 02:44:06 UTC with all four
services healthy. Private source configuration uses the actual receipt runner
UID (1001 on this host); isolated export/config permissions remain 0600. Native
backfill for November 5–11 accepted 94 records, then accepted 0 / skipped 94.
Seven daily previews and the integrated sender preview passed; provider/channel
configurations remained byte-for-byte unchanged. No correction was sent.

The corrected week totals 479 attempts, 14,520,939 tokens and $1.0706050245 known
estimated cost. Four unpriced records remain: three unresolved Bailian `auto`
attempts and one zero-token attempt marked unpriced by the native ledger.
The November 5 preview now includes OpenAI GPT-5.4 Mini and Codex auto-review;
the November 6 preview verifies the superscript/footnote. Evidence is private
under `runtime/daily-agent-receipt/coverage-preview/` and `coverage-refresh-*.json`.
The previous private sender configuration is retained as a timestamped
`config.before-coverage-*.json` for rollback. Restore it to disable supplemental
collection; retain the append-only ledger and all delivery history.

The original job completed successfully on November 12 at 09:00 LA and remains
enabled for November 13 at 09:00 LA. First scheduled delivery with the expanded
sources remains pending; manual preview is not scheduled-delivery acceptance.

## Existing gateway-only behavior and scope

At **07:30 America/Los_Angeles**, a native OpenClaw command automation renders
the **previous local calendar day** and sends its PNG to **#nori-alerts**
(`C0CG9BQQ4Q0`) using Nori's existing Slack account. The schedule and the data
window both use the IANA timezone, including 23/25-hour DST days. No model call
or image generation service is needed. The schedule is optional and removable.

Magpie's community [Day Card](https://github.com/magpie-community/plugins/tree/main/packages/day-card)
provides the reference receipt layout. The user chose a server adaptation of its
style and icons. Nori uses an independent SVG renderer with pinned `@resvg/resvg-js`,
not the stock desktop plugin's Canvas renderer. The desktop plugin requires Magpie
>=0.1.3427 and has no server export/scheduling interface; its native data groups by
Agent and truncates group lists. Nori retains its pinned gateway and reads complete
paginated `GET /v1/magpie/usage/requests` data with `via=through`.

The main body groups **Provider → model IDs**, with provider subtotals, brand icons
and USD estimates. Only providers/models with requests in the selected day appear.
Configured receipts show model tokens and costs. Aggregate total tokens, uncached input, output, cache-hit
percentage and the number of requests without a matched price appear at the bottom.
Unknown pricing remains an explicit configuration/data-quality gap, never a zero
price or an assertion that the model has no published API rate. Magpie's uncached input, cache reads and cache writes are combined once; reasoning
is already within output. Requests forwarded through multiple attempts remain
individual attempts. Direct session-log/reported usage is excluded so it cannot
duplicate gateway records. The configured receipt joins owned ACP evidence separately.

Magpie client names do not establish Nori internal Agent or Slack/Discord channel
attribution. There is no invented per-channel breakdown, streak, daily-average
comparison, subscription cash charge or missing usage estimate. No account,
credential, session identifier, request/response ID, prompt or error body is
written to the report. Only aggregate usage leaves the host.

## Native price mapping for the gateway-only diagnostic

The China `bailian-token-plan` preset in pinned Magpie has no catalog mapping.
The model `deepseek-v4.1-flash` is available in `alibaba-cn`, while maker fallback
cannot price this exact identifier in the inspected catalog. With no mapping or
price override, native usage rows report `priced: false`; that does not mean free.

New offline imports now default to `catalog: "alibaba-cn"`, preserving an existing
operator override (including an explicit empty catalog). This selects the China
API **reference price** for estimates and leaves the dedicated Token Plan endpoints,
credentials, selected models and subscription billing route intact. Existing live
profiles require a one-time native configuration update after deployment; code
updates do not overwrite private Magpie settings.

For the managed OCI profile, stop only `nori-router` to release its profile lock,
save a 0600 private rollback copy of `runtime/magpie/config/magpie/providers.json`,
and run as the service user from the active checkout:

```sh
.toolchain/node_modules/node/bin/node scripts/magpie.mjs --allow-subscription-accounts \
  provider set bailian-token-plan catalog=alibaba-cn
```

Always restart the router after the maintenance command, including on failure.
Verify the stored catalog, unchanged endpoint/key/model values, unchanged public
model inventory, service health and `priced: true` on the intended daily ledger.
Do not re-import credentials or edit the ledger to reprice historical requests.
For rollback, restore the prior catalog with the same native command (`catalog=`
when previously unset), retaining all other current provider fields and histories.

Magpie reads its [models.dev](https://models.dev/) catalog and computes costs through
its native pricer, including separate cache reads. The renderer does not inject
fallback rates. Catalog estimates use the prices available **at render time**;
they do not reconstruct historical exchange rates, time-of-day tariffs, discounts
or subscription cash charges. [Bailian's official model pricing](https://help.aliyun.com/zh/model-studio/deepseek-v4-1-flash)
includes busy/off-peak rates, which this static catalog estimate does not reproduce.
A deterministic native regression uses synthetic prices to prove missing mapping →
priced history → rollback, without inference or modifying ledger data.

## Local preview and checks

```sh
npm run toolchain:pnpm -- install --frozen-lockfile
npm run toolchain:pnpm -- exec node --test tests/daily-agent-receipt.test.mjs tests/daily-agent-receipt-delivery.test.mjs
npm run toolchain:pnpm -- exec node scripts/daily-agent-receipt.mjs --date 2026-11-11 \
  --timezone America/Los_Angeles --magpie-url http://127.0.0.1:3425 \
  --output-dir runtime/daily-agent-receipt/preview
```

The generator writes sanitized JSON, SVG and PNG. It performs no send. Use
`python3 scripts/send-daily-agent-receipt.py --config <private-config>` for an
integrated preview. Sending requires the explicit `--send` switch. A system
monospaced font is required; the OCI host has DejaVu Sans Mono. The receipt uses
English labels and the Slack caption explains scope in Chinese.

## Apply after the dedicated PR is merged and deployed

The user authorized this daily delivery and destination. Do not copy feature
code directly into production before the PR is applied. Use the normal merged-PR
deployment, then configure the existing native scheduler; no new systemd timer.

1. Verify the deployed revision and service health using the normal OCI runbook.
2. Verify Nori is a member of the exact target channel and its **active Slack bot
   token has `files:write`** as well as `chat:write`. Adding a Slack app OAuth
   scope requires updating its app configuration and reinstalling/reauthorizing
   it. Preserve existing credentials; update private secret storage if Slack
   issues a replacement. A different connected Slack user's upload ability is
   not evidence that Nori can upload.
3. Create `runtime/daily-agent-receipt/config.json` (0600) from
   [the example](../../../config/daily-agent-receipt.example.json). Verify all paths;
   it contains locators and destination IDs, not credentials. Place artifacts
   within the native Slack profile's `media` directory, already permitted by
   OpenClaw's local attachment boundary. No broad media-root expansion.
4. Run the integrated preview and inspect the image. Then perform one authorized
   `--send` for the previous day and read the image back in Slack. A dry run,
   synthetic test or successful upload reservation is not delivery acceptance.
5. Create the native automation below using the authenticated administrator CLI
   or Dashboard. Use its declaration key to converge rather than create duplicates.
   On trusted-proxy deployments, use the existing authenticated administration
   route; do not disable gateway authentication or edit the runtime database.

Example native CLI arguments on OCI (the host's normal authenticated CLI context):

```sh
.toolchain/node_modules/node/bin/node runtime/oci-deploy/slack.mjs cron add \
  --declaration-key nori-daily-agent-receipt-v1 \
  --name nori-daily-agent-receipt --agent main --session isolated \
  --description 'SA-OBS-02: previous LA calendar-day Magpie receipt to #nori-alerts' \
  --cron '30 7 * * *' --tz America/Los_Angeles --exact \
  --command-argv '["python3","/home/ubuntu/rein-agent/scripts/send-daily-agent-receipt.py","--config","/home/ubuntu/rein-agent/runtime/daily-agent-receipt/config.json","--send"]' \
  --command-cwd /home/ubuntu/rein-agent \
  --timeout-seconds 420 --no-output-timeout-seconds 420 --output-max-bytes 4096 \
  --no-deliver
```

`--no-deliver` suppresses the scheduler's extra text delivery; the command sends
the attachment through native `message send`. Existing native Cron failure
alerts remain inherited. Verify the saved job's enabled state, executor, exact
schedule/timezone, next execution and payload through the native inventory.
The first automatically scheduled successful delivery remains a separate check.

## Failures and alerts (OpenClaw 2026.11, #379)

The native cron failure alert (`cron.failureAlert`, `announce` to `#nori-alerts`) names the job; on
OpenClaw 2026.11.13 its cause reads `command exited with code 1` (receipts of the 11-18, 11-24 and
12-01 failures). The sender's stderr is the run's summary, under the alert's run-history link. A
failed run now says which stage failed (isolated export, native usage refresh,
rendering, delivery) and, for usage refresh, each incomplete source with a fixed reason. For example:
`Daily receipt failed: Native usage refresh failed; no receipt was sent. Nori usage export failed:
Incomplete owned usage coverage; refresh refused [slack=unavailable (…)]`. Paths, payloads and
provider replies are never printed. In the run receipt, `delivery_attempt_state` describes job
output, which is `delivery.mode: none` for this job. It is not the failure alert's status, which
is `lastFailureNotificationDeliveryStatus` in the job state.

OpenClaw 2026.11 cold storage keeps archived transcript events as `transcript_events` rows with
both payload columns NULL. Their payload lives in the session's cold archive. The usage exporter
skips those stub rows and requires every stub session to have a readable cold archive; otherwise
that source is incomplete and refresh refuses. Before #379 the exporter treated stubs as corrupt,
so every receipt from 2026-12-01 failed.

## Delivery evidence, retry and rollback

The sender uses a process lock and a durable record keyed by day and channel.
A confirmed send records the native Slack message timestamp or uploaded file ID;
repeated invocations then return `already-sent`. It records intent **before**
sending. A timeout/crash or an invalid/partial native result leaves `sending` or
`uncertain`, and reruns refuse to blindly send again. There is no exactly-once
claim across an external Slack call and a local filesystem write.

For `sending`/`uncertain`, read the target channel and the native outbound queue
first. If delivered, reconcile the local record with the real message/file ID.
If delivery was definitively not performed and no native recovery is pending,
archive that one local record and rerun the same date. Do not delete all history
or use a new day/key merely to bypass uncertainty. Generation failures happen
before any send intent and can be retried after fixing the underlying issue.

An explicitly authorized corrected report uses a stable revision, after reading
back the original delivery and verifying the corrected preview:

```sh
python3 scripts/send-daily-agent-receipt.py --config <private-config> \
  --date 2026-11-11 --revision pricing-v2
# Only after inspecting the preview, for the authorized correction:
python3 scripts/send-daily-agent-receipt.py --config <private-config> \
  --date 2026-11-11 --revision pricing-v2 --send
```

The caption marks the correction. State uses `<day>-<channel>-revision-<revision>.json`
and artifacts use `<day>/revisions/<revision>/`; original records and PNGs remain
intact. The same revision deduplicates; unresolved delivery must be reconciled
before sending a new revision. Never choose another revision to bypass uncertainty.
The daily Cron declaration keeps its original command without `--revision`.

Disable the one job with native `cron disable <job-id>` (or Dashboard) to stop
future sends. Inspect the stored state even if the native CLI reports a known
post-commit output-schema error; do not retry blindly. Preserve config, artifacts
and receipt records across deployment/restart. This change defines no automatic
deletion/retention policy. No gateway setting, provider, model or existing
automation needs to be removed for rollback.

## Verification status

PR #72 passed all CI, merged and deployed as `831093f8bba3ba70953bdde0cd14403cabf6815c`
on 2026-11-12 at 09:19:57 UTC. Following explicit user authorization, Slack app
reauthorization completed and the active host bot's scopes now include `files:write`
and `chat:write`; existing credentials remained valid. All four application services
passed deployment health checks. Private state and the previous release are retained.

The 0600 runtime config follows the example above. Native authenticated Gateway RPC
created declaration `nori-daily-agent-receipt-v1`, job
`bd36ddb1-8aef-4fa5-b89c-c160f51797ca`, enabled for exact 09:00 America/Los_Angeles.
On this trusted-proxy deployment, the maintenance client reused the installed
updater's authenticated proxy headers over the host's existing loopback route;
no trust setting or runtime database was modified directly.
A manual native `cron.run` succeeded (exit 0, 13.862 seconds) and sent the November 11
PNG as Nori. Sender state records file `F0CH51GJH8R`; Slack channel and file read-back
confirmed message `1794475251.025539` in `C0CG9BQQ4Q0`.
[Verification message](https://app.slack.com/archives/C0CG9BQQ4Q0/p1794475251025539).
`deliveryStatus=not-requested` refers to the deliberately disabled scheduler text;
the command's own native file delivery is confirmed separately.

Next scheduled execution: November 12, 2026 at 09:00 PST (17:00 UTC). It should skip
the already-sent November 11 receipt. The next new receipt is due November 13 at
09:00 PST. **First clock-triggered acceptance remains pending.**

Local full regression passed (1324 tests, 1322 pass, 2 existing skips) in a no-space
checkout; the original checkout exposed an existing encoded-path worker test failure.
Targeted Node 10/10, nested Python sender 6/6, scaffold and all PR CI passed.
Production image rendering was visually inspected. This does not complete #68,
channel/internal-agent attribution, Axiom dashboards or quota alerts.

## Provider-group layout follow-up — November 12, 2026

Owner: Codex. Status: **DEPLOYED / MANUAL LIVE VERIFIED**.
The user selected Day Card style/icon reuse with the existing server sender,
active-day groups only. [PR #75](https://github.com/rein-protocol-foundation/nori-agent/pull/75)
passed all CI and deployed as `33c44dc268b590acf1d92c8af7afeae1bf7ce9ae`
on November 12 at 10:38:56 UTC. Four app services passed health checks.
Targeted Node 13/13, direct Python sender 12/12, scaffold/diff and actual/synthetic
visual previews passed. Multi-provider, same-model/two-provider, >12 groups,
long-ID wrapping and icon rasterization are covered.

The November 11 production preview shows 44 requests, $0.0760, 1,207,998 tokens,
89.6% cache hits and 0 unpriced requests. Nori delivered `provider-v3`, file
`F0CH5NH47Q9`, message `1794480068.252469`; independent Slack channel/file read-back
confirmed it. [Corrected receipt](https://app.slack.com/archives/C0CG9BQQ4Q0/p1794480068252469).
Rerunning the same revision returned `already-sent`. Original, `pricing-v2` and
`provider-v3` records all remain `sent`; no original record or image was deleted.
The existing daily schedule is unchanged; first clock-triggered acceptance remains pending.

### Native price audit correction

`bailian-token-plan → alibaba-cn` and `openai → openai` were already configured,
including Qwen/DeepSeek and GPT Sol/Astra. An earlier direct catalog lookup wrongly
interpreted the absent `catalog` on `gemini` and `chatgpt-api` as missing prices.
These are stored subscription-account model selections, not custom API providers.
The pinned native `withPicks` does not merge a catalog override for them, and
`EffectivePriceIn` falls back to `MakerPrice` when no provider tariff applies.
Google/OpenAI maker prices already cover their current model IDs.

An attempted `provider set gemini catalog=google` returned nonzero; the maintenance
script restored the original providers file byte-for-byte and restarted Router.
No catalog change, provider endpoint change, credential change or model replacement
was retained. A subsequent isolated **native usage-ledger** audit used the original
public provider metadata/catalog and nonzero synthetic usage, without credentials
or inference. Native `usage --csv all` priced 10/11 configured provider/model entries
with **no added alias mappings**, including every still-served configured model.
This is stronger evidence than checking one catalog JSON key or invoking a CLI
lookup against an unavailable subscription account. No live usage was rewritten.

The only stale model entry is `gemini-3-pro-preview`: Google's
[model page](https://ai.google.dev/gemini-api/docs/models/gemini-3-pro-preview)
says it shut down on March 9, 2026; no live ledger request names it. Google's
[launch post](https://blog.google/innovation-and-ai/technology/developers-tools/gemini-3-developers/)
confirms its former basic input/output rates, but a complete verified historical
cache/context-tier configuration remains pending. Do not substitute another
model's price or silently remove the operator's selected model.

Three earlier ledger attempts record requested and served model as `auto`; those
fields do not identify the actual model and they lie outside November 11.
The native `priced` flag is also false on observed zero-token failed attempts.
The footer faithfully reports the flag; it does not assert that a model has no
published API rate. Unknown mappings/data must not become fabricated zero prices.
Native catalog mappings stay in private Magpie configuration. No broader SA-OBS-02 milestone is completed by this follow-up.

## Schedule recovery — November 18, 2026

SA-OBS-02 / #68; owner: Codex. Status: **SCHEDULE APPLIED; RETRY PATCH LOCAL**.
The operator selected 07:30 America/Los_Angeles instead of 09:00 to avoid the
09:00 news automation. Native authenticated `cron.update` changed the existing
job's schedule only to `30 7 * * *`, with zero stagger. Native read-back confirmed
it remains enabled, with the same command, 420-second timeout and delivery policy;
next execution is November 19 at 07:30 PST (15:30 UTC). The prior job definition
was saved privately for rollback. Existing send records were preserved. Historical
error status remains until another execution; changing a schedule is not a successful run.

The local collector patch additionally retries a changed pagination total once
from offset zero after one second, with a fixed reporting date and fresh rows,
identities and response IDs. Persistent instability still fails without artifacts;
authentication, malformed-data and delivery errors are not retried. This patch is
**not deployed**: runtime code follows the merged-PR deployment path above.
Targeted Node tests: 18/18, including the Python delivery regression wrapper.
Scaffold passed. No new Slack message was sent. The next clock-triggered delivery
remains pending; neither this recovery nor the local patch completes SA-OBS-02.

Live integrated preview also passed with the current production renderer: source export, usage refresh and PNG generation for November 17 completed without sending. Output was isolated under the private schedule-fix-preview directory; original artifacts and delivery state were preserved. This verifies generation outside the contention window, not the undeployed retry or next scheduled delivery.
