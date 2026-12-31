# Native task continuation

## Upgrades and missed replies

Restart preserves the original 24-hour recovery window after the task deadline.
When a task expires during downtime, the Slack deadline checker normally returns
available results to the original thread and records the receipt. If settlement
is still pending it can wake the owner once to report uncertainty. Without direct
delivery the owner keeps the existing recovery wake. Recovery never extends the
execution budget. Beyond the window, settlement checks and authorized status reads
remain available without originating a new timeout reply or investigation.

A human `stop` keeps native cancellation and settlement checks active but
suppresses the timeout notice and automatic Slack report. If the wait record
is still missing 15 minutes after the deadline, the Flow fails with
`outcome_unknown`, the attempt is `lost` and cancellation is `unconfirmed`.
A restart hint that covers only human stops asks for private checks and
`NO_REPLY`. A shared hint lists the other Flows eligible for reporting separately.
The development fallback also excludes links from Flows a human asked to stop.

An existing Slack report has a 24-hour automatic recovery window from creation or the
latest explicit retry. After that, automatic lookup and posting stop. An authorized
human can close the report or request a retry. A potentially accepted write still
requires explicit acceptance of duplicate risk.

## Completed task scope — November 19, 2026

The requested task lifecycle, indefinite server-side summaries with explicit deletion, and autonomous development acceptance are complete within the recorded scope. Owner Codex. Issues #58 and #60 are closed as completed. Production evidence covers same-owner restart recovery, reviewed continuation and bounded supplements, indefinite summary retrieval, deletion tombstones preventing resurrection after restart, and real Codex development with original-thread results and summary readback.

See [lifecycle and deletion acceptance](../../archive/agent/task-lifecycle-closeout-2026-11-17.md), [restart acceptance](../../archive/agent/task-continuation-live-2026-11-15.md), and [formal development-channel acceptance](slack-scheduler-compatibility.md#production-acceptance-on-november-19-2026). The earlier dated statuses below describe their original checkpoints. Broader product boundaries remain tracked in #65. Subsequent report-file access and blocked-result review work remains open in #132.


Tracking: SA-M2-01–06 / [#58](https://github.com/rein-protocol-foundation/nori-agent/issues/58).
Updated 2026-11-16, America/Los_Angeles. Owner: Codex (runtime-verified Astra Medium).
**CORE IMPLEMENTED; SCOPED LIVE RECOVERY ACCEPTED; CONTROL FOLLOW-UP LOCALLY VERIFIED.**
PRs #87–#91 already record [real two-task restart/supplement/delivery acceptance](../../archive/agent/task-continuation-live-2026-11-15.md).
The new [stop/change and budget handoff follow-up](task-continuation-controls.md) has separate local evidence.
Broader product acceptance remains open. The optional [retained summary adapter](task-summary-retention.md)
is locally verified; real-user retention/deletion acceptance remains pending.

## Opt-in native implementation

`plugins/rein-acp/continuation.mjs` adds a thin controller alongside M1. Enable
`taskLoop: true` and `continuation.enabled: true`; add `rein_continuation` to the parent's
existing tool policy. The [example](../../../config/slack-task-loop.example.json) leaves continuation
disabled. Turning it off preserves the existing M1 task-loop implementation; it does not cancel
accepted native work or delete native state. Re-enable to discover retained flows. Do not disable
it while relying on automatic continuation or stop-intent reconciliation.

No native channel, owner session, tool policy, memory or execution engine is replaced. State lives
only in public `tasks.async.managedFlows.stateJson`, or in the plugin-owned sqlite FlowStore when
`continuation.storage` is `sqlite` (below); native Task/Flow storage, session inventory,
system events/targeted `background-task` wakes and `sessions_spawn` remain authoritative. The
upstream keyed-store trust gate is neither used nor bypassed. No vendor changes, DBOS, scheduler,
separate history store, synthetic owner inventory or replacement sessions are introduced.

### Storage, wake and run-control adapters

Continuation and `rein_task` reach the host through three adapters, so the storage backend can change
without touching controller logic (#296). On the current pin (2026.9.5, with `api.runtime.tasks`)
RunControl uses native Tasks and behaviour is unchanged. Without `api.runtime.tasks` (OpenClaw
v2026.11.5 and later) the plugin selects the native RunControl described below.

| Adapter | File | Backend today | Contract |
| --- | --- | --- | --- |
| FlowStore | `plugins/rein-acp/flow-store.mjs` | native managed TaskFlow | Owner-scoped `create`, `get`, `list`; `apply(owner, flowId, expectedRevision, patch)` compare-and-set write returning `{ applied: true, flow }` or `{ applied: false, code }` (`revision_conflict`, `not_found`); `linkRun` |
| Waker | `plugins/rein-acp/waker.mjs` | `enqueueSystemEvent` + `requestHeartbeat` | Feature-detected per call. Upstream v2026.11.5 removed `requestHeartbeat` and added `enqueueSessionEvent`, which the Waker then uses |
| RunControl | `plugins/rein-acp/run-control.mjs` | native Tasks runs + `subagent.waitForRun`; without `api.runtime.tasks`, a spawn ledger + `waitForRun` + lifecycle facts | Owner- or tool-context-bound `resolve`, `get`, `cancel`; `waitForRun`. Selected by feature detection, never by version |

`tests/fixtures/flow-store-contract.mjs` holds the FlowStore contract (owner isolation,
compare-and-set conflicts, same-status terminal writes) that every backend must pass.

### Plugin-owned sqlite FlowStore

`continuation.storage: "sqlite"` moves Flow storage off native TaskFlow, which upstream removed
after 2026.9.5. The default stays `"taskflow"`.

- **Where:** `<stateDir>/rein-acp/continuation.sqlite`, opened through the public
  `openclaw/plugin-sdk/sqlite-runtime` worker. The directory is `0700`, the file is `0600`, and
  symlinks and hard links are refused. Retained summaries keep their own database.
- **Writes:** each Flow row carries its own `revision`. `apply` checks it and updates in one
  `BEGIN IMMEDIATE` transaction, so of several writers holding the same revision exactly one
  applies; the others get `revision_conflict`. Field rules follow native managed TaskFlow:
  - `setWaiting` reopens a Flow and clears `endedAt`;
  - `finish` and `fail` set `endedAt` (default now; `updatedAt` matches it) and clear `waitJson`;
  - an omitted field keeps its stored value.
- **Listing:** newest first, then by `flowId`, the same order as the native async TaskFlow list.
- **Origin:** `requesterOrigin` keeps `channel`, `to`, `accountId` and `threadId`, trimmed, with
  the channel and account ID lowercased.
- **Known differences from native:** new Flows start at revision 1, where native starts at 0. The
  controller only compares revisions, so this has no effect. Pruning also skips native's check for
  pending child tasks; that check matters only for a stopped Flow whose run is still live 7 days
  after the Flow ended.
- **Retention:** terminal rows expire 7 days after they end, matching native TaskFlow, and are
  pruned at most hourly. Waiting Flows never expire.
- **Import:** before the first operation, the store copies existing continuation Flows (controller
  `rein/task-continuation`) from native TaskFlow for every session in the agent's inventory. It
  keeps their `flowId`, `revision` and `stateJson`, skips rows past retention, never overwrites an
  existing row and never writes to native TaskFlow. Malformed rows are counted and left in
  TaskFlow. A marker row (`meta.taskflow_import_v1`, with counts) stops later runs. If the import
  fails, the store logs a warning, serves no operation and retries on the next one. The count
  covers only continuation Flows owned by sessions in the current inventory. Without native
  TaskFlow (a later OpenClaw build) and without a marker, the store logs a warning and imports
  nothing. Switch to sqlite and check the marker counts **before** bumping the OpenClaw pin.
- **Run links:** a plugin-owned Flow has no native run projection, so `linkRun` is absent and
  attempts keep their exact run and child references. `linked` and
  `linkage: "terminal_reference_only"` appear only on TaskFlow-backed Flows.

**Rollback:** set `storage` back to `"taskflow"`. Rolling back the plugin code to before the
adapters has the same effect. The sqlite file keeps everything, but the controller then sees
native TaskFlow exactly as it was at cutover:
- Flows created after the switch are invisible.
- An imported Flow that was waiting at cutover and finished in sqlite is waiting again in native
  TaskFlow, possibly with an old `awaiting_slack_receipt` report. The next gateway start can wake
  or re-settle it.

Stopping or finishing a Flow in sqlite before a rollback does not help, because that is exactly
what leaves its native copy waiting. After a rollback, stop each such Flow through
`rein_continuation` under `taskflow` storage, or accept one recovery wake per Flow. Slack history
lookup still prevents a second report for a reply that was already posted.

To switch back to sqlite later, delete the `taskflow_import_v1` marker row first so that Flows
created natively in the meantime are imported. The import never overwrites an existing row: for a
Flow that was already in sqlite, any change made to it natively during the rollback is lost and
the older sqlite copy wins.

On a build without native TaskFlow and without a marker, the warning repeats on every gateway
start. To silence it after confirming there is nothing to import, insert the marker by hand:
`INSERT INTO meta VALUES ('taskflow_import_v1', '{"manual":true}')`.

Back up `continuation.sqlite` together with its `-wal` file, or with `sqlite3 .backup`.

**Verification:**
- `tests/task-continuation-sqlite.test.mjs` runs the whole continuation suite on the sqlite store.
  It skips only the two tests about native projection links.
- `tests/flow-store-sqlite.test.mjs` covers the store contract, concurrency, restart, retention and
  import.
- `tests/flow-store-sqlite.test.mjs` also has a write that waits on a second connection holding
  the database write lock.
- `node scripts/verify-acp-settlement.mjs --flow-store=sqlite [--slack-report-restart]` exercises
  the real pinned gateway. `--flow-store=import --slack-report-restart` runs the first gateway on
  native TaskFlow and the second on sqlite. The waiting Flow is imported from real native rows and
  must finish its Slack report on the imported revision.

### Native RunControl without native Tasks

OpenClaw v2026.11.5 removed `api.runtime.tasks` (Tasks/TaskFlow) and `system.requestHeartbeat`
(openclaw#159179). When `api.runtime.tasks` is absent, `index.ts` selects `createNativeRunControl`
and the sqlite FlowStore. If `continuation.storage` is still `"taskflow"` there, it logs a warning
and uses sqlite anyway, because TaskFlow cannot work on such a build. With `api.runtime.tasks`
present nothing changes.

- **Spawn ledger.** `after_tool_call` records every accepted `sessions_spawn` receipt of the
  configured controller agent before continuation reconciles it: `runId`, `childSessionKey`, owner
  `ctx.sessionKey` and agent, runtime (`params.runtime ?? "subagent"`), child agent, task text and the
  time it was recorded. Rows live in a `spawns` table in `continuation.sqlite`. The table is
  additive and the schema version stays 1, so older plugin code still opens the file. Rows are
  pruned 30 days after the run ended (or was recorded, if it never ended).
- **Records.** `resolve(token)` and `get(id)` accept the run id or child session key and return
  `{ id: runId, runId, childSessionKey, ownerKey, scope: "session", runtime, agentId, title, status,
  startedAt, endedAt, terminalOutcome?, terminalSummary?, error? }`. Every lookup is scoped to the
  owner session (and agent), so a token never resolves another owner's run. `id` is the run id;
  there is no separate task id. `startedAt` is the ledger time and is left out once it postdates the end.
- **Status.** Until a run is terminal, each lookup calls `subagent.waitForRun({ runId, timeoutMs: 0 })`.
  Mapping, conservative:
  - no `endedAt`, `pending`, wait timeout, `yielded`, `pendingError`, a transport error, a foreign
    `runId` or a throwing wait: `running`;
  - stop reason `restart`, whatever the status: `cancelled`;
  - `ok` with `endedAt`: `succeeded`, or `failed` with `livenessState: "abandoned"`;
  - `error` with stop reason `aborted`, `rpc`, `stop` or `superseded`: `cancelled`;
  - `error` with `livenessState: "blocked"`: `succeeded` with `terminalOutcome: "blocked"`, as the
    2026.9.5 task record reported a blocked deliverable. It can only be reviewed as blocked;
  - other `error`: `failed`; `timeout` with `endedAt`: `timed_out`.
  The settled ACP lifecycle facts that continuation already captures are recorded too. A fact
  that arrives before its receipt is held in memory and applied when the receipt is ledgered. The
  first terminal observation is saved and never changed, so it survives a restart and a later wait
  cache loss. A blocked wait (`error` with `livenessState: "blocked"`) counts as settled.
- **Attempts from 2026.9.5.** An ACP attempt may pin a 9.5 Task id, and its run has no ledger row.
  Continuation looks the run up by run id and accepts the native record (`id === runId`) in place of
  the old pinned id. When the ledger has no row, the attempt's own accepted receipt (run id, child
  session key, owner) is adopted into the ledger. Its status still depends on whether 11.13's
  `agent.wait` knows the run; see the cutover step below.
- **Cancellation (capability downgrade accepted by the owner).** The plugin cannot cancel a run.
  `cancel()` never throws and returns `{ cancelled: false, reason: "model_cancel_required", runId,
  instruction }`. Continuation records `attempts[].cancellation = { status: "pending", reason:
  "model_cancel_required", runId, instruction }` and keeps the Flow in `cancellation_pending`.
  The prompt and the `rein_continuation`/`rein_task` stop and change results tell the model to call
  the native `subagents` tool with `action: "cancel"` and `runId` (11.13 takes `runId`; 2026.9.5 took
  `taskId`). `before_tool_call` allows exactly that call: `runId` as the only selector, for the last
  attempt of a Flow whose stop is pending, after the source authority check. Every other managed
  cancel stays blocked, including `runIds`, `taskId`, a broad cancel and `rein_task` on the run. In
  a development channel, where `subagents` is otherwise denied, task-loop allows the same exact call,
  and also a run that `rein_task stop`/`change` left pending. Settlement is then observed through
  `waitForRun` or lifecycle as before. `rein_task change` can be called again for the same run in the
  same turn to confirm settlement and receive the replacement task. `rein_task stop`/`change` on a run
  that already ended does not ask for a cancel: a cancelled end is confirmed, any other end is
  reported as `cancellation_failed` with "nothing was cancelled". A plugin cancel API is requested
  upstream in [openclaw/openclaw#209813](https://github.com/openclaw/openclaw/issues/209813).
- **Wakes.** On 11.13 every plugin session event arrives with `inputProvenance { kind:
  "internal_system", sourceTool: "plugin" }`, including Slack block actions and modal submits. Such a
  turn therefore counts as a native wake only when it is one of ours. The Waker records each
  session-event wake it issues (session key, time) for 5 minutes. A `plugin` turn consumes one
  pending record for its session. The verdict is kept per run id for an hour. OpenClaw fires
  `agent_end` once per attempt, and a retried attempt keeps the same run id, so the verdict is
  never dropped at `agent_end`. Every hook and every retried attempt of that run agrees, and a wake
  admits exactly one run.
  Continuation admission, the task-loop review prompt, the development assignment check and the
  #291 wake guard all use it. `background-task` (2026.9.5) is unchanged.

  A wake the host refuses (`accepted.ok === false`), or one that settles without starting a turn,
  is released straight away. Records are matched first in, first out per session, not to their own
  turn. Two cases can therefore admit the wrong `plugin` turn in the same session until the record
  expires after 5 minutes:
  - the host merges two of our wakes into one turn, leaving one record unused;
  - a `plugin` turn queued before a wake runs after it and takes the wake.

  **Stale review wakes (#350).** The review wake (`rein-continuation-review`) is queued when an ACP run
  settles. The completion turn may review and report the Flow first, and on 11.13 the wake can then run
  minutes later, behind ACP relay follow-ups. A Flow counts as settled for its review wake when:
  - it has its Slack report; or
  - its latest attempt has a review whose phase is not `ready`/`prepared`.

  A `continue` review still needs the owner turn to delegate the supplement. A Flow the host ended
  without a review of its latest attempt still needs a turn to report it. An example is a deadline stop
  after an earlier `continue` review, whose `report` is still that older review.

  Two layers keep a settled Flow's review wake silent:
  - **Withdrawal before it runs (the main layer).** Each Waker record keeps its `SessionEventReceipt`,
    `contextKey` and Flow ids. A Flow write that settles the Flow withdraws only that Flow's pending
    review wakes with `receipt.cancel()`. On 11.13 this aborts an occurrence the host has not started,
    and the record is then released; the cancelled settlement is not logged as a failure. A wake whose
    turn already started cannot be withdrawn and stays claimable.
  - **Recheck when it runs.** The admitted turn reports the record it consumed (`wakeOf(runId)`). The
    turn is stale only if all of the following hold:
    - every non-blank line of its prompt is one of our review-wake lines (`ACP run <run> settled for
      flow <id>. Use rein_continuation status ...`, optionally after a host `[...]` stamp), and those
      lines name the record's Flows;
    - every Flow named in the prompt and in the record is settled. A turn into which the host merged
      several wakes stays normal while any of its Flows still needs review;
    - prompt text is available. Without it the turn fails open and runs normally.

    A stale turn's prompt asks for exactly `NO_REPLY`, with no tools, and every tool call is blocked.
    Its output is cancelled only where 11.13 passes the run id:
    - `reply_payload_sending` on the direct session-event dispatch path;
    - `message_sending` only inside a group-thread dispatch (kept as future-proofing).

    A wake queued behind an active run is delivered through `routeReply` without a run id, so on that
    path only the `NO_REPLY` prompt and the blocked tools apply.

  No `before_agent_run` block is used, because 11.13 would post a "could not be sent" notice. #282 still
  applies: a completed Flow never wakes, and a waiting Flow wakes at most once.
- **Evidence for lifecycle-settled runs.** A settled lifecycle event carries no reply or error
  text. When an event settles a run before any `agent.wait` lookup, later lookups read
  `agent.wait` and save the reply or error text into the ledger.
  - **Verdict:** status, end time and blocked outcome never change.
  - **Which snapshot:** evidence comes only from a terminal snapshot whose status and blocked
    outcome agree with the verdict. Nothing already saved is overwritten.
  - **Where error text goes:** backfilled error text is kept as `evidenceError`, apart from
    `error`, because continuation's settlement key hashes the verdict's own error.
  - **When reading stops:** 11.13 answers an expired run the same way as a running one, so reading
    stops 10 minutes after the run ended, not on any particular answer. A wait that throws is
    retried on a later lookup.
- **Tool Search envelope.** 11.13 renamed the dispatch tool `tool_call` to `dispatch_action`, with the
  same `{ id: "openclaw:core:<tool>", args }` shape and the same canonical inner hook.
  `plugins/rein-acp/tool-envelope.mjs` (`DISPATCH_TOOL_NAMES`, `isDispatchEnvelope`, `unwrapToolEvent`)
  handles both names for continuation and task-loop.

**Known differences from native Tasks:**
- A run that ended while nothing observed it, and whose `agent.wait` record is gone after a restart,
  stays `running`. Its Flow reaches its deadline and then `cancellation_pending`. The model's native
  cancel result is not fed back into the Flow. If `agent.wait` still has no record 15 minutes after
  the deadline, the Flow ends as `outcome_unknown` (attempt `nativeStatus: "lost"`, cancellation
  `unconfirmed`) instead of waiting forever. 2026.9.5's durable task record has no counterpart.
- A blocked verdict that 2026.9.5 recorded only on the task record, with a clean `ok` run end, is
  not visible. Only `livenessState: "blocked"` is.
- A lifecycle fact is the run state itself, so it cannot contradict a separate task record.

**Cutover (bump from 2026.9.5):** before bumping the pin, let every non-terminal Flow finish, or
stop it under 2026.9.5. Runs still in flight at the bump have only their attempt's receipt;
11.13 may not know them, so they can end as `outcome_unknown` after their deadline. Switch to
`continuation.storage: "sqlite"` and check the import marker before the bump, as above.

**Verification:**
- `tests/run-control-native.test.mjs` covers ledger persistence across restart, owner isolation,
  the wait mapping, early lifecycle facts, the non-throwing cancel, the exact-runId allowance in
  continuation and task-loop, `rein_task` stop/change (including a run that already ended), plugin
  wakes (a Slack-interaction-like `plugin` turn is refused, a matching wake is admitted once), a
  change rejecting the old run's late success, the allowance surviving a restart, the deadline exit,
  a 2026.9.5 attempt resolving natively, and plugin selection. `tests/tool-envelope.test.mjs` covers
  both dispatch names.
- `tests/task-continuation-native.test.mjs` runs the continuation suite on sqlite plus the native
  RunControl. Status lookups read the suite's synthetic task records as the host's run state;
  settlement waits use each test's own `waitForRun`. 24 tests are skipped with a reason each (see
  `tests/fixtures/native-run-control.mjs`): they need plugin cancellation, a task id distinct from the
  run id, a task record that contradicts `agent.wait`, or races injected into the native Tasks
  binding. Two are the sqlite projection skips.
- `node scripts/verify-acp-settlement.mjs --flow-store=sqlite` uses the native RunControl when the
  gateway has no `api.runtime.tasks`; set `REIN_TEST_OPENCLAW` to a checkout laid out as
  `<dir>/vendor/openclaw` with `<dir>/plugins/rein-router/node_modules/openclaw`.

`rein_continuation` provides:

- `begin`: current trusted human intake records full goal/criteria, source session UUID and native
  audience, runtime, scope revision and immutable attempt/deadline/no-progress limits. Defaults are
  four attempts, two reviews without progress, one hour, and sixteen concurrent flows per owner;
  operators can configure bounded values for new flows. Existing flow limits never reset.
- `delegate`: prepares an exact scope-labelled assignment. The canonical native spawn hook records
  launch custody before admission; accepted receipts retain actual run/session IDs. Native `runTask`
  associates active canonical backing without replacing its identity. When the first observation
  is already terminal, it preserves actual task/run/child references as `terminal_reference_only`
  without creating a new active projection or claiming `linked: true`. A missing receipt/backing
  blocks retries; it never fabricates a run or infers a failed launch from an observation gap.
- `status`: reads native evidence and reconciles runs, stop/change intent and deadlines. Native
  settlement evidence is required before replacement readiness; see the pinned durable subagent
  proofs below. ACP still requires a terminal `waitForRun` observation. Listing all flows now reconciles
  each authorized flow, including pending stop intent, rather than returning stale state.
- `review`: compares current-scope criteria with actual settled terminal evidence. A semantic model
  review records result/gaps/effect certainty. Complete requires succeeded native backing, no gaps
  and known effects; continue permits a bounded supplement for concrete gaps. Uncertain effects or
  exhausted limits produce a partial handoff rather than another launch. No-progress evidence uses
  native summary fingerprints as well as the reviewer's explicit progress assessment.
- `stop` / `change`: persist stop intent before cancellation. Change advances scope immediately,
  retires unlaunched old assignments and preserves all counters/deadline. Old attempt evidence stays
  associated with its old revision; a previous report cannot become success for the revised goal.

The existing M1 ACP gate still enforces the fixed harness/cwd and one-shot arguments. Managed
run controls cannot bypass durable intent through raw stop/steer; controls for identifiable unmanaged
M1 runs remain available. Native children retain their inherited tool surface.

## Recovery, audience and delivery

Production discovery uses `agent.session.listSessionEntries({agentId, readOnly:true})`, whose
public rows contain `{sessionKey, entry}`. Only this controller's native managed flows with the
configured account/channel audience and matching saved source session UUID are visible. Current
human controls recheck the current member; senderless background work rechecks the saved source's
current trusted membership without adding a fictional sender to the native wake. Changed session
UUIDs, missing native backing and unavailable authority fail closed. Business-tool authority is
still checked by its own backend boundary.

Ordinary startup shares source-authority lookups only inside that hook, groups one native hint per
owner and reads no transcript/history. Admission similarly prepares the complete authorized flow
inventory with parallel per-source checks; it does not wait for cancellation inside the admission
hook. The model must call current `status` to reconcile before review/work. Durable flow inventory
is the source of pending task results when host events coalesce or hints disappear. There is no
per-flow serialized wake queue.

The user accepts a combined reply within the same native owner/audience. Every pending flow must
remain represented with its identity, scope, result and gaps; thread is a preferred reply route,
not a separate owner boundary. The adapter does not claim each original thread received the
combined answer. It never marks a report delivered from `agent_end`. Completed, stopped and limited
reports remain `pending_or_uncertain`. Since #282 they are not replayed by restart recovery (see
below). Authorized status reads remain available while native retention keeps the Flow.
Exactly-once parent delivery is not established by the public evidence available here.

Restart recovery is bounded (#282, owner decision 2026-12-01).
- Only `waiting` Flows are considered. Terminal Flows (succeeded, failed, cancelled or lost)
  never wake their owner on gateway start, whatever their age or report. Startup cost therefore stays flat as completed Flows accumulate.
- A waiting Flow gets at most one ordinary recovery hint in its lifetime. Before the wake, startup saves
  `stateJson.recoveryWake = {at}` through the same-status `setWaiting` mutation, and later starts
  skip any marked Flow.
- A never-recovered waiting Flow whose deadline is more than 24 hours old is not woken.
- If the marker cannot be saved, the failure is logged and the wake still happens. The window
  bounds any repeats.
- Use `active` for the full active inventory and scoped `status` to reconcile deadlines,
  late results and terminal reports. Restart does not replay terminal reports.
- The marker refreshes the Flow's `updatedAt`, so native `tasks audit` reports `stale_waiting`
  later for that Flow.
- Startup no longer retries opt-in summary retention for terminal Flows. A failed retention is
  retried by the next authorized `status` call while native retention keeps the Flow.

Before this change, every waiting Flow and every terminal Flow that still carried a report woke
its owner on every gateway start. On 2026-12-01, five stale owner sessions cost about 4.9M tokens
on a single restart.

### Startup overview

With continuation enabled, `continuation.startupOverview` defaults to true. Only tasks that pass
source and session checks contribute to counts, phases or previews. Current ACP reviews named
by a review wake come first, followed by stops or changes, missing report or file receipts,
then other active work. Within a group, the latest recorded transition comes first, with Flow
ID in ascending code-unit order for ties. Recovery bookkeeping and goal text never set priority.
A recorded attempt to deliver proves no receipt.

`indexBytes` measures the serialized JSON in UTF-8, up to 4,096 bytes including the lookup
hint and omitted count. Native cancellation instructions and IDs of omitted stops or changes
remain outside that budget, including unresolved cancellations on terminal Flows. Run
`rein_continuation active` for all active IDs and `status` with the selected `flow` before acting.
Set `continuation.startupOverview` to false to restore the full preview array. This switch
does not change capacity, queueing, execution, storage, authorization or either lookup.

### Outstanding ACP reviews

When continuation is enabled, newly prepared ACP attempts opt into review recovery by default.
A confirmed native lifecycle settlement and its first wake reservation share one Flow revision.
The event ID binds the owner, Flow, scope revision, run, settlement fingerprint and outcome.
Startup retries a pending review independently of the ordinary hint. It verifies the current
requester, session, original audience and native task before reserving another wake with the
expected revision. A stop, scope change, expired deadline, missing authorization or mismatched
backing prevents recovery. A pure review turn for stale work stays silent.

Inspect `attempts[].settlement.reviewWake` via authorized `status`. Each reservation records
a time and fixed cause. The limit is three including the initial wake and reservations lost
before enqueue. A queue failure schedules another check after 30 seconds. Otherwise an
uncommitted review is checked after five minutes. Restart can use a remaining reservation
immediately. The final reservation sets `exhausted`, so further starts cannot spend more.
An authorized owner can still inspect and review a current attempt. Only the revision that
saves the review writes `consumed`, including a decision to continue. Delivery remains with
the existing Slack receipt path. A wake or queue acknowledgment proves neither review nor delivery.

Set `continuation.reviewRecovery` to `false` to keep the initial lifecycle wake, ordinary
startup, active/status and direct receipt handling without review retries. Existing attempts
without the opt-in marker never acquire retries through migration.

## Remaining native limitations

- **SA-M2-06 now has an opt-in retained-copy implementation:** the owner selected indefinite server
  retention on November 16. Public native worker storage keeps minimal new terminal summaries;
  see [retention scope and verification](task-summary-retention.md). Native Flow cleanup remains
  seven days and has no full-copy delete API. Explicit deletion clears only the retained copy;
  native Task/Flow, Slack/chat, files and backups remain. Real-user acceptance is pending.
- Native launch and flow revision are not one atomic transaction. The canonical pre-launch hook
  rechecks scope/stop after reservation; a stop racing native admission can still admit work before
  the accepted receipt is reconciled and cancelled. A crash before receipt persistence leaves an
  unknown outcome and blocks retry. This is not proof of zero post-stop execution or zero effects.
- Research native `runTimeoutSeconds` is capped by the remaining deadline. ACP's M1 public launch
  surface has no equivalent timeout argument in this adapter; its deadline is enforced when
  native events/status/restart reconciliation occurs, not by a hard wall-clock shutdown timer.
  Native cancellation/settlement uncertainty remains visible. No scheduler was added to hide this.
- Semantic criteria/progress review is model-dependent. Static checks cannot establish successful
  real-model supplementation, cancellation races, restart recovery or real-user delivery. All
  product boxes stay open. Prior synthetic seam evidence below is historical evidence only.

## Late terminal backing reconciliation — 2026-11-16

A fast native run can finish before the controller first reconciles its accepted receipt. The
pinned public managed Flow `runTask` operation creates queued/running projections only and
refuses a new active projection for already-terminal canonical backing. Calling it in that case
previously stranded status/review with `Task backing ownership could not be verified.`

The controller now skips projection creation only when its existing owner-scoped native resolver
already returns the exact captured session owner, run ID, child session key and runtime with a
terminal status. It retains the actual canonical task ID and run references in the public Flow
`stateJson`, records `linkage: "terminal_reference_only"`, and leaves `linked` unset. The public
managed Flow state/finish contract supports controller JSON and does not require a child projection.
No eager launch, status fabrication, ownership widening or fallback from a refused link is added.
An attempted link against an observed active backing still surfaces every native refusal.

Reference-only linkage is not settlement or product completion. Review still requires the existing
native settlement evidence, current authority, current scope, known effects and completed criteria.
A succeeded native ACP record with `terminalOutcome: "blocked"` still cannot complete the goal.
ACP has no new durable-success fallback: if a Gateway restart loses the native process-local wait
observation and no accepted settlement proof was previously persisted, the run remains unreviewable
until the existing authoritative wait contract supplies sufficient evidence. Preserve the old Flow
and report this uncertainty; do not infer settlement from a retained task ID or start a duplicate.

The new fast-completion regression failed before the fix with the same link refusal. After the fix,
73 focused tests passed with zero failures/skips across continuation, retained-summary, task-loop
and ACP suites. New checks cover both ACP and subagent terminal-before-reconciliation, honest
reference-only linkage across controller restart, foreign owner/scope/run/child/runtime rejection,
unavailable or conflicting ACP wait evidence and unchanged active-link refusal. Existing scope,
blocked-outcome, cancellation and authorization regressions remain in the passing suite.

The worker’s first two isolated actual-Gateway native-race probes failed. The first fixture failed to load
because its scratch fetch shim duplicated a helper declaration. The second loaded and dispatched
synthetic ingress/model tools, but lacked an accepted spawn receipt in the probe instance and
produced no valid native-race result; its final assertion failed. The two failures were escalated
to the Astra orchestrator, with no further worker retries. Those two attempts established no native race result. No vendor, live server or execution/settlement
policy was changed. The native probe was handed to the orchestrator; a full repository rerun was
not repeated locally for this narrow change. Live recovery and real-user acceptance remain pending.

Astra follow-up corrected the scratch fixture shared state/receipt and declared the actual ACP
capability prerequisites. The native Gateway probe `rein-terminal-native-FuNqr2` then passed its
assertions: real native ACP accepted exactly once, its terminal runTask projection was refused,
the controller retained the exact task/run/child as reference-only, native_wait confirmed settlement,
and review completed with original-thread synthetic delivery. This is real native Task/Flow
integration with synthetic transport/model/ACP, not a live-user claim. The two prior failures remain.

## Verification and handoff — 2026-11-13

Only necessary static checks are authorized for this increment. Node syntax checks for the three
runtime `.mjs` files, repository scaffold checks and `git diff --check` passed. JSON parsing and
TypeScript syntax checking are recorded in the dated handoff indexes when finalized. No tests,
probes, Gateway/model runs, acceptance, production access, publishing, deployment or real sends
were performed for this increment. No tests were added. Existing historical probe/test results
below do not validate the new implementation.

Next: parent static review of this core and explicit review of the unresolved native retention,
launch-atomicity, ACP deadline and delivery-receipt limitations. M3 remains out of scope.

---

# Historical native seam evidence — 2026-11-12

Tracking: SA-M2-01–06 / [#58](https://github.com/rein-protocol-foundation/nori-agent/issues/58).
Date: 2026-11-12, America/Los_Angeles. Owner: Codex orchestrator (runtime-verified Astra
High), with the same runtime-verified Sol High CLI worker for investigation and probes.
**BLOCKED / PRODUCT NOT IMPLEMENTED.** This is a reproducible native integration investigation,
not M2 product acceptance. No task-loop plugin, runtime configuration or workspace skill changed.

## Baseline and scope

The isolated branch is `tempest/m2-native-continuation`. It initially branched from PR #74's
verified head `95f1eac25b328244486108e1971116f9796a6819` while that PR was open. PR #74
subsequently merged independently with all head checks successful. This branch was
fast-forwarded to `1280a7539fca40293fa7c4b1859ac83b26764761`; both commits have identical
file trees. Review this increment against `1280a75`. The M1 runbook is
[slack-task-loop.md](slack-task-loop.md).

OpenClaw stays pinned to `4a11f89e840b2bb3eedcad2820ab25b8520905b6`. Its tracked source is
unchanged. The user authorized local #58 implementation, verification and a reviewable local
commit. No publishing, PR creation, remote merge, deployment, real Slack sends, outreach,
production Cron replay or paid model acceptance occurred. M3 and other tasks were not started.

## What the actual native probe establishes

The [probe](../../../scripts/probe-task-continuation.mjs) loads the real pinned Gateway, Router,
M1 plugin and native Task/Flow store. Transport, membership responses, model answers and
research are synthetic, with isolated private state and loopback inference.

The single-flow case passed in `nori-continuation-qvD9hI`:

1. Genuine synthetic native Slack ingress creates a managed waiting flow, including the
   captured native owner/reply route and goal, criteria and scope metadata. An unrelated
   conversation moves the session's latest reply route from thread `1000.001` to `1000.999`.
2. The first Gateway stops. A different Gateway process reads the persisted managed flow
   in `gateway_start`, queues a native system event with the saved route, and requests a
   targeted `background-task` / `immediate` wake. Recurring heartbeat remains disabled.
3. The host supplies `trigger=heartbeat`, `inputProvenance.kind=internal_system` and
   `sourceTool=background-task`, without a human sender. Router/M1 admission allows the
   native parent to launch the first child.
4. The first synthetic child omits eligibility. A fresh native `subagent_announce` parent
   turn delegates the supplement without another user request. Its result reaches that
   still-active parent turn. Final output returns to the original thread `1000.001`.
5. `managedFlows.runTask` associates each accepted run with the managed flow. It creates
   an additional native task projection, not a new execution or replacement canonical ID.
   Original task ownership/run identity remains available. Two child launches occur.

This fixture uses an explicitly configured **synthetic owner inventory**. It does not prove
production discovery of arbitrary owner sessions, current user authorization after restart,
M2 cancellation races, durable execution budgets, or correct semantic review by a real model.
The public `api.runtime.agent.session.listSessionEntries({agentId, readOnly:true})` is a
source-confirmed inventory candidate; it still needs origin/controller/audience filtering and
runtime validation. A list of sessions is not permission to disclose their contents.

## Observed blockers

### Local-plugin retained state

The first actual Gateway attempt, `nori-continuation-EMiYB2`, refused fixture registration:
`PluginTrustRefusalError`, code `PLUGIN_TRUST_REFUSED`, method `openKeyedStore`,
`origin=config`, `reason=record-missing`. M1 `rein-acp` passed loader inspection, but the
fixture was excluded before ingress or inference. Later probes catch only that exact refusal
as a negative assertion and use independent public managed-flow APIs; they never open a
replacement keyed store.

The pin allows the native keyed store only for bundled or verified official installations.
Local paths, `--link` and `--force` do not establish official provenance. The selected bounded
active-index/retained-summary design therefore cannot run in the real local Rein plugin.
The public managed-flow API has no delete operation, and its fixed seven-day terminal cleanup
cannot stand in for an explicitly selected product retention policy. No retention duration,
including the formerly proposed 30 days, was chosen at that stage. No cleanup timestamp was fabricated.
The November 16 owner decision now selects indefinite server copies through the separate public
SQLite-worker interface; see [retained summaries](task-summary-retention.md). Native Flow retention
and the historical keyed-store refusal are unchanged.

### Same-session recovery loses per-flow reply routes

The separate coalescence probe, `nori-continuation-VpHq2J`, created two real managed flows
through separate ingresses sharing one native owner session, with captured threads
`1000.001` and `1000.002`. Both persisted recovery events reached one actual native model
input. The scripted combined result was automatically delivered only to `1000.001`; the
second flow had no delivery to its captured `1000.002` thread. The per-flow destination
assertion failed (exit 1), and the complete result is retained in the local evidence.

Native wake targets are grouped by agent/session, and queued event routes reduce to one
turn delivery context. This demonstrates a limitation of the proposed automatic wake/reply
path, not a cross-audience leak in this shared-channel fixture or proof that every conceivable
integration is impossible. It prevents adopting that path as general M2 recovery. No Nori
scheduler, serial wake queue, alternate owner session or custom message-routing workaround
was added. `scheduleSessionTurn` also remains restricted to bundled plugins at this pin.

## Minimal upstream contracts to resolve

- Provide a supported, explicit and revocable operator grant for a reviewed local plugin's
  native keyed state, bound to its installed source and registry generation. Retain plugin
  namespaces, quotas, TTL, reject-new capacity and invocation checks. An equivalent native
  task-summary API with owner-scoped retention/deletion would also satisfy the requirement.
  A plugin's own configuration or text claim must not manufacture official provenance.
- Preserve event correlation and captured reply route through native wake admission:
  partition incompatible route groups into native serialized requester turns without
  consuming another group's events, or expose a host-bound per-event reply capability.
  Keep existing owner/session identities, inherited authority and native queue ownership.

These are proposals, not vendor patches or permission expansion. They need a supported
upstream implementation and a reviewed pin before the selected product design proceeds.
Launch/link atomicity also remains a required implementation test: `runTask` links an
already-admitted run and does not provide a guarded launch transaction. A cancellation
projection alone cannot prove that execution settled or an external action did not occur.

## Feature status and next step

| ID | Current evidence | Still required |
| --- | --- | --- |
| SA-M2-01 | Fresh/active native completion and scripted eligibility supplement proven | Product criteria review, bounded continuation and real-model acceptance |
| SA-M2-02 | Existing M1 change/stop unchanged | Durable scope revisions; old-scope success/cancellation races |
| SA-M2-03 | Single known-owner process restart/wake proven; multi-route recovery blocked | Supported per-flow routing, production owner discovery, authority/outcome reconciliation, unknown-effect fixture with zero blind retries |
| SA-M2-04 | Existing native cancellation/settlement seam retained | Sticky stop intent across restart; pending/failed cancellation and late-result races |
| SA-M2-05 | Native flow state and actual run association proven | Durable attempt/deadline/no-progress limits; partial-results handoff without budget resets |
| SA-M2-06 | Local-plugin store refusal reproduced | Supported retained summary/links, explicit duration, authorization, deletion, expiry and missing-artifact tests |

All product checkboxes remain open. The product parameters are not the reason work stopped;
the actual native storage and delivery contracts failed before a safe general implementation
could be selected. Do not enable an incomplete continuation loop or label probe scaffolding
as implemented task behavior. Next: review these bounded upstream contracts, then resume #58
on a supported native seam. Do not advance M3 or close the milestone from this investigation.

## Reproduction and validation

Prepare the pinned toolchain/source/build as in [setup](setup.md), then run:

```sh
npm run toolchain:pnpm -- run probe:task-continuation -- --case=single
npm run toolchain:pnpm -- run probe:task-continuation -- --case=coalesced
```

The single case is expected to pass its **seam** assertions while explicitly observing the
keyed-store refusal. The coalesced case intentionally retains the unsatisfied destination
acceptance assertion and currently exits 1. It is a diagnostic command, not a passing CI
acceptance gate. Both save `result.json`, loader/Gateway logs, model inputs, native evidence
and two process IDs under the printed disposable directory. Those logs/state are not committed.

Historical attempts remain distinct: `EMiYB2` exposed the trust gate; `4AXLLV` failed due to
synthetic child-input decoding; `6Y0afr` ran the intended sequence but an assertion looked for
system-event text in the pre-run hook instead of actual model input. The corrected decoder
and host-provenance/model-input assertions passed in `qvD9hI`. Two decoder regression tests
cover the observed failure. `VpHq2J` is the genuine coalesced-route failure described above.

The fixed-pin build passed with the existing advisory Mermaid bundle-size warning. Syntax
checks and the decoder tests passed. Final parent verification is recorded in the dated
implementation/acceptance indexes. Full product cancellation/budget/retention tests and real
Slack/research/Codex/production acceptance were not run because product code was not implemented.

### Final parent verification — 2026-11-12

The functionally named `probe:task-continuation` command was rerun after final review:
`nori-continuation-qbahZN` passed single-flow assertions, including different Gateway PIDs
and exactly two observed native child executions with the accepted run IDs. The separate
`nori-continuation-nogxb5` again failed the same coalesced destination assertion (exit 1,
one mismatched flow), now checking account as well as target/thread. The expected failure
is recorded as a blocker, not converted to a successful feature check.

61 targeted tests passed with zero failures/skips: the new decoder, existing Slack task loop,
Director ACP, #66 Cron ingress/model-input, Router development and Foundation admin tests.
Scaffold and diff checks passed. The unchanged full repository suite and standalone ACP/Cron
native probes were not repeated; the new native probe itself exercised the actual loader,
Router/M1 admission and subagent/Flow lifecycle. Synthetic research is not real research.
No M2 product race/budget/retention acceptance was claimed from these regressions.

Native source references (relative to `vendor/openclaw`):
`src/plugins/registry-runtime.ts`, `src/plugins/plugin-trust.ts`,
`src/plugins/official-external-install-trust.ts`, `src/plugins/host-hook-scheduled-turns.ts`,
`src/plugins/runtime/runtime-taskflow.types.ts`, `src/plugins/runtime/runtime-tasks.types.ts`,
`src/plugin-sdk/session-store-runtime.ts`, `src/infra/session-event-wake.ts`,
`src/infra/system-events.ts`, `src/infra/heartbeat-runner-prompt.ts`,
`src/infra/heartbeat-runner-execution.ts`, `src/tasks/task-flow-maintenance-policy.ts`,
`docs/plugins/sdk-runtime/state-and-system.md` and `docs/plugins/sdk-runtime/background-work.md`.

### Restart settlement repair (November 15, 2026)

Native `agent.wait` retains process-local observations, so a timeout after restart is not
proof of continued execution or completion. The controller retains successful settlement
observations in the Flow. For the pinned native provisional `Subagent run killed.` state,
it uses the public owner-bound task cancellation API, verifies the returned and freshly
resolved task identity, and retains the confirmed cancellation. The native persisted
`Cancelled by operator.` terminal marker closes the gap if restart occurs before the Flow
receipt is saved. Failed, lost and provisional cancellation do not bypass missing settlement evidence.
The pinned native success path commits owner-fenced `succeeded` with an end time only after
execution and completion capture settle (excluding sessions_yield). This durable subagent
success can replace an absent process-local wait cache; explicit pending, yielded or conflicting
wait evidence still blocks. Execution success does not establish goal completion: current
criteria, evidence, known effects and valid review input remain required.

Invalid native task handles are rejected before launch admission, leaving the exact prepared
assignment reusable after correction. Unknown native errors and missing receipts still block
retry. M1 permits tools for a verified current continuation attempt; stopped, changed,
expired, foreign and unauthorized attempts retain report-only handling. These checks do not
establish exactly-once external effects or final Slack delivery; live evidence is separate.

### Receipt-gated Slack reports · 2026-11-29

For managed Slack tasks, the parent supplies the user-facing text in the terminal
review's `finalReply` field. Internal review evidence stays in the Flow. The
controller persists the reviewed text, a report UUID and the captured destination
before posting. A successful review stays waiting until Slack returns a channel
and message timestamp, or the controller finds the matching bot message in Slack.
A blocked review keeps its blocked outcome after the report is delivered.

A `finalReply` that a model escaped twice is stored and posted with real line breaks (#380). This
applies only when the reply has no real line break and its escaped ones show clear structure: an
escaped blank line, or an escaped line break before a list or heading marker. A one-line answer that
mentions `C:\new`, `\nabla`, a JSON string or a regex is left alone, as is a reply that already has
a real line break. An escaped backslash before `n` is not a line break. Inline code is kept as
written; a code fence that opens with an escaped line break was escaped with the rest and is
restored too. A reply that is empty after this is refused like a missing `finalReply`.

On an explicit thread rejection the controller saves a top-level route for the
same channel before posting. A timeout leaves the attempted route and UUID in
the Flow. Startup and periodic reconciliation read Slack replies or channel
history, checking the workspace, author, route and report identity. Incomplete
history or a missing match leaves the report waiting. Automatic recovery never
relaunches the child.

Slack responses fall into four classes:

- A receipt with the channel and message timestamp settles the report.
- A request that never reached Slack is retried after 60 seconds. This covers a
  missing token, DNS failure and a refused connection.
- A definite refusal is saved as rejected. This covers an HTTP 4xx other than 429
  and any `ok:false` error except the four below.
- `fatal_error`, `internal_error`, `service_unavailable`, `request_timeout`, an
  HTTP 5xx or a lost response may mean that Slack accepted the post. Only history
  reconciliation runs after one of these.

A human turn has two exits from a waiting report. `retry_delivery` resends after a
rejection, or after recovery could not confirm the first post. In the second case
the original message may already be visible. The user checks the thread first, and
the call must pass `acceptDuplicateRisk: true`. A resend still requires the original
requester's current authority. `stop` is available to any authorized member, even
after the requester has lost access. It closes the Flow without another send. The Flow fails with phase
`report_unconfirmed`, keeps the reviewed text and shows delivery
`unconfirmed_closed`. A report awaiting its receipt never wakes the owner's model
on gateway start.

An explicit `stop` skips receipt recovery, including a due retry, a channel
fallback or the next page. An in-flight send still prevents closure. If the
deadline passed while access was unavailable, the stop takes precedence over
creating a deadline report in that call. The controller still checks native
settlement and records a late success or failure without claiming cancellation.
A separate status request or recovery sweep can still deliver eligible work
before the stop is saved. A pending cancellation still needs native evidence.
An older controller may have queued a report despite a human stop. Automatic
recovery holds it for inspection or closure unless a human has since requested
an eligible `retry_delivery`.

The bot token needs `chat:write`, plus `channels:history` for public channels or
`groups:history` for private channels. Recovery uses `auth.test`, and
`conversations.replies` or `conversations.history`. A missing history scope keeps
the report waiting until a human chooses one of the exits above.

A receipt that arrives while another writer changes the Flow is saved on the
latest revision, as long as the report identity still matches.

The run that submits the review hands its user-facing answer to Super Agent.
`reply_payload_sending` cancels every later text-only final payload from that run
while its report is delivered or still awaiting a receipt. This includes OpenClaw's
native "I’m continuing this work…" placeholder, which OpenClaw adds after
`NO_REPLY` because it cannot see the report Super Agent posted (#305). Two
consequences:

- While a report is still awaiting its receipt, the thread may show nothing from
  that run until recovery confirms the post or a human asks.
- If the same human turn also asked something unrelated before the review, that
  text is cancelled too, so the answer belongs in `finalReply`. A human message
  that arrives after the report, including one injected into the running turn,
  turns cancellation off for that run.

A rejected or closed report lets the run's reply through. OpenClaw rebuilds final
payloads with empty media fields. A payload therefore counts as text-only when every
field other than the text and the reply-threading fields (`replyToId`,
`replyToTag`, `replyToCurrent`) is empty. Error notices (`isError`), media and
rich payloads from the reviewing run are still delivered. Each cancellation is
logged.

Super Agent posts the reviewed text itself, and the review turn returns
`NO_REPLY`. A native wake can still start another model turn in the same session,
for example the requester-settle wake after a yielded run. Its plain-text answer
would repeat the conclusion (#298). The `message_sending` hook therefore cancels a
Slack message in that session while a managed report owns the conclusion. It
applies only when all of the following hold:

- The report has a receipt or is still awaiting one; it is not rejected or closed.
- It is less than 10 minutes old.
- It was created by the running controller. A restart forgets human activity, so
  older reports are never used.
- No human message has arrived in the session since its Flow began. This is tracked
  through `message_received`, so it includes a message injected into a running turn.
- No human turn is active, or ended after the report within the last two minutes.
- No other Flow in the session still needs a model-written report.

Other sessions, conversations and accounts are unaffected. A notice from an
unmanaged background task in the same session within the window is also cancelled.

Run `node scripts/verify-acp-settlement.mjs --slack-report-restart` to exercise
two real local Gateway processes with synthetic Slack. The first receives a
thread rejection and loses the channel acknowledgement. The second reads the
existing message and settles the durable Flow. This contract covers the reviewed
text of managed Slack continuations. Ordinary native announcements, attachments
and previously terminal records keep their existing delivery paths.
