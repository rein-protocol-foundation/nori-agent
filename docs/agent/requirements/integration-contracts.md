# v0.1 integration contracts: Slack, backend API, and money boundary

The v0.1 vertical slice is Slack identity, a Contributor proposal, a Board approval vote with a
result, and a read-only funds snapshot. This file lists what each boundary must supply, and what
v0.1 deliberately does not do. Broader provider work for activities, publishing and oversight is
deferred; see [decisions](decisions.md).

## Slack (official OpenClaw `slack` plugin)

| Item | Requirement |
| --- | --- |
| Transport | Socket Mode against the official plugin that ships in the pinned upstream checkout; no public webhook path is required. Socket Mode and the Discord Gateway deliver events over an authenticated long-lived connection, so there is no per-event signature on those two paths; Slack HTTP mode, when it is used, is HMAC-signed. Ordinary Discord messages are not signed. |
| Credentials | A bot token and an app-level token, supplied through the server environment or the runtime's own secret store. Config names environment variables, never values, and no token, signing secret or credential may appear in this repository, in plugin config, or in any tool result. |
| Workspaces | The approved workspaces are operator configuration: `foundationDb.workspaces` lists each workspace `id` with its own non-empty list of native channel IDs. The ingress relay carries the workspace ID the event came from, so a workspace the operator did not list is not a governance surface. |
| Sender | The acting user comes from the runtime's trusted per-message sender (`requesterSenderId`), which admitted channel and group messages carry the same way as DMs. No tool argument, display name or role label establishes identity. |
| Proof | A backend-signed assertion bound to (platform, workspace, user, channel, event) and to the calling Agent. The Agent obtains it from `POST /api/ingress/relay` and presents it on its later calls. It is a private closure: never a tool argument, never a tool result, never a status field, and no tool accepts a model-supplied actor. |
| Identity resolution | `POST /api/identity/resolve` with the proof. Canonical verified links held by the backend are the only identity source; the Agent reads no profile, email or display name, and one contact may hold several bindings with the contact's consent. A sender the backend cannot resolve fails closed: they may ask questions but cannot submit, vote or act. |
| Identity binding | Starting a bind returns a website URL the person opens in a browser; the person enters their registered email once and receives the binding code directly by email; completing it takes only that code returned from the original chat account (`POST /api/identity/link/complete` with `binding_code` and the proof). There is no email argument, and the backend derives the actor from the proof. |
| Channels | Explicitly approved proposal and Board channel IDs, in native Slack form. A call from any other channel is refused before any backend access. |
| Outbound messages | The v0.1 tools return results to the calling turn and do not post to Slack on their own. The result tool in particular only returns the result; nothing auto-posts it back to the channel. Any future posting must persist intent plus an idempotency key before delivery. |

### Transport endpoints

Every call is a JSON `POST` authenticated with the registered caller ID in `X-Rein-Caller-Id` and the
Agent credential in `Authorization: Bearer`. The base URL, the caller ID and the credential are
named by environment variables in the `foundationDb` block, never stored as values.

| Endpoint | Body | Purpose |
| --- | --- | --- |
| `/api/ingress/relay` | `{ platform, workspace_id, platform_user_id, channel_id, event_id, event_ts }` | Exchange an inbound event for a signed assertion; returns `{ assertion, expires_at }`. |
| `/api/identity/resolve` | `{ proof }` | Resolve the acting contact and its current role from canonical verified links. |
| `/api/identity/link/start` | `{ proof }` | Begin a binding; returns the website URL the person opens. |
| `/api/identity/link/complete` | `{ binding_code, proof }` | Finish a binding with the code the person carries back. |
| `/api/agent/operations` | `{ operation, input, proof }` | Every governance read and write. |

Operation names are lower snake case: `member_status`, `available_funds`, `get_poll`, `get_proposal`,
`list_ballots`, `get_vote_type`, `list_vote_types`, `list_candidate_proposals`, `get_revision`,
`submit_proposal`, `create_poll`, `cast_ballot`, `finalize_poll`, `record_proposal_revision`,
`approve_proposal_revision`, `apply_proposal_revision`.

## Backend API and the Foundation database

Members, directors, canonical identity bindings, proposals, polls, ballots and available-funds
figures live in the organization's own database, not in this repository. The Agent never opens a
database connection, holds no database credential and performs no database work: the backend
service owns the schema and the credential, and the Agent reaches the data only through the
operations above. Development and production share one project with isolated `dev_*` and `prod_*`
table sets, and the backend selects the environment; nothing in the Agent defaults it.

The slice's migrations live in the sibling Foundation repository `rein-protocol-foundation/ReinProtocolFoundation`,
which carries them on its PR #13 branch (PR #13, open). The current PR head is `78281fa`
("Recover Remote-Only Case 7 Same-Day Fixture Migration", 2026-09-28); the rename commit
`08542ad09932a4cefb62f230a9bdcf9fd4d32dfe` ("Complete Rein governance catalog rename through
triggers, constraints, and indexes", 2026-09-28) and the clock commit
`32977bfb6cd6ae73b81aa4b396f9ae1cb67d2ac8` ("Make the database clock authoritative for ballot
`cast_at`", 2026-09-27) are its ancestors, and the two schema files were first authored
at `4bd5ce8` ("Add the Rein Agent Slack identity, fund snapshot, and governance schema",
2026-09-26). The sibling repo holds pgTAP coverage (its governance suite, `supabase/tests/rls.sql`
and `supabase/tests/environment_parity.sql`), at a local plan count of 187 assertions (187/187, run
twice in an isolated container at the current sibling head). The two **applied** migrations are
verified read-only on 2026-09-27 with `supabase migration list --linked` against project ref
`ksgyfyysnojqrwfuyqwe` (project name `BeneficenceProtocol`), which lists both as remote:

| Migration | Adds |
| --- | --- |
| `20260924094436_rein_slack_identity_and_fund_snapshots.sql` | `rein_slack_links` and append-only `rein_fund_snapshots`, in both table sets |
| `20260924095705_rein_mvp_proposals_polls_ballots.sql` | proposals, polls and ballots, in both table sets |

The third sibling migration, `20260927103000_rein_mvp_ballot_cast_at_db_clock.sql`, was committed at
`32977bfb` and is present at the current sibling head. It is now **applied** to the linked remote
project: read-only inspection on 2026-09-28 lists the version in `supabase migration list --linked`,
and the two clock functions it installs are present. The database clock being authoritative for a
ballot's `cast_at` is therefore in effect in the linked project's schema, though no live ballot has
been cast there to exercise it (see "What the applied migrations do not prove").

A fourth sibling migration, `20260927110000_rein_governance_names.sql`, is committed in PR #13 and
ordered after `20260927103000`. It renames the five physical tables to their long-term names and
renames the two RPCs. It is **applied** to the linked project as of 2026-09-28: the linked remote
lists the version, and the ten renamed physical tables are present. The transition compatibility
views and RPC wrappers it created were removed by the later applied
`20260929045543_remove_stage_compatibility_objects.sql`, so only the long-term names remain.

**Applied order and compatibility.** They apply in filename order after the earlier community
migrations (the `202608120001` and `202608130001` families, which already provide
`<env>_contact_identities`): `20260924094436` first, then `20260924095705`. The second migration is
additive to the first and defines the phase-2 shapes this slice uses (vote types, the approve-only
ballot, the frozen candidate list, the `<env>_rein_finalize_poll` and
`<env>_rein_approve_revision` RPCs, created at that time under their original stage-prefixed names),
so the two are forward-compatible when applied in that order.
Each migration creates the `dev_*` and `prod_*` objects in the same transaction (the first defines
both table families explicitly, the second loops over `array['dev_', 'prod_']`), and `supabase
migration list --linked` is project-level, so the applied schema covers both prefixes. The local
app's `DATABASE_ENVIRONMENT=dev` is only a client-side default for which prefix a request reads; it
is not evidence that only the `dev_*` schema exists.

**Migration order.** The sibling migrations apply in filename order after the `202608120001` /
`202608130001` families: `20260924094436`, `20260924095705`, `20260927103000`,
`20260927110000`, then `20260929045543_remove_stage_compatibility_objects.sql`. All five are applied
to the linked project (the first two verified read-only 2026-09-27, the later three verified
read-only 2026-09-28), each by a human-run `supabase db push` or an equivalent reviewed step in that
order. The clock migration's `dev_*` and `prod_*` guards both assign `NEW.cast_at := now()` before
the window check, because the sibling migration loops over both prefixes. The rename migration is
applied, so the linked schema answers on the `<env>_rein_*` names, and the cleanup migration removed
the transition compatibility views and RPC wrappers, so the earlier stage-prefixed names no longer
resolve. Applying a migration is a schema step, not evidence that the Agent uses the schema: code
live end-to-end verification is still absent.

**What the applied migrations do not prove.** Applying a migration is not the same as the Agent
using it, and schema registration is not proof of any row. No Slack workspace is connected, no
backend service is reachable from the Agent, and no end-to-end read, write or vote has run against
either prefix. Neither the `dev_*` nor the `prod_*` table set has verified data or verified Agent
use, and the `prod_*` set is not a separate schema step to schedule: the objects already exist
there. Every tool result in this PR is from local modules and synthetic tests.

Required contract properties:

- Identity is canonical verified links held by the backend. The earlier email-to-contact path is
  gone from identity resolution. It performs no `<env>_contact_identities` email match, Slack
  profile lookup or `users.info` call. A contact may hold more than one binding, because a contact may consent
  to more than one; no contact-plus-platform-plus-scope uniqueness rule applies. Display names never
  establish identity, a sender the backend cannot resolve fails closed, and the Agent writes no
  binding of its own.
- `contributors.status = 'active'` is the only source of Contributor eligibility, and
  `people.person_type = 'director'` is the only source of Board eligibility. Free-text role fields
  are not consulted.
- **Ballots are approve-only.** A ballot records one or more approvals, or `abstain`, which means no
  approvals. There is no reject choice. The per-type maximum approvals per voter bounds how many
  approvals one voter may hold in a round, and the per-type candidate cap bounds how many candidates
  a round may carry; a round with a single candidate is valid. The counting rule is the highest
  approval count; an all-abstain round has no winner, and a highest-count tie must not be recorded as
  an official winner or silently broken.
- Poll options and the voting window are fixed when the poll is created; a change is a new poll, not
  an edit. Ballots are immutable and unique per poll and voter, so a repeated identical call is the
  same record and a changed choice is refused rather than overwritten.
- Every governance table enables RLS, grants nothing to `anon` or `authenticated`, and is reachable
  only by the backend service's server-side key. That key never leaves the backend environment: the
  Agent holds no database credential, and its plugin config names only the backend base URL, caller
  ID and credential environment variables.
- A funds figure is a human-entered snapshot in integer minor units with an explicit currency. It is
  append-only; a correction is a new row, and the newest `recorded_at` wins. An absent or unusable
  snapshot must be reported as explicitly unknown, never as zero.
- The schema also refuses writes it can reject on its own: `abstain` is a reserved option label, a
  ballot must name one of its poll's stored options (or `abstain`), a poll's options and window are
  frozen once a ballot exists, and deleting a contact or a poll that carries history is refused.
  Role checks run inside the inserting transaction against current role rows rather than trusting a
  caller-supplied role.
- Because role rows hold only current state, a database guard answers "is this person a director
  now". If role history becomes available, a guard should also accept someone who was a director
  when the record was written.

**Enforcement status.** The approve-only rule above is now the registered code path.
`rein_poll_open` refuses a caller-supplied candidate list, cap or option label
(`policy_argument_rejected`, and `legacy_options_unsupported` at the write layer) and assembles the
pool from stored proposals of the named vote type; `rein_poll_vote` accepts `approvedProposalIds`
only, an empty list is the abstention, and the backend freezes the candidate list and both limits
at insert time. The local migrations are the source of that enforcement. They are reviewed and
committed in the sibling Foundation repository (`rein-protocol-foundation/ReinProtocolFoundation`) and applied to
the linked `BeneficenceProtocol` project's `dev_*` set, but no registered tool has exercised the
backend end to end: the enforcement described above is proven by local tests only, and nothing here
is a live end-to-end result. The [next Events pilot](decisions.md#next-events-pilot) has approved
limits. An ordinary stored vote type does not establish that a particular round is the pilot.

## Naming and the rename migration

A pre-launch review asked for the stage-based naming to be removed across tools, tables, config and
skills. The names below are the current, stable v0.1 interfaces. The plugin and its configuration
use them today; the database reaches them through the forward migration
`20260927110000_rein_governance_names.sql`, which is committed in PR #13 and **applied** to the
linked project as of 2026-09-28. The transition compatibility views and RPC wrappers that briefly
kept the earlier stage-prefixed names reachable were removed by the later applied
`20260929045543_remove_stage_compatibility_objects.sql`, so only the stable names resolve in the
linked schema today. The rename gate is closed at the schema level; what remains is the live code
path (see "What the applied migrations do not prove").

| Interface | Current names |
| --- | --- |
| Registered tools | `rein_member_status`, `rein_funds`, `rein_poll_candidates`, `rein_vote_type_resolve`, `rein_proposal_collect`, `rein_governance_proposal_submit`, `rein_poll_open`, `rein_poll_vote`, `rein_poll_result`, `rein_proposal_comment_suggest`, `rein_revision_approve`, `rein_revision_apply` |
| Plugin config block | the `foundationDb` object under `plugins.entries.rein-operations.config`, including its `enabled` flag |
| Caller-visible refusal codes | `foundation_db_config_invalid` for a malformed `foundationDb` block, and `foundation_db_env_value_missing` for a named server environment variable that is unset or empty |
| `rein_status` flags | `foundationDbReadToolsEnabled`, `foundationDbWriteToolsEnabled`, `foundationDbCollectToolsEnabled`, `foundationDbFeedbackToolsEnabled` |
| Tables | `<env>_rein_proposals`, `<env>_rein_polls`, `<env>_rein_ballots`, `<env>_rein_vote_types`, `<env>_rein_proposal_revisions` |
| RPCs | `<env>_rein_finalize_poll`, `<env>_rein_approve_revision` |

The plugin's own names for tools, config, refusal codes and status flags are adopted in the code and
need no migration. The tables and RPCs are the part that lags, because the two base `20260924*`
migrations were applied under their original stage-prefixed names, so renaming them in place would
edit applied history; the forward migration `20260927110000_rein_governance_names.sql` does the
rename instead.

The migration was a release gate, not a wording edit: the base tables and RPCs were already applied
to the linked dev project, so the rename needed its own reviewed forward migration. That forward
migration is now applied, so the new table and RPC names exist in the linked schema; no document here
claims the Agent has used them live.

PR #13 is still open, and the `20260927110000` migration includes the rename work it needs to stand
on its own: in each environment it renames the ten helper and trigger functions alongside the five
tables and two RPCs, rewrites the bodies to the new physical table, helper and GUC names, and renames
the dependent triggers, constraints and indexes. The rename therefore no longer leans on the old
names it replaced. Because the migration is now **applied** to the linked project, it has become
part of applied history and is no longer editable; the two base `20260924*` migrations stay applied
and keep their historical filenames unchanged. Any further change to the naming layer must be a new
forward migration.

**Compatibility removal.** The rename migration briefly created ten old-name views and four old-name
RPC wrappers for callers that had not moved over. The later applied
`20260929045543_remove_stage_compatibility_objects.sql` removed all of them, so the earlier
stage-prefixed names no longer resolve in the linked schema and the stable `<env>_rein_*` names are
the only interface.

## Money boundary

v0.1 has no payment path. A passed vote is a decision record: it does not reserve, approve,
disburse or reconcile money, and it does not alter a funds snapshot. Payment, reimbursement and
settlement stay with authorized people outside the Agent, and the finance state machine in the
broader PRD is deferred.

## Recovery and replay

- Every refusal collapses to a fixed reason code. Provider text, the backend base URL, the workspace
  ID and the Agent credential are never echoed to a caller.
- Proposal and poll identifiers derive from the tool call ID, the acting contact and the action.
  Repeating the same call inside the same turn addresses the same record and is reported as an exact
  duplicate instead of inserting a second row.
- **That is not exactly-once across processes.** A tool call ID is not a trusted inbound message ID,
  and the current derivation is only memoized per turn, so a re-delivered Slack event, a retry in a
  new turn, or two workers handling the same event can still produce two records. Exactly-once
  semantics need a stable platform event identity; until one is wired, callers must not assume it.
- A failed read is never reported as an empty result. If stored ballots cannot be read, there is no
  official result; if stored options cannot be counted, the poll reports unavailable rather than a
  zero-vote outcome.

## Provisioning and seeding

Everything below is a human step with a review; no Agent tool performs it.

1. The two base migrations (`20260924094436` and `20260924095705`) are already applied to the linked
   project in filename order and define both the `dev_*` and `prod_*` objects. The clock migration
   (`20260927103000`) and the rename migration (`20260927110000`) are **applied** to the linked
   project as of 2026-09-28; the new `<env>_rein_*` names exist there, and the old names still resolve
   through the compatibility views and wrappers. Apply all four to any new environment in the same
   filename order, and never from a script that also runs the Agent.
2. Seed the backing identity and role records in the backend — the canonical verified links, the
   Contributor and director records — and an initial funds snapshot, by hand or through a reviewed
   administrative path. Do not seed fabricated people into a live environment.
3. Create the Slack app, enable Socket Mode, install it into each approved workspace, and invite the
   bot to the approved proposal and Board channels. The Agent reads no profile email, so no
   profile-email bot scope is needed for identity.
4. Record each approved workspace ID with its native proposal and Board channel IDs in
   `foundationDb.workspaces`, and point `foundationDb.backendApiBaseUrlEnvVar`,
   `foundationDb.agentCallerIdEnvVar` and `foundationDb.agentCredentialEnvVar` at server-side
   secrets in the Agent's environment.
5. Enable the `foundationDb` config block explicitly. Until then, no backend-backed tool is
   registered.

## Not in this slice

Weighted voting, quorum, recusal, competing-budget allocation, zero-budget fast track, activity
spaces, production reminders, outcome collection, articles, website publication, weekly oversight and pause
controls stay deferred. The experimental cores from PR #2 never reached the plugin entry.
The opt-in development tool `rein_simulate_activity` rehearses one synthetic timeline in memory.
It has no provider, scheduler, backend authority or persistent receipts. Governance mode and
agent profiles exclude it. Payment, signing, identity escalation and any on-chain or DAO migration remain outside
the Agent.

## Events pilot preflight

Run `node scripts/check-events-pilot.mjs < tests/fixtures/events-pilot.json` from the repository
root. The fixture is hypothetical. Supply only a synthetic plan with the same fields and whole-second
UTC instants (`YYYY-MM-DDTHH:mm:ssZ`). The required `anchor` is an explicit reference Wednesday for
checking fortnight parity across daylight saving changes. No date is installed or inferred. Use one
submission time per proposed candidate and a director count. Never supply identities or ballots.

Exit 1 reports invalid fields or unresolved boundaries. Exit 0 means only that the declared plan is
consistent. Both paths return `mayOpen: false` and `backendVerified: false`. The CLI cannot select a
live round, verify evidence, register a tool, change a poll or publish results.

Even on direct execution, `rein_poll_open`, `rein_poll_vote` and `rein_poll_result` reject
undeclared arguments before backend access. Passing an offline plan, a claimed freeze or a
successful report cannot silently fall through to an ordinary operation. Calls with only ordinary
arguments still use the stored rules. There is no trusted pilot selector on this path.

### Private Events ingress remains blocked

[Foundation #74](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/pull/74)
shipped a separate, disabled [private endpoint](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/blob/9f270db90e6f77de7345b1d6848f7cea5a1255e6/docs/events-vote.md).
It enforces cadence, intake cutoff, a pre-open electorate and candidate snapshot, the dynamic cap,
current eligibility, one approval or abstention, the closing clock, ties and approved release.
Its ballots are outside the ordinary poll tables. No pilot, anchor or recipient is configured by this change.

**Do not submit votes in Nori DMs.** A private conversation can enter ordinary processing.
[Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/) authenticates a WebSocket.
The event can contain the full message text, but cannot supply Slack's [original signed HTTP
bytes and headers](https://docs.slack.dev/authentication/verifying-requests-from-slack/).
An envelope ID, relay assertion, text called `rawBody`, or reconstructed JSON cannot substitute.
Never sign events locally. Switching to HTTP alone would still leave the following gap.

The [pinned Slack receiver](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/extensions/slack/src/monitor/ingress.ts#L441-L467)
admits the parsed event, with optional retry information. The
[queue serializer](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/extensions/slack/src/monitor/ingress.ts#L237-L273)
stores that body before acknowledgement and normal dispatch.
[`before_channel_ingress`](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/plugins/hook-message.types.ts#L6-L16)
can replace an event but exposes neither the signed request nor a terminal consume result.
`inbound_claim`, `before_dispatch`, reply guards and model hooks cannot undo durable admission.
No public hook here guarantees exclusion from diagnostics, history, memory and ordinary routing.
The [native probe](../../../tests/fixtures/slack-events-ingress-native.ts) checks this boundary
with an invented marker in a disposable queue.

**Prerequisites for any later adapter**

1. Require a supported transport-owned, exclusive interception point before logging, storage,
   replay, message observers, tools or models. It must verify Slack's original timestamp, signature
   and exact HTTP bytes, preserve them unchanged, and consume matching messages even on refusal,
   timeout or exception. Cover edits, threads and later history retrieval. No parallel listener,
   Socket conversion, re-signing, catch-all DM relay or ordinary poll fallback.
2. Bind a separately authorized round, account, workspace and dedicated `events.vote` caller.
   Accept only fresh top-level human IM commands for that round. Verify the bot's workspace,
   the original open IM and peer, and complete two-party membership immediately before the request
   and again before private return. Missing, ambiguous, shared, paginated or changed evidence
   stops the action. Never open a conversation or use a user ID, channel alias or alternate target.
3. Send only to the configured canonical HTTPS origin at `/api/agent/events-vote`, without redirects.
   Require exact action-specific projections. Approval and abstention share the same
   `{"recorded":true}` receipt. Candidates expose frozen titles and versions with limit one.
   Only current directors after close can get counts, abstentions and decision. Release requires
   independent approval and exposes only the decision. No error body, raw JSON, message or choice
   may enter logs or ordinary replies. Render untrusted titles as inert text without mentions.
4. Require durable single-use admission and delivery evidence across duplicates, concurrency
   and restart without retaining ballot content. On uncertainty stop silently. Never fall back,
   replay or resend. Prove isolation, verified return audience and private delivery before enablement.

**当前不可用。** Foundation 已发布独立的试点接口，默认关闭。现有 Socket Mode 私信可能包含完整
正文，但没有逐请求 HTTP 原文和签名。固定版原生插件在分发前持久化正文，入队前钩子不能独占消费
原始签名请求。不要在普通私信里投票。仅切换传输方式也不能保证隔离。后续须由上游在记录、重放、
路由、模型与记忆之前提供可独占处理的公开接口，验证真实签名。请求及回执前均须核实原工作区、
本人和机器人已有的双人私信，按操作严格限制响应，拒绝、异常、重复或送达不明时静默停止。
合成检查不代表已接入、已获开票授权或已完成真实受众验收。

## Activity reminder pilot

This optional service is outside the v0.1 chat tool surface. It does not grant approval,
create event spaces, or infer consent from published events. The backend must bind one private
space and one authorized recipient to each explicitly enrolled activity. Neither side may
enable delivery on the strength of a successful rehearsal.

**Authority.** Require an internal Slack profile, an approved workspace on that profile,
one pilot and 1–10 distinct activity IDs. Use the profile's HTTPS backend origin with a
separately enrolled `activity.reminders` caller. Read `NORI_ACTIVITY_REMINDER_CALLER` and
`NORI_ACTIVITY_REMINDER_CREDENTIAL` from the service environment. Reject reuse of profile
callers or credentials. No chat assertion or model-supplied recipient can schedule a send.

**Transport.** POST JSON to `/api/agent/activity-reminders/{snapshot,dispatch,receipt}`
with `X-Rein-Caller-Id` and a Bearer credential. No redirects or caches. Each request has
a five-second timeout. Bind every request to `workspaceId`, `pilotId` and `activityId`.
Require server-side caller and scope checks on all three routes. Errors carry no private data.

- `snapshot` takes only those three fields. Return them with `ok: true`, a positive monotonic
  integer `revision` and `status`. Increment the revision for any change including permissions.
  Only `active` permits work. It requires `approved`, `authorized` and `activeContributor` true,
  a stable `spaceId`, matching `leadId` and `acceptedLeadId`, canonical UTC `startsAt` with
  milliseconds, IANA `timeZone`, and explicit `snooze`. Pause during `handoff_pending` and
  retain `cancelled` permanently. Missing or inconsistent evidence blocks dispatch.
- `snooze` is null or a persistent record with `id`, `leadId`, `startsAt`, `timeZone`, `hours`
  (24 or 2), `minutes` (60) and `authorized: true`. The backend accepts a single request per
  activity from the verified lead before or at the unsent slot's deadline. It retains the
  actor, UTC start and zone at authorization. Apply the delay only when both start and zone
  match the current schedule. A change leaves the allowance spent. A handoff on the same
  schedule keeps the delay and directs future reminders only to the accepted replacement.
- `dispatch` adds `revision`, `spaceId`, `leadId`, `hours`, `dueAt`, `expiresAt` and `deliveryKey`.
  Times are Unix milliseconds. Define H as lowercase SHA-256 hex of a UTF-8 JSON array without
  whitespace. The key is H([H([workspaceId,pilotId,activityId]),startMs,hours]).
  The backend must atomically deduplicate and recheck the key, timing, revision, space,
  authority, consent and recipient on intake and recheck before actual delivery. The service
  never submits arbitrary message text. A revision mismatch must suppress the old work.
- `receipt` adds only `deliveryKey`. Both it and dispatch return `ok: true`, the same
  `deliveryKey`, a stable opaque `receiptId` and `status` of `accepted`, `delivered` or
  `rejected`. Acceptance requires durable intake. Only verified provider evidence establishes
  delivery. An unknown result stays uncertain. Never repeat a dispatch to obtain its receipt.

**Timing and recovery.** The gateway checks every 30 seconds. Subtract 24 and 2 elapsed hours
from the start, moving each quiet deadline to the first allowed local minute at 09:00.
Quiet hours include 21:00 and exclude 09:00. Add the one-hour delay to the adjusted slot and
reapply quiet hours. Skip deadlines at or beyond start, already past offsets on enrollment
or date change, and missed windows. The polling tolerance is 90 seconds, capped at start,
with a fresh quiet-hour check. The ledger claims the key before I/O. For up to 24 hours only receipt lookup and the optional
proof recovery below may continue for uncertain or accepted claims. Preserve unresolved rows for
operator review, including a crash between the claim and the HTTP call. Disabling the service
stops future polling without deleting receipts or recalling already accepted work.

### Optional private Slack delivery

The existing intake service accepts canonical lowercase activity UUIDs. A separate
`activityReminders.slackDelivery` opt-in pins one enrolled `activityId`, one `botUserId`,
one accepted `leadId` and the existing `spaceId` in the configured workspace. Other
activities remain intake-only. No chat input, draft, public event or role claim grants
permission. No additional scheduler or tool is installed. The service requires a
restricted Slack bot and a distinct Foundation machine caller scoped to `activity.delivery`.
Only the service reads `NORI_ACTIVITY_DELIVERY_CALLER`, `NORI_ACTIVITY_DELIVERY_CREDENTIAL`
and `NORI_ACTIVITY_DELIVERY_SLACK_BOT_TOKEN`. Never pass the bot token to Foundation.
The server must independently enable intake and delivery and authorize that exact binding.

1. Only a fresh, same-tick `accepted` dispatch can start a send. The Slack Web SDK checks
   `auth.test`, the existing D-prefixed [IM](https://docs.slack.dev/reference/methods/conversations.info/),
   and its [complete membership](https://docs.slack.dev/reference/methods/conversations.members/).
   The only members must be the authenticated bot and the approved local human. Refuse a
   closed, archived, shared or ambiguous space, any next page or missing membership proof.
   The IM example's `is_open` and optional `num_members` may be absent. Reject contradictions.
   `users.info` checks account status and workspace only. It never resolves identity by email.
2. POST `claim` under the same reminder prefix with the original dispatch plus `receiptId`,
   `botUserId`, `peerId` and the first verification time `verifiedAt` in Unix milliseconds.
   Foundation rechecks authority under lock and consumes the receipt once. Require HTTP 200,
   `ok`, the same key and receipt, a new v4 `attemptId` and an exclusive `notAfter` no later
   than three seconds from grant, five seconds from verification or the slot expiry.
   Persist the attempt before writing. Recheck bot, audience, revision, clocks, quiet hours
   and budget. Post fixed text once to that D ID with `client_msg_id=attemptId`. Never open,
   redirect, mention, retry, switch to a user ID or fall back to another conversation.
3. Only authenticated [history](https://docs.slack.dev/reference/methods/conversations.history/)
   in that same IM can establish delivery. Query the acknowledged timestamp or the narrow
   attempt interval if the response was lost. Require one unchanged top-level message with
   matching bot, client ID, text and timestamp. Persist the proof before POST `confirm`.
   Send only the original scope, `deliveryKey`, `receiptId`, `attemptId`, `spaceId`, `leadId`,
   `botUserId`, `clientMsgId` and `messageTs` (seconds with six fractional digits).
   Foundation checks the provider time against its actual claim interval and returns the
   bound delivered receipt. A channel receipt cannot establish that anyone read the message.

On restart only readback or identical confirmation may resume, under the unchanged grant
and audience. Preserve uncertain records for review. A later cancellation cannot determine
whether Slack accepted an in-flight write. Foundation and Slack have no atomic transaction.
Keep delivery disabled without synchronized clocks, current authority and complete provider
evidence. Disable the opt-in to stop transport while retaining intake and the private ledger.
