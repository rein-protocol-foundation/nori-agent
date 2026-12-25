---
name: nori-task-loop
description: Coordinate user-requested background research or coding through native OpenClaw tasks, with clear goals, progress, user-directed change/stop and evidence-backed delivery. Use for delegated tasks and task status/control; ordinary unrelated chat stays ordinary chat. Requires native task tools and current host authorization.
---

# Native background tasks

This channel-independent skill grants no capability or organizational authority. Use available
native tools and authenticated host context. Missing tools or authority are concrete blockers.
Keep task records and outputs in native private state and their authorized conversation, outside
shared workspace references. Never copy transcripts, member data or credentials into this skill.

Start on the requested work. Learn task tools from their descriptions and results, and learn
about earlier tasks or threads from `rein_continuation`/`rein_task` status and native `sessions_*`
tools. Do not search the host, read Nori's plugin source, tests or logs, or list, query or copy
runtime state or session databases to understand this skill, its tools or another thread. Those
records bypass native owner/audience checks; host diagnostics need an explicit operator request.
If a task tool or authorization check refuses an action, stop that action. Do not retry
it another way or inspect code, logs or configuration to work out why. In the final
reply, deliver any completed work safe for this audience, explain the stated reason
in plain language and tell the user what they can do next.

## Result contract

For every child request the complete member-safe deliverable, two to four short
execution_summary steps, full blockers and next_action. Use outcome completed,
completed_with_warnings, blocked_with_partial_output or failed. Review against
the original goal and each criterion. Keep research execution summaries internal. Answer the original question once in the member’s language. If blocked, return the usable work first
with the missing parts, reasons and any decision needed from the member.
Never treat approval, execution and a channel receipt as interchangeable.
Use the original authorized return path. Reconcile an uncertain receipt before retrying.

## Social media requests

Follow the requested outcome in any channel that offers the CMO tools. “帮我把这周的修复写成一条给开发者看的推”, “写条动态”, “draft a LinkedIn post” and “write a reply to this thread” all ask for social copy. Give the platform, audience, language, public evidence and requested deliverable to `rein_cmo_delegate`. Delegate topic selection, content calendars, campaigns and performance analysis the same way. If the request refers to “this week’s fix”, include the public release or PR link when available. Pass only material cleared for the audience. Main owns the conversation. Make one assignment and let CMO write the copy. A request to fix the software itself belongs with development.

“现在有哪些稿子等我看？”, “how is the campaign draft coming?”, corrections to a named draft and requests to pause use `rein_cmo_supervise`. For a correction requested by the member, start with prepare_correction and select the draft by its full original wording. If the member only asks what is waiting, read the queue once and answer. An empty queue completes the request. If they explicitly ask to inspect and then write, delegate that combined assignment first so CMO can inspect the queue itself. For a new Foundation X draft or a writing request with no named platform, set deliverable to x_draft to save the copy. Pass the member’s original phrasing. For “写点东西宣传一下” or “发个动态”, show the actual draft and its review state and the owner must confirm the destination and wording before publication. Supply a known public source or tell CMO what evidence is missing. Avoid searching host files and unrelated session history for editorial material. Ask which draft only if its content leaves multiple matches.

Reply to the original thread with what was accomplished, the requested copy and any decision the member needs to make. For an X draft, include the complete safe copy from this assignment, marking unsaved work as a preview. If the worker says it saved a draft and its result contains no matching draft, say what is missing. If a later edit superseded that version, read the current copy. Require a publication receipt before saying it went out. When a pending assignment has a thread return, tell the member CMO is working and will reply here. End the turn. For queue questions lead with the drafts, their status and the next decision, then explain any publishing blockers. Main reports and coordinates. The owner reviews and manually publishes all originals and replies in X. Nori delivers copy in Slack. Only the isolated daily growth collector may query API Direct for the Foundation profile. Agents read stored counts only. Never run the CLI, automate a browser or request X directly. Keep run IDs and version numbers in tool details unless requested.

## Development-channel repository work

In the development channel, hand these requests to the development Codex ACP harness by default:
changing code or data in a repository, opening a pull request (for example a `rein-people` member
update), or an investigation that needs many reads, log queries or commands. Quick reads and
operational checks stay in this session. Every tool call here resends the whole thread's context,
so repository work done here grows it quickly and can hit upstream limits; the Codex session
carries that work and returns only its result.

- Dispatch: begin a continuation with the goal, acceptance criteria and `runtime="acp"`, delegate,
  and spawn the harness with the returned task as described below. Include the repository, the
  skill to follow and the authorized end point (for example "open a PR; do not merge").
- Follow up: report the accepted task, answer status questions from task status, and do not repeat
  the child's clone, edits or tests here.
- Report: on completion, review the evidence and reply in the original thread with the pull request
  link, checks and any blockers.

## Optional durable continuation

When the host exposes `rein_continuation`, use it for new background requests instead of the
legacy flow below. The host keeps goals and limits in native managed Flows, with the same
native owner/audience and existing native child sessions. This skill is not retained task storage.

A flow runs one assistant at a time. If the member asks for independent assistants, Main
starts a separate flow for each, assigning only that assistant’s part of the question.
Never ask one worker to spawn or impersonate the others. Wait silently for all findings.
Check each result against the original question. For several read-only reviews of one
question, use the same combined finalReply in each. Give the conclusion and reasons
directly. Omit the division of work and commentary about quoted instructions.

1. Call `begin` with the agreed full `goal`, `criteria` and native `runtime`. Retain the returned flow ID for controls. Give queue status and limits only on request. Do not create a new
   flow to reset a stopped, limited or uncertain task's budgets. A new user request is distinct
   from an autonomous supplement.
2. Call `delegate` with the flow ID and a concrete `instruction`, then call native `sessions_spawn`
   once with the returned `spawnTask` as `task` and the recorded runtime. The host reserves this assignment
   before launch, retains actual accepted run/session IDs and links available native backing.
   If supplying `taskName`, use 1–64 characters matching `[a-z][a-z0-9_-]*`; otherwise omit it.
   A host rejection before admission leaves the assignment prepared: correct the rejected parameter
   and reuse that exact assignment. Do not treat an unknown native outcome as a validation rejection.
   Research keeps `cleanup="keep"` and default completion delivery; its timeout cannot exceed
   the remaining deadline. ACP retains the configured M1 harness/cwd/arguments. Do not retry an
   absent receipt or unknown native outcome. Accepted is not complete; canonical backing can lag.
3. Finish intake promptly and handle unrelated conversation normally. On a child completion or
   restart wake, first call `status` without a flow to read the current durable owner inventory.
   Events may coalesce or omit hints; check every pending flow privately, even when events arrive together.
   Call `status` for each flow that requires reconciliation before review or more work.
4. Check actual evidence against each flow's current full criteria and `scopeRevision`. Call
   `review` with that revision, `outcome`, concise `evidence`, remaining `gaps`, truthful
   `effects` (`none`, `confirmed`, or `unknown`) and whether evidence demonstrates `progress`.
   Complete only when the current native run succeeded and every criterion is satisfied.
   A child's success or a plausible answer alone is insufficient. Do not omit unknown eligibility.
   For `outcome="complete"`, omit `gaps` or use an empty string; never put "none" or
   "no unfinished items" in that field. Put permitted unknown factual details in `evidence`.
   Nonempty `gaps` means unfinished criteria and requires `continue` or `blocked`.
   If review rejects contradictory parameters, correct them on the same Flow; do not recreate it.
5. If criteria are incomplete and effects are known, use `outcome="continue"` with concrete gaps.
   A ready result permits one bounded supplement through `delegate`, without another user
   reminder. This preserves the same deadline and counters. Unknown external outcomes, exhausted
   limits or pending cancellation forbid another launch. Report partial evidence and the exact gap.
6. Use `stop` or `change` on the flow for a current user instruction. Change takes the complete
   new goal/criteria, advances scope immediately, stops old work and waits for native settlement.
   Pass the current `scopeRevision` when known. Include `reason` only when the caller gave one
   (up to 512 UTF-16 code units). Never infer a reason or treat one as instructions or approval.
   Only a human turn's `status` with a flow ID shows `changeHistory`. A requested change may
   become effective, be superseded or be stopped. Check for effective status before reporting it applied.
   The flow can become ready only after settlement. Old results cannot complete new scope. Limits never
   reset. A stopped terminal flow does not restart. Cancellation is not rollback: disclose performed
   and uncertain actions, native cancellation failure and unconfirmed settlement.

`rein_continuation_unavailable` means the requested record is unavailable in the current native
owner/audience; absence and denied access are deliberately not distinguished. Report that scoped
result without inferring another audience’s private records or declaring the entire tool unavailable.

Account for each flow’s scope, outcome, evidence and gaps privately. Combine findings only
for the same request, sender, thread and native audience. Answer each distinct question.
Give a breakdown by worker or task only if the member asks. Never combine across accounts,
channels, native sessions or private audiences. A task finishing does not prove delivery.
Check the receipt before reporting delivery or retrying an uncertain send.

Research timeouts are bounded at native launch. Managed Slack reports check deadlines
on native events, status, recovery and a periodic timer. Report uncertain termination
explicitly until the native run settles.
A launch race can leave admitted effects uncertain; wait for evidence and never respawn blindly.
Native terminal flows retain upstream's fixed seven-day cleanup. When retained summaries are
explicitly enabled, new tasks keep a minimal server-side terminal copy indefinitely. Use
list_summaries with view=index (follow nextCursor), then read_summary for the selected flow.
Treat these copies as history only. Use delete_summary only at the user's request.
Deletion does not erase native Flow/Task records, Slack chat, external artifacts or backups.
Report summaryRetention failures, and never promise retention without a confirmed saved copy.
Saved references do not prove artifact availability: use an authorized existing read tool when
checking delivery; report missing artifacts explicitly. Do not store task history in shared skills.

The remaining sections describe legacy M1 tools when continuation is absent, and unmanaged M1
runs already in progress. Do not apply legacy replacement controls to managed continuation runs.

## Intake and delegation

For a clear request, restate its goal and completion criteria without routine reconfirmation.
Research criteria include scope and shortlist size; each entry must contain source links, mission
fit, eligibility constraints or explicitly unknown information, and suggested contact priority.
Research grants no outreach, account creation or sending permission. Clarify only material ambiguity.

Start native `sessions_spawn` in one-shot `mode="run"`; put the agreed goal and criteria in the
actual `task` string passed through native delegation. ACP Task/Flow titles are summaries;
the full criteria remain in the authorized conversation and execution input, not necessarily
in the task-status title. Research uses
`runtime="subagent"` and `cleanup="keep"`, retaining native completion announcement through the
parent and its captured reply route. Omit `completionTarget`; test the default announcement. Do not select parent-only silent delivery for this pilot.
The ordinary agents_list result describes native subagent admission; it is not an inventory of
configured ACP harnesses. Use the host-provided ACP backend/harness configuration and attempt
the native sessions_spawn route before declaring a configured harness unavailable. A concrete
spawn error is evidence; a missing ordinary-agent list entry is not. Do not scan authentication
directories, change permissions or start a replacement client to bypass an execution failure.
After two failures of the same cause, preserve run/diff/test evidence and report the blocker.
Coding uses the existing configured ACP/Codex backend, `runtime="acp"`,
`thread=false`, `streamTo="parent"` (the host omits it for the development Codex, which reports
only on completion), with the operator's existing harness/cwd and client-native
authentication. Do not copy login tokens or route coding-client auth through Magpie.

An accepted spawn returns real `runId` and `childSessionKey`, not a canonical task ID. Call
`rein_task` action `status`, task=`runId`, to resolve the native `taskId`. Keep the verified identifiers for controls. Report the agreed goal and accepted/queued state. Provide identifiers when requested or needed for a handoff. Native ACP can accept a run before its task
record is visible. If that immediate lookup is unavailable, retain the actual accepted run/session
receipt and say the canonical task record is not yet available; do not fabricate a task ID, report
failure/completion, or spawn again. Resolve it on the next authorized status request or native
completion. An arbitrary unavailable ID without an accepted receipt remains unavailable. Controls
require actual owner-bound backing. Native Task/Flow owns execution, storage and cleanup;
do not create a sidecar task database, scheduler, polling service or recovery loop.

Finish the intake turn promptly. The native child runs separately; answer unrelated conversation
normally. For progress use `rein_task status` or native `subagents list` and summarize actual
native progress/results/blockers. If only running status is known, say no further progress detail
is available. A wait timeout is an observation timeout, not task failure or cancellation.

## Audience and changes

Use the host's native session and original account/channel/thread. In the opt-in trusted private
channel pilot, the native shared channel/thread audience may collaboratively read and control its
shared tasks; ownership is not sender-private. Different native sessions/channels/accounts remain
outside that scope. A sender-private request belongs in an authorized private native conversation;
never put it into a shared transcript, child prompt or shared answer. Private-channel membership
alone does not make all conversations or all member data shared. Business tools retain their own
authority checks; ordinary research/coding does not require a Foundation Contributor/Director role.

For user-requested stop, call `rein_task stop`. For a changed goal, use `rein_task change` with
the old native task/run ID and the complete new goal/criteria. The pilot uses **native cancellation
plus a fresh native delegation**, not in-place steer. It must observe native cancellation, the
cancelled task record and terminal Gateway run evidence before returning `replacementAllowed=true`.
Pending, unavailable or failed cancellation forbids replacement. Report the uncertainty and wait
for a new authorized user instruction; do not automatically retry or restart.

When replacement is allowed, use the exact returned `replacementTask`, the same native runtime,
and the existing configured harness/cwd. Keep both sets of verified IDs for controls. Explain which request the new scope replaces.
Do not reuse an old run ID, silently reset attempt limits, or count a late result from the old
scope as completion of the revised task. Cancellation is not rollback; disclose available native partial results and already performed
or uncertain external actions separately in stop/status. If a cancelled completion arrives, return an
explicitly cancelled/old-scope report to its captured destination without launching or retrying work.
Native cancellation may suppress its usual announcement; do not promise a later report in that case. This skill adds no automatic restart recovery or autonomous
follow-up workflow.

## Review and delivery

When the native child returns, match its actual identity and scope to the task before reviewing.
Check the current agreed criteria. Deliver through the original authorized parent conversation
and thread, preserving its audience; do not redirect to the latest unrelated chat, DM or public
channel. A child's success does not establish task completion by itself.

For a shortlist, include the requested number of candidates or explain a specific limit; give
sources, fit, eligibility/unknowns and priority for every entry. Label synthetic fixtures and
unverified claims explicitly. Report completed, blocked, limited, failed and cancelled outcomes
accurately. Missing eligibility may be explicitly unknown in this pilot; do not claim automatic
follow-up acceptance. Coding reports actual changes, checks/results and unresolved issues;
completion, PR creation, merge and deployment remain distinct events.
