# Native Slack task loop

## Completed task scope — November 19, 2026

The requested task lifecycle, indefinite server-side summaries with explicit deletion, and autonomous development acceptance are complete within the recorded scope. Owner Codex. Issues #58 and #60 are closed as completed. Production evidence covers same-owner restart recovery, reviewed continuation and bounded supplements, indefinite summary retrieval, deletion tombstones preventing resurrection after restart, and real Codex development with original-thread results and summary readback.

See [lifecycle and deletion acceptance](../../archive/agent/task-lifecycle-closeout-2026-11-17.md), [restart acceptance](../../archive/agent/task-continuation-live-2026-11-15.md), and [formal development-channel acceptance](slack-scheduler-compatibility.md#production-acceptance-on-november-19-2026). The earlier dated statuses below describe their original checkpoints. Broader product boundaries remain tracked in #65. Subsequent report-file access and blocked-result review work remains open in #132.


Tracking: SA-M1-01–05 / #60.

Date: 2026-11-12, America/Los_Angeles. Owner: Codex orchestrator; implementation by the
same verified Sol High CLI worker, with parent final review. Native pin:
`4a11f89e840b2bb3eedcad2820ab25b8520905b6`. Status: **IMPLEMENTED / LOCAL VERIFIED;
real Slack, research and production Codex acceptance pending**.
M0, M2, M3 and historical governance acceptance are unchanged. This task used isolated
HOME/state, synthetic transport/model/backend data and local dependency preparation only.
The initial local-only handoff made no live account access, external sends, outreach, vendor source
edits or deployment. The user subsequently authorized publishing this branch and opening PR #74.

## Functional naming follow-up — 2026-11-12

Owner: same verified Sol High worker; parent owns final review/commit. Renamed the example,
runbook, verification script and test fixtures by function; the public verification command is
`verify:slack-task-loop`. Decoder export is `selectTaskLoopModelInput`; synthetic markers/env
use `TASK_LOOP_`, fixture IDs use `task-loop-`. Both tag recognizers match the full prefix.
Root AGENTS.md records the function-based naming rule. PRD IDs and dated `nori-m1-*`
evidence paths remain unchanged. This is a naming/reference change, with no milestone advancement.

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
naming follow-up; real Slack acceptance remains separate. 


## Minimal integration and scope

Configuration and a channel-independent [task skill](../../../workspace/skills/nori-task-loop/SKILL.md)
supply the native intake/research/coding workflow. The remaining control-boundary gaps require a small additive
mode in the existing `rein-acp` package: current private-channel membership on task/session reads
and controls, fixed bounded ACP arguments, and a machine check that cancelled execution has actually settled before user-directed
replacement. No new plugin, task engine, scheduler, persistence layer or history store is added.

The optional `taskLoop: true` branch registers `rein_task` status/stop/change. Native
`sessions_spawn`, Task/Flow records, session ownership, task cancellation and Gateway run
observations remain authoritative. The actual native spawn prompt carries the goal/criteria and native records retain the origin.
ACP Task/Flow records expose a 160-character task summary, not the full prompt. Spawn returns
`runId`/`childSessionKey`; `rein_task status` resolves the canonical native `taskId`.
Accepted/queued is not completed. Status includes native goal, progress or an explicit lack
of further detail, terminal summary, errors and delivery status.

The tool's in-memory maps retain only current human-turn/tool-invocation authorization and
one replacement admission attempt. They are not task history or a runtime state machine.
Native records are never manufactured by the model or fixture. A successful replacement's
actual native spawn input links the predecessor task/run/session IDs and the new goal/criteria;
the native ACP backend receives that full input, and the conversation reports the fresh IDs.
The summary-only Task row cannot independently reconstruct all criteria or the predecessor link;
use the authorized original conversation/input evidence. M2 restart reconstruction is not claimed. There is no M2 automatic follow-up or restart recovery.

## Authority and audience

This pilot explicitly uses the **native shared private channel/thread audience**. Current
authorized members may collaboratively read/change/stop its tasks. It does not impose
sender-only control on a shared session. Current nonmembers and revoked members are denied;
different native sessions, channels, accounts and private conversations remain
outside the task's native owner scope. A shared channel session can span multiple threads:
`threadId` is a captured reply destination, not automatically an ownership boundary. Only a
separately keyed thread session creates a separate native owner scope. The tool binds only host context, never user-provided
owner/session keys. It rechecks membership and contextVersion-2 invocation authority before
reads/effects and after asynchronous work. Compact `tool_call` and canonical native calls
receive the same membership gate. Raw `sessions_history`, `sessions_list`, `sessions_search`,
`session_status` and `sessions` reads are included so revocation after turn admission cannot bypass
the control tool. Missing current task-loop context fails closed; known host-admitted native
children/background work retain their admission rather than acquiring a fictional online sender.

**Refused messages are not stored (OpenClaw 2026.11.13, #330).** 11.13 saves a human message to the
session transcript at reply admission (`reply-input-admission.ts`), before `before_agent_run` can refuse
its turn. A non-member's or revoked member's text therefore used to stay in history and reach later
model requests. rein-acp now makes the same membership check earlier, in a `reply_dispatch` guard
(`plugins/rein-acp/dispatch-guard.mjs`, priority -999, agent dispatch only):
- It covers the task channels (primary plus additional) for the task loop, and the one configured
  channel for the Director.
- A refused message is claimed with the same refusal text `before_agent_run` uses. The claim ends the
  dispatch before admission, so only the refusal reply is stored. The non-member gets no run.
- It fails closed: a membership check that throws or times out refuses, and so does a non-native sender
  ID. Identity comes only from host fields. Commands (`CommandTurn`/`CommandSource`, the SDK's
  `hasControlCommand`), bots, room events and internal input are left to the host as before.
- Membership cache (#330 Q1). This refusal may reuse a confirmed membership within 30 s, keyed by
  (account, channel, user). A refusal, an error or a timeout is never cached. `before_agent_run` and
  every tool-time check stay uncached.
  - **Within 30 seconds of revocation, at most one message enters history, and that turn does not run.**
  - An entry is used once. It is re-armed only when the uncached backstop admits that sender's human
    turn, and a backstop refusal drops it.
  - The cache is bypassed while the session has an active operation. `resolveActiveEmbeddedRunSessionId`
    is the SDK alias of `resolveActiveSessionRunId`, and it reports any session-controller operation,
    including one still being prepared, whatever the runner. A message could then be steered into that
    run, which has no `before_agent_run` backstop. An unknown state counts as active.
  - Residual race: a cache hit passes dispatch while no operation is active. Another sender's run is
    then admitted first, and the message is steered into it, past the backstop. The window is narrow.
    `dispatchMembershipCache: false` removes it.
  - The guard maps a queued follow-up's context back to its channel itself, for the task loop and the
    Director.
  - The owner was informed of this tradeoff. `dispatchMembershipCache: false` in the plugin config
    switches the cache off.
- Main's Magpie model calls omit the automatic room window on a new Slack thread root. OpenClaw
  still receives the configured history. The provider wrapper recognizes a v4 runtime carrier with
  matching channel, message and topic IDs. Only its marked recent-history rows and count are omitted.
  Quoted material, same-thread replies, thread seeds, attachments, ordinary user messages and stored
  transcripts are unchanged. Unknown formats pass through. This is a conversation aid and cannot
  enforce access control. For a question about a different conversation, use the supplied quote or
  link, or ask which message the member means if the reference is unclear.
- **Accepted known risk: native room history.** #368 closes only the transcript path. The guard
  declines `room_event` and bot messages, and participation keeps passive chatter silent. Even so, with
  11.13's defaults (`channels.slack.historyLimit` 50, `contextVisibility: "all"`), two kinds of text can
  still reach later prompts as `InboundHistory` or thread context
  (`extensions/slack/src/monitor/message-handler/prepare.ts`, `thread.ts`):
  - the original text of a refused message;
  - any non-member text in the channel or thread.

  It arrives there without the refusal notice. The owner accepted this risk on 2026-12-01 PST ([#371](https://github.com/rein-protocol-foundation/nori-agent/issues/371)):
  - Production deliberately keeps 11.13's defaults.
  - The upstream request for a native fix is [openclaw/openclaw#210182](https://github.com/openclaw/openclaw/issues/210182).
  - #330's live acceptance runs against the current configuration and records this risk.

  Notes on settings:
  - `channels.slack.historyLimit: 0` closes the path. 11.13 has no per-channel setting, only the account
    level.
  - An allowlist `contextVisibility` does not close it. Without a `channels.slack.channels.<id>.users`
    list, an empty allowlist allows everyone (`allow-list.ts`).
  - `config/slack-task-loop.example.json` sets `historyLimit: 0` as the recommended stricter setting.
- `before_agent_run` still refuses as the backstop, for example when membership is revoked between
  dispatch and run, or for queued follow-ups.

Order, from the claiming-hook rules in 11.13 (descending priority, first claim wins):
1. rein-acp's stop-cutoff observer (`before_dispatch` 1001, never claims), then rein-run-stop's `@Nori stop`
   claim (`before_dispatch` 1000). The claim ends the dispatch before `reply_dispatch` runs.
   rein-acp's stop-seen observer (`reply_dispatch` 10000, agent dispatch, never claims) runs first in
   `reply_dispatch`.
2. Slack participation (200) and the router's participation fallback (199). A message they keep silent
   is never refused with a visible notice.
3. The dispatch guard (-999).
4. The acknowledgements observer (-1000) and the steered-request observer (-1001). Neither claims, so a
   refused message is never recorded as a steered request.

`tests/fixtures/router-split-composition-native.ts` pins this order against the real plugins.

Every controller prompt (task loop, continuation, Director) starts with the rule: "A refused request must
not be retried or investigated; after an authorization refusal, end the turn." Tool-time membership
refusals repeat it.

### Stop cutoff (#330)

`@Nori stop` (rein-run-stop) aborts the active run, but a plugin cannot clear the session's queued
follow-ups or write the native abort cutoff. With queued follow-ups admitted as human turns (#324), a
"change task X" queued before the stop still ran after it. rein-acp now cancels those turns itself
(`plugins/rein-acp/stop-cutoff.mjs`, task loop only).

How a stop is seen. rein-acp detects the stop itself with the same native `isAbortRequestText` check on
mention-stripped text, with no shared state between plugins (#330 Q5):
- A `before_dispatch` observer at priority 1001, just ahead of rein-run-stop's 1000, never claims. It
  adds a cutoff only for a group Slack message on the configured account, in a task-channel session
  with an active session operation (any runner) and recorded human messages.
- It starts the stopper's membership check without delaying the stop.
- Cutoffs are kept per session, one per stop. A later stop word never replaces or removes an earlier
  one. A cutoff is removed only when its own stopper fails the membership check, or its own message
  reaches `reply_dispatch`, meaning nobody claimed it as a stop. That is seen by an observer at 10000,
  the highest priority, for agent dispatch.
- Native fast abort for command-authorized senders never reaches `before_dispatch` and keeps its native
  cutoff.

Which turns count as queued before the stop. The lowest-priority `reply_dispatch` observer records every
human task-channel message that reached agent dispatch. On 11.13 a queued message is stored only when its
own turn is adopted (`queue/lifecycle.ts`), and `before_agent_run`'s history excludes the current turn.
The gateway probes on December 1, 2026 confirmed both. They also showed how a stored turn is identified:
- a direct turn carries its Slack message ID in `__openclaw.transport.messageId`, written in
  `before_message_write` just before its prompt build;
- a queued follow-up is written under the host's source-turn ID (`channel-user:v1:…`) instead.

That ID is a deterministic hash (`source-turn-id.ts`), but its inputs are host-internal, so under the
public-SDK rule rein-acp does not depend on its format. `verify-slack-task-loop` pins the direct-turn
shape: the write carries the Slack ID and the session key.

So when a turn starts:
- At every controller turn start, records whose Slack ID is in that turn's history are consumed.
  Messages that already ran directly, or were steered into a run, never match again.
- Every human turn consumes its own record, with or without a cutoff:
  - the exact record when `before_message_write` gave the turn's Slack ID;
  - otherwise the sender's oldest, because follow-ups drain in order;
  - for a same-sender collected prompt (`[Queued messages while agent was busy]`), all of that sender's
    records;
  - for a collected turn without a sender, everyone's. Such a turn is cancelled if any of them is in
    scope (fail closed). With the `requester` scope that means it may also carry another member's
    queued message.
- Only records from the current busy period count, from the first turn after 30 min of idle, allowing for
  the trigger message's dispatch-to-run delay. The floor is advanced when that turn's verdict is made,
  before the turn starts.
  - Older records drop out. That covers records truncated or compacted out of history, and messages the
    host refused or dropped after `reply_dispatch` (`acquireDispatchTurn`).
  - Within a busy period, such a record still counts until the cutoff ends.
  - The 30-minute idle bound separates a queued turn that is slow to reach prompt build (still cancelled,
    fail closed) from a much later new turn (not cancelled by a stale record). 11.13's preflight compaction
    runs before a queued turn's prompt build and can take up to 30 minutes (`compaction-safety-timeout.ts`).
    The longer bound only affects turns without an exact Slack ID (direct turns carry one), and costs at
    most one extra cancel notice.
- A cutoff ends once every record it covers has been consumed, or has dropped below the current floor:
  each queued turn has started, or a new busy period has begun. A 6 h cap exists for memory only.

When the verdict is made. On 11.13, `before_prompt_build` runs before `before_agent_run`: embedded
`attempt-prompt-phase.ts` builds the prompt before the gate, and the CLI runner does the same. So the
verdict is made in `before_prompt_build`, once per run ID. An attempt retry under the same run ID gets the
same verdict. `before_agent_run` decides only if no prompt build did.

Defense in depth: on 11.13 a queued turn is not re-adopted under a new run ID after its prompt build.
- Every retry-before-execution path fires earlier (`followup-turn-execution.ts`, `queue/drain.ts`
  lines 323–356).
- After `followup-runner.ts` sets `executionEntered` (line 293), a failure is final (lines 478–486).

Still, a cancelled verdict stays pending for its session and sender until that run starts, is refused at
admission, ends, or 5 minutes pass. If that sender's next turn has no exact Slack ID, it reuses the pending
verdict instead of consuming another record (fail closed). A collected turn reuses only a collected
pending verdict, never another sender's. When a collected prompt reuses a verdict, it also consumes the
queued records it drained.

Stalled-turn recovery (`stalled-turn-recovery.ts`). A cancelled turn can stall before any output. 11.13
then answers it from the transcript in one of two ways, at most once per stalled turn
(`agent-runner-execute.ts`). Only a direct turn's own dispatch arms a recovery
(`agent-runner-run.ts`, `owner === replyOperation`). A queued follow-up's enqueue path never continues a
stall (`continueStalledTurn = () => false`), and the worker-lost path has the same check
(`agent-runner-error-handler.ts`). The recovery is armed only after the stalled turn's user message was
persisted.

A cancelled turn is a recovery source only when all of these hold:
- it is the session's most recently started run (the recovery is queued at the front). A cancelled turn
  counts as started from its cancel verdict, so a turn that stalls after its verdict but before
  `before_agent_run` still counts;
- it delivered no notice. A payload that rein-acp itself cancelled doesn't count as delivered;
- it has not been used yet;
- its sender matches. 11.13 keeps the source's sender on the recovery (`transcript-followup-run.ts` spreads
  the source run). A recovery without a sender matches any such source (fail closed);
- the recovery is not that sender's own later request. This is checked after the source is matched.
  - A record of the recovery's sender that was dispatched after the source ended, and first appears in the
    recovery's history, is such a request: a post-stop message that stalled before prompt build. That
    recovery runs.
  - A record dispatched before the source ended may have been steered into the source itself (B-1), so it
    does not exempt the recovery.
  - If the source's end is unknown, the recovery is cancelled (fail closed);
- the recovery comes within 60 minutes after the turn ended. A stall abort takes 5 minutes or more, and the
  recovery's own preflight compaction up to 30.

The two ways:
- **A dedicated recovery run.** The run is `internal_system`, with `sourceTool: "stalled-turn-recovery"`
  and native tools. It is cancelled too: no tools, and it carries the cancelled turn's reply (the notice,
  or silence), including on `routeReply`. Another sender's stalled turn, or the same sender's later
  uncancelled one, gets its normal recovery.
- **A handoff.** The host appends `STALLED_TURN_GUIDANCE` to the next queued request's inbound context,
  which plugin hooks do not see. That request is real and keeps its tools. No public hook can strip the
  instruction. So rein-acp adds a counter-instruction at prompt build, once, to the sender's first turn
  after a cancelled turn of theirs that delivered no notice: do not continue the cancelled request.
  - Turns in a session are serialized, so this doesn't wait for `agent_end`.
  - In silent mode no notice is ever delivered, so it follows every silent-cancelled turn of that sender.
    It is harmless when there was no stall: it also says that if the newest message asks for the
    cancelled request again, that is a new request to handle.
  - It is a prompt-level mitigation only; see the fail-open limits.

Ordering: under the default queue modes no run starts between the stall and the front-queued recovery. With
follow-ups queued, 11.13 enqueues a new message behind them (`queue-policy.ts`,
`resolveActiveRunQueueAction`). Under queue mode `interrupt` or after a reset, **any** run, from any sender,
can start first and becomes the most recently started run. The recovery is then not matched (see the
fail-open limits); a same-sender turn that starts first takes the handoff instead.

What a cancelled turn does. It still passes the normal membership check. A `before_agent_run` block
would post "Your message could not be sent" on 11.13, so instead the turn is narrowed like #350's stale
review wake:
- When `before_prompt_build` decides, the model sees only the cancellation prompt and gets
  `toolsAllow: []`. The prompt asks for exactly 「已被 stop 取消，如仍需要请重发」, or `NO_REPLY` in silent
  mode. If the prompt hooks are skipped or time out, the model may see the original prompt, but every
  tool call is still blocked at call time.
- The reply is enforced in `reply_payload_sending` without depending on a run ID. The first final text
  becomes exactly the notice and everything after it is cancelled; in silent mode everything is
  cancelled. The turn is matched in this order:
  1. by the run ID, when 11.13 passes one;
  2. otherwise by the cancelled message's ID, which the inbound dispatcher context carries as
     `messageId`;
  3. otherwise, on `routeReply`, which carries the session key and requester but no message ID, by the
     session's cancelled turn and its requester. This applies only to a reply that names a sender, and
     only while the cancelled turn runs or within 30 s after it ends, and until the next turn in that
     session starts.
- A reply to another message, such as the stop acknowledgement, carries its own message ID and is
  untouched. So is a reply without a sender, such as a private command route or a reset reply, and any
  reply from a run the plugin decided not to cancel.
- `before_prompt_build` keeps the host's default hook timeout (15 s). A timed-out result is dropped, which
  would fail open.

Fail closed:
- The stopper must be a current member. If the check fails, throws or times out, there is no cutoff, so
  nobody cancels others' work unverified.
- An ambiguous turn is cancelled.
- A cutoff lasts until the turns it covers have started, however slow the drain.

Fail-open limits:
- Records and cutoffs live in memory only, so a gateway restart drops them, and pre-stop queued turns
  then run. 11.13's restart recovery also reruns an in-flight cancelled turn, with tools.
- A queued turn that has not started within 6 h (the memory cap) runs.
- Each session keeps its last 64 records and 16 cutoffs. With more traffic or more stops in one busy
  period, the oldest are dropped, which can end a cutoff early.
- A queued turn that reaches prompt build more than 30 minutes after the session went idle starts a new
  busy period, so its pre-stop record no longer counts.
- Slow preparation of the first turn after idle. Records dispatched more than `BUSY_START_SLACK_MS` (the
  8 s membership timeout plus 5 s) before that first turn's verdict fall below the new floor. If that
  turn's preparation is that slow, a message queued meanwhile and stopped during that turn is not
  cancelled.
- A cancelled verdict pending re-adoption is kept for 5 minutes.
- A stalled cancelled turn's guidance, handed to the sender's next real request, is countered only in
  the prompt. That turn keeps its tools. The upstream request for a plugin hook that can veto stalled-turn
  recovery is [openclaw/openclaw#210257](https://github.com/openclaw/openclaw/issues/210257).
- A cancelled direct turn that stalls between its user-turn write and prompt build has no verdict, so its
  recovery runs with tools. This affects only the stopper's own request. Queued turns never arm a recovery
  on 11.13.
- **Interleaving.** If any run starts between a stalled cancelled turn and its recovery, the recovery isn't
  matched and runs with tools. It's safe under the default queue modes, because the recovery is queued at
  the front. Only queue mode `interrupt` or a reset lets a turn jump ahead. A same-sender turn that starts
  first takes the handoff.

Double-fault wrong cancel, fail-closed, at most once: a cancelled turn X can be aborted after its verdict and
before `before_agent_run`, where 11.13 emits no `agent_end`. If the same sender's post-stop direct message
then stalls before its prompt build within 60 minutes, that message's recovery is wrongly cancelled, once.
In notice mode the sender gets the notice and can resend; in silent mode, nothing is sent. It takes two
failures in a row.

Options (`stopCutoff` in the plugin config, task loop only; unknown keys or values are rejected):

| Option | Values | Default |
| --- | --- | --- |
| `scope` | `requester`: only the queued turns of the member who sent the stop. `session`: every member's queued turns in the stopped session. | `requester` |
| `cancelledTurn` | `notice`: no tools, one fixed line: 「已被 stop 取消，如仍需要请重发」. `silent`: no tools, no reply. | `notice` |

**Owner decision (#330 Q2, Q3, December 1, 2026).** The defaults are `requester` and `notice`.

**Different from native fast abort.** By default a stop cancels only the stopper's own queued turns.
Other members' turns queued before the stop run as normal, with tools. Native fast abort, for
command-authorized senders, clears the whole session's queue. Set `scope: "session"` for the native
behavior. There is no `sender` alias, and unknown values are rejected.

Coverage: continuation (`rein_continuation`) is covered, because its turns are the controller agent's
turns. The Director has no stop cutoff, the same as `main`.

Limits:
- The Director has no stop cutoff.
- If 11.13 stores a steered message without its Slack ID, the steering sender's next message after the
  stop is cancelled with the notice once (fail closed).
- A record whose message 11.13 dropped from the queue can cancel that sender's next turn without an exact
  Slack ID, but only within the same busy period: once 30 minutes of idle start a new period, it drops out
  and no longer keeps the cutoff alive.

**Delivery target check.** `rein_task` checks the invocation's `deliveryContext`, not only the session
key. The target must be a Slack `channel:<id>` on the configured account, and `<id>` must be the turn's
admitted task channel. A missing or different target fails with `rein_task_authority_unavailable`. The
Director makes no such check yet: on 11.13 its `before_tool_call` context carries no `deliveryContext`,
so it still relies on the session key plus admission (#330 Q4) until upstream adds a delivery route to that
context ([openclaw/openclaw#210147](https://github.com/openclaw/openclaw/issues/210147)).

**Queued follow-ups (OpenClaw 2026.11.13).** A human message that arrives while the session has an
active run is queued and runs later as a follow-up turn. That happens, for example, during an ACP
progress relay turn, or after steering is refused with `model-fallback-changed`. The follow-up keeps
`trigger: "user"`, no input provenance and its sender. Its `chatId`, however, is the lowercased
session-key peer (`c0123abcd:thread:<ts>`), and `channelContext` has no `chat`.
`normalizeQueuedTaskTurn` (task-loop and continuation, every task channel) and the Director map this
exact shape back to the configured channel ID. They do so only when the session key is exactly that
channel's Slack session; membership is then checked through `authorize()` as for any human turn.
Event and `internal_system` turns are never renamed.

**Steered requests (OpenClaw 2026.11.13, #329).** While a session has an active run, 11.13 can steer a
new message into that run instead of queueing it. It does so when the queue mode is the default `steer`
and the Slack thread matches. With `messages.queue.allowCollaborativeSteering`, which defaults to `true`
(`src/config/defaults.ts`), the message can come from any member, not only the run's requester. Steered
into a completion announce or ACP relay run, a "stop" or "change" meets refused task control (fail
closed).

Plugins cannot prevent steering:
- `before_dispatch` can only consume the message;
- session `queueMode` is a reserved key.

While the run is active, a plugin cannot tell a steered message from one queued behind it, and 11.13
background runs carry no sender in their hook context (`verify-director-acp` pins this).

**Which messages count.** Only a message that actually reached agent dispatch counts. rein-acp records
it from a reply_dispatch observer at priority -1001, the lowest priority here, for agent dispatch only;
the observer never claims. A message the #330 dispatch guard refuses (-999) is claimed first and is
never recorded. In 11.13, fast abort and fast approval run in `prepareDispatchOperation`,
before both dispatch hooks. Then `before_dispatch` runs, and then `reply_dispatch`
(`dispatch-from-config.choose-route.ts`). Each is a claiming hook that runs in descending priority and
stops at the first claim. So these are never recorded:
- rein-run-stop's `@Nori stop` (`before_dispatch`, priority 1000);
- a message Slack participation keeps silent (`reply_dispatch` 200) or the router fallback handles (199);
- native fast abort and fast approval.

Native and text slash commands reach dispatch but are resolved without an agent turn. They are excluded
by the host's own classification: `CommandTurn`/`CommandSource`, and the SDK's `hasControlCommand`.
An explicit `/steer <text>` is therefore excluded as a command and gets no notice (a fail-safe miss).
Identity comes only from host fields (`SenderId`, provider, account, channel, session), never from text.
A collected follow-up turn that 11.13 drains from several senders carries no sender
(`queue/drain.ts`); it cancels every pending notice in that session, so the case is a fail-safe miss.

**Notice.** When task control a person would ask for (`rein_task` stop/change, an ACP spawn,
`rein_continuation` begin/stop/change) is refused in a non-human run, every person whose message reached
dispatch in that session after the run started becomes a candidate. The refusal tells the model not to
retry or report it, and names nobody. The notice decision uses session boundaries, not a fixed delay:
- If that person's own next turn reaches `before_agent_run` in the session, admitted or refused, their
  message was queued and handled: no notice.
- Otherwise, once the session has been idle for 30 s after its last run, Nori sends one notice through
  the host Slack adapter (`loadAdapter('slack').sendPayload`) to that thread: "<@U…> your message
  arrived while I was finishing a background update, so it wasn't handled. Please send it again."
  - The notice carries no managed-report metadata and repeats nothing from the request.
  - 11.13 runs no `message_sending` hook for adapter sends.
  - Slack ingress drops the bot's own messages, so the notice starts no run, wake or model turn.
- Without an idle window within 30 minutes, the notice is dropped and logged.

**With `messages.queue.allowCollaborativeSteering: false` (#363).** 11.13 then steers only the run's own
requester. Another sender gets `requester-mismatch`, and with the default `collaborativeSteeringFallback`
the message becomes a queued follow-up (`agent-runner-steer-adoption.ts`). The current WebUI-admin and
channel-owner exception still applies. A queued sender is still recorded at dispatch, but their own
follow-up turn cancels the notice, even when it runs late behind relay turns or is refused at
`before_agent_run`. The requester's own steered request still gets one notice; tests cover both modes.

If `collaborativeSteeringFallback: "reject"` were set, 11.13 would answer the refused sender itself. That
person would also get the resend notice. This is not configured, and it is documented here as a limit.

Notices are limited to one per person per run. Records are memory-only and expire after an hour
(pending notices after 30 minutes); `gateway_stop` cancels them, and a restart loses them.

**Counting notices (#363 observation week).** Each notice event writes one `logger.info` line:
`rein_steered_notice {"event":"armed|sent|cancelled|expired|failed","run":"<12 hex>","at":<epoch ms>,"reason":"…"}`.
- `armed`: a pending notice is created.
- `sent`: the notice was posted.
- `cancelled`: the notice was withdrawn, with reason `own_turn`, `batch` or `gateway_stop`.
- `expired`: the 30-minute cap ran out (`max_wait`).
- `failed`: the send raised an error (`send_error`).

`run` is the first 12 hex digits of the run id's SHA-256. It links an `armed` line to its outcome without
logging the run id itself, which for an 11.13 completion announce embeds a child session key. The line
carries no user id, session key, channel or message text. `scripts/steered-notice-report.mjs` reads such
lines on stdin and prints daily counts in Los Angeles time (labelled PST or PDT) plus totals. It is
read-only and uses no network or model. A line with the marker but no valid event is skipped and counted as
`malformed`; the exit code is 0, or 2 on a usage error. The script exists on OCI only after the change that
adds it is deployed. Wrapper `~/.nori-hygiene/check-steered-notices.sh [days]` runs on the owner's Mac and
reads the OCI journal over SSH, like `check-token-burn.sh` (`NORI_REPO` defaults to the production checkout):

```sh
days="${1:-7}"
ssh -F ~/.ssh/oci-rein-agent.conf rein-agent \
  "sudo -n journalctl -u nori-slack --since '${days} days ago' --no-pager -o cat | node '${NORI_REPO:-/home/ubuntu/rein-agent}/scripts/steered-notice-report.mjs'"
```

Native children/background execution keep native admission and capability inheritance,
reusing #66. Public SDK session classifiers distinguish native children; classification does
not grant human control-tool authority. Ordinary chat and existing file/shell/message tools
are not removed. Native session visibility must explicitly be `tree` in this opt-in pilot.
Foundation Contributor/Director roles are not required; business tools retain their checks.

Sender-private requests belong in an authorized private native session, with explicit DM
isolation. They must never be imported into the shared channel transcript, shared task prompt,
workspace references or answers. A private Slack channel is shared with its members, not
private to the initiating speaker. Task state stays in private `OPENCLAW_STATE_DIR`, outside
public workspace references; no production state is migrated or read.

## Cancellation and user-directed changes

The pilot deliberately implements **native cancellation plus fresh delegation**, not
in-place ACP steer. `subagents` supports list/wait/cancel; `sessions_send(mode="steer")`
targets an active embedded run. ACP's native command route creates a private admitted
execution context, which this integration neither imports nor fabricates.

Native `cancelled:true` and a cancelled task projection alone are insufficient: active ACP
cancellation can await backend cancellation without joining the accepted turn's final cleanup.
`rein_task` additionally observes `api.runtime.subagent.waitForRun` for the exact canonical run,
requiring a terminal `ok/error` result with `endedAt`, no yield and no nonterminal liveness.
An unavailable/pending/observation-timeout result is cancellation pending, even if the native
task projection already says cancelled. Failed cancellation or a competing native completion
does not authorize replacement. Membership/invocation revocation also prevents replacement.

Only a confirmed cancelled and settled run returns `replacementAllowed:true`, with exact
replacement instructions. The same human turn may admit one matching native spawn on the
original runtime; compact dispatch does not consume that admission twice. An uncertain spawn
response requires native inspection, not a blind retry. Cancelled native completions are no longer
blocked before inference. A provenance-matched cancelled completion receives a report-only prompt
and no tool effects: label its old scope, preserve partial evidence, disclose performed/uncertain
actions, and use the captured destination. This ends delivery normally rather than asking native
announcement to retry. Stop/status/change return available native partial evidence and explicitly
state that cancellation is not rollback. Native cancellation itself may suppress the usual
announcement; this slice does not promise a later report or synthesize another delivery job.
The expanded native run observed cancellation evidence in stop/status, not a cancelled announcement.
The provenance-matched report path and no-block behavior are unit-tested.

## Reply and research contract

Research omits `completionTarget` and uses native completion announcement through the parent and captured original reply
route. Parent-only silent completion is not selected for this pilot. The parent reviews the
shortlist against requested size/scope and includes sources, mission fit, eligibility constraints
or explicit unknowns, and contact priority per entry. It labels synthetic/unverified material.
An unrelated conversation may continue while the child runs; it does not retarget completion.
Research never authorizes outreach.

Coding retains existing ACP/Codex backend configuration, client-native login, status/progress
and terminal-result delivery. No credentials are copied or routed through Magpie. The legacy
restricted ACP controller remains available unchanged by default; **do not re-enable it in the
production trusted-host profile**. Main/development bindings and Magpie policies are retained.

## Opt-in local configuration

[Example fragment](../../../config/slack-task-loop.example.json) is synthetic and local-only.
Merge it deliberately into a disposable profile with its existing native Slack admission,
main/development bindings, model/Magpie routes, acpx backend, coding-client authentication and
runtime/attempt limits. Startup requires native ACP enabled, dispatch not disabled, an explicit
backend, the configured harness in `acp.allowedAgents`, the existing parent in native host mode
(`sandbox.mode=off`), conversation/prompt hooks and `tools.sessions.visibility=tree`. It does not
force legacy tool allowlists, command bans or binding changes. Both compact and canonical ACP
calls fill omitted `agentId/cwd/mode/thread/streamTo`, reject overrides and retain one-shot parent
progress, including replacements. The configured cwd bounds the requested working directory;
it is **not an OS security boundary**. Preserve existing arrays/agents/plugin paths; the fragment is not a
replacement deployment configuration. Add `rein_task` to the existing tools, and install the
skill through ordinary workspace discovery. Put native state outside any public workspace.
There is no installation, migration or account setup in this slice.

For rollback, set `plugins.entries.rein-acp.enabled=false` and remove only its additive tool
configuration. **Do not set `taskLoop=false`: that selects the legacy restricted controller.** Do not delete/move native task/session records or change
existing bindings. Production enablement remains a separate operator action.

## Source evidence at the pin

- `src/agents/subagents/spawn/subagent-spawn.ts:682`: accepted real run/session identities.
- `src/plugins/runtime/runtime-tasks.types.ts:17`: public owner-bound reads and cancellation;
  async reads use `tasks.async.runs`, native cancellation remains on `tasks.runs`.
- `src/tasks/task-registry.types.ts:162`: native session owner, actual run and result fields.
- `src/tasks/task-registry-cancel.ts:265`: exact ACP run/instance cancellation and terminal races.
- `src/acp/control-plane/manager.cancel-session.ts:169`: accepted-turn cancellation/cleanup distinction.
- `src/gateway/server-plugin-subagent-runtime.ts:430`: public `waitForRun` preserves Gateway evidence.
- `src/gateway/agent-turn/agent-job.execution-settlement.test.ts:82`: native execution-settlement evidence.
- `src/agents/subagents/announce/subagent-announce-direct-delivery.ts:102`: parent-only versus
  captured external reply delivery, with primary-agent review.
- `src/plugins/tool-types.ts:83`: public contextVersion-2 final invocation checks.

## Verification and pending work

### On OpenClaw 2026.11.13 (December 1, 2026)

`verify-slack-task-loop` passes on the pinned 11.13 build. The plugin did not need a change for the
"original research delivery" deadline. The scripted model failed on 11.13 for four reasons:
- 11.13 sends host context as separate `OpenClaw runtime context:` user messages.
- It merges stored refused messages into the current user message.
- It pairs completions with an untagged `[Inter-session message]` stub.
- It asks once, after a user turn with tool work, whether anything can still advance
  (`openclaw.plan-completion-check`). The reply to that check replaces the turn's earlier answer.

The decoder now handles all four; `tests/slack-task-loop.test.mjs` covers them. Scenario ports:
- **Model-issued cancel.** Stop and change answer `cancellation_pending` with `model_cancel_required`.
  The scripted model then calls `subagents` with `action: "cancel"` and exactly that `runId`, and calls
  the same `rein_task` action again to confirm. The verifier checks four things on the real gateway:
  - the cancel carries only `action` and `runId`;
  - native reports the run killed;
  - the confirmation is settled;
  - foreign sessions' cancels are still forbidden.
- **Pending ACP change.** This scenario stops before the cancel, so it still proves that a pending
  cancellation starts no replacement. The settled change issues the cancel. The native cancel waits for
  ACP cleanup, and a cleanup that never finishes blocks that tool call. The old run's completion then
  usually arrives inside that same human turn, not as a standalone wake. The verifier accepts either a
  standalone cancelled report or that injected completion with a cancelled/no-result status.
- **Failing ACP cancel.** On 11.13 the backend refuses, and its cleanup then ends. The verifier pins
  the observed outcome:
  - the model's native cancel returns only after the backend turn settled, reporting
    `Subagent execution settlement failed`;
  - the run ends cancelled;
  - the confirming change is `cancelled`, settled, and allows one replacement;
  - the replacement starts after the old backend turn settled. Event order and timestamps are both
    checked, and the fixture waits for the replacement's native start before finalizing evidence.

  On 2026.9.5 the plugin's own cancel fails, and the change still ends `cancellation_failed`.
- **Partial evidence.** A running native run has no progress summary on 11.13, so partial evidence is
  asserted on the settled change instead of the pending one.
- **Message timing.** Each fixture message now waits for its own turn. A message that arrives during
  another turn is queued, and its reply goes out through outbound delivery.
- **Refused messages (#330).** 11.13 stores a human message at reply admission, before
  `before_agent_run`. Before #330 a refused message therefore stayed in that session's history. The
  dispatch guard now refuses it before admission. The verifier asserts three things:
  - no later model request contains the non-member's text;
  - none contains the revoked member's change or stop text;
  - every request that carries the revoked member's one possibly stored message also carries its refusal.

  Neither person gets a run. In the verifier the revoked messages arrive while the research run is
  active, so the cache is bypassed and none of them is stored.

`--reject-completion-thread` still reproduces the documented delivery gap below. On 11.13 the failed
thread delivery is not retried at channel level.

### Earlier results

Run with the supported local toolchain; parent owns dependency installation and native build:

```sh
.toolchain/node_modules/.bin/node --test tests/slack-task-loop.test.mjs
.toolchain/node_modules/.bin/node scripts/verify-slack-task-loop.mjs
```

Current targeted unit result: **19 passed / 0 failed**. This includes fixed ACP defaults and
forbidden overrides at both hooks, startup validation without main/development mutation,
revoked raw session reads, missing-context refusal, cancelled report/partial evidence, and two
concurrent turns on the **same** runtime. A membership-await race admits only one canonical
replacement; the compact outer hook does not consume it, and the other active task survives.
The scripted-model decoder covers native progress/completion inside an active tool turn,
a fresh background turn, and a completion coalesced before the first inference of a new human request. Stubs do not prove native behavior.

The parent verified the pinned native build, existing `verify-director-acp` and
`verify-sa-ops-cron` regressions, plugin loader and native workspace skill discovery in isolated
HOME/state. Repository tests passed: **1333 tests / 1331 pass / 2 existing conditional skips /
0 fail**. The final decoder edit also passed all 19 targeted tests. Scaffold/diff checks and
vendor source cleanliness passed the local handoff. Remote CI and review are now tracked in
[PR #74](https://github.com/rein-protocol-foundation/nori-agent/pull/74).

The Gateway script loads the real plugin with the actual pinned loader, uses native synthetic
Slack ingress and scripted loopback inference through Rein Router/Magpie, starts actual native
research and ACP tasks, and checks native read/change/stop refusals across channel/account/
private-session/thread boundaries. The synthetic ACP backend deliberately acknowledges
cancellation while retaining run cleanup, then releases cleanup under fixture control. The
script must prove no replacement before settlement and one fresh actual run afterward; it also
exercises backend cancellation failure. Sources and coding data are explicitly synthetic;
no actual research, file edits, paid provider or real Slack call occurs.

Native runs so far:

- First run failed: missing native `contracts.tools` declaration prevented registration;
  the declaration and fail-fast loader assertions are now present. It also exposed that native
  children must bypass interactive human admission, now handled with public SDK classifiers.
- Second run passed actual loader, canonical task resolution, shared-member status, native
  cross-scope refusals and original-thread routing, but failed the synthetic model decoder's
  completion selection. Its historical status response is not a successful shortlist delivery.
  A focused regression now recognizes only the actual native completed-task event block.
- Third run passed research delivery after the decoder fix, then failed before ACP execution
  because the synthetic backend omitted required configuration controls. It now exposes the
  same set_config_option/set_mode controls as the existing ACP fixture; no runtime policy changed.
- Fourth run passed the complete native cancellation-pending/settled/failure sequence and
  admitted exactly one fresh native ACP replacement after actual backend cleanup.
- Fifth run passed expanded checks: all six nonmember/revoked read/change/stop requests
  rejected before inference; a second current member controls the first member's ACP task;
  native ACP progress and final result reach the original thread. The canonical research task,
  four foreign-scope read/change/stop sets and original-thread shortlist also passed.
- Sixth run passed the same complete checks on the final explicit-success result envelope.
  Successful status/cancellation observations are not misclassified as tool failures merely
  because the underlying task is cancelled; a task's diagnostic is returned as `taskError`.

Retained **superseded pre-review** sixth-run passing synthetic evidence:
`/var/folders/wg/2v96p0b11nvd57tglhqxrjbw0000gp/T/nori-m1-m2zFC8/`
(`loader.log`, `evidence.json`, `gateway.log`, `model-requests.json`). A subsequent strengthened
pre-review run at `.../nori-m1-Hn3DIp/` was interrupted before Gateway evidence; it is neither a
pass nor a product failure.

Earlier expanded review runs (retained failed evidence):

- `.../nori-m1-cUQNlX/`: actual research change/stop reached cancelled + settled and research
  replacement obtained a distinct native task/run. ACP replacement was accepted, but its immediate
  public canonical lookup returned unavailable while the eventual native record exists. Fast ACP
  completion was delivered into an active requester turn; the expected separately reviewed final
  report did not arrive before the fixture deadline. This run failed that deadline.
- `.../nori-m1-YdEtnM/`: replacement ACP was held until the parent turn finished; its final report
  reached `channel:CFIXTURE1`, thread `1000.001`. The fixture completed, but final assertion failed
  because canonical replacement ID was absent from tool evidence. Request-log inspection shows
  the synthetic decoder selected `M1_OTHER` after a native progress context, so it **did not make
  the replacement status call**; this is not a second SDK lookup failure. The decoder has since
  been corrected and its added unit regression passes. Subsequent parent checks are recorded below.

The expanded retained evidence additionally observes native research cancellation/settlement,
new actual research run, explicit stop without replacement, real post-admission history/list
revocation refusals, and ACP pending/settled/failed cancellation. Initial and unrelated messages
use the **same** native session key but threads `1000.001` and `1000.999`; the original shortlist
and replacement ACP final use `1000.001`. A separately keyed thread is tested as a foreign scope.
Research original/replacement use the same effective default `rein-magpie/standard` and sampled
native read/exec/spawn capability surface. This does not claim arbitrary child option transfer.
Sources, transport, model and ACP backend are synthetic; no live research acceptance is implied.

Evidence directories share the prefix
`/var/folders/wg/2v96p0b11nvd57tglhqxrjbw0000gp/T/`; each expanded run retains `loader.log`,
`evidence.json`, `gateway.log`, `model-requests.json` and isolated native state. Nothing from
these directories is committed. The first expanded run's eventual native canonical record is
only diagnostic evidence, not a successful public tool response or user receipt.

Final parent review preserved these additional failures before the successful replay:

- Immediate canonical ACP lookup can be unavailable after a real accepted spawn. The skill and
  prompt now report the actual accepted run/session, avoid retries, and resolve canonical ID on
  the next authorized request. The final native fixture exercises that later status request.
- `nori-m1-R51qbo`: a coalesced completion made the synthetic decoder omit a new stop request.
  Fixed the decoder's current-human-turn precedence and added regression coverage.
- `nori-m1-hzn15O`: all behavioral checks up to the storage assertion passed; the assertion
  incorrectly expected the full predecessor link in ACP's 160-character Task summary. Source
  inspection confirmed `summarizeBackgroundTaskText`; the fixture now checks real native row
  identity/owner/goal summary and unchanged full input at the actual native backend boundary.
- **Final passing expanded run: `nori-m1-PzyVU6`**, containing the real loader/Gateway/native
  state and synthetic evidence files described above. It verifies research change/stop/new run,
  ACP pending/settled/failed cancellation, accepted run then canonical status, original-thread
  final delivery, backend predecessor/criteria input and all authorization assertions.

**PR follow-up (2026-11-12):** user authorized push, PR creation and CI/review fixes only.
[PR #74](https://github.com/rein-protocol-foundation/nori-agent/pull/74) contains the #60 slice.
Merged main `4d62769` into this branch as `c67ae12`, retaining both sets of acceptance records
when resolving two documentation conflicts. No #72/#73 source changes were rewritten.
After installing the already locked `@resvg/resvg-js` dependency newly required by main, the
combined local suite passed **1346 tests / 1343 pass / 3 conditional skips / 0 fail**. The first
combined run failed solely because that dependency was not yet installed; no source fix was needed.
Codex automatic code review completed for implementation `46b7be3` with no findings. Current
head CI/review status is authoritative on the PR; the merge changed no #60 implementation.
Owner: Codex. Next: finish PR CI/review checks and report, without merge or another Issue.

**Handoff:** review PR #74, then separately authorize live Slack/research/Codex acceptance and
any merge/deployment. Product checkboxes remain unchecked; M0/M2/M3 are
unchanged. No sidecar store, polling service or upstream patch was added.

Native acknowledgement plus a cancelled Task can precede ACP cleanup; actual synthetic native
evidence proves the extra Gateway wait prevents replacement in that interval. Native delivery can
be queued into an active requester turn, so a scripted model must handle that context truthfully.
General memory readiness, arbitrary harness shutdown guarantees and restart recovery are not
established. Live Slack/research/Codex acceptance remains pending.

### Slack completion delivery after a background task

The Slack task loop clears a parent-only completion target on an admitted one-shot
native spawn. OpenClaw merges hook overrides onto the original tool arguments.
An explicit undefined override restores native delivery to the captured origin.
The normal Gateway probe passes a parent-only target deliberately and checks the
reviewed final answer, destination channel and thread on the synthetic transport.

Run `node scripts/verify-slack-task-loop.mjs --reject-completion-thread` to exercise
the open same-channel fallback requirement. The synthetic Slack transport rejects
only the final thread post with `thread_not_found` and accepts a top-level post.
On OpenClaw 4a11f89e84 the probe fails. The durable send keeps its dispatch marker,
then recovery requires provider reconciliation. The plugin's best-effort
`message_sent` observer receives no failure at this point.

**Proposed OpenClaw extension.** Carry an optional same-channel fallback policy
on externally deliverable task-completion intents. The Slack adapter should
classify a provider-confirmed missing or unreplyable parent as a rejected thread
send. The native queue owner can then record a route transition on the same
intent, clear its thread and reply identifiers, and deliver the outstanding
payload parts under the original account and channel. Persist this transition
before sending, including the acknowledged part receipts, so restart and retry
use the same destination and preserve attachments. A timeout or ambiguous send
still requires reconciliation. Record completion against the Slack receipt for
the actual destination. A rejected channel post must remain visible as failed.

Super Agent now owns delivery of reviewed text for managed Slack continuations.
Its restart regression exercises a channel fallback and a lost acknowledgement.
The native announcement probe above still describes tasks running outside Super Agent. See [receipt-gated Slack reports](task-continuation.md#receipt-gated-slack-reports--2026-11-29).
