# Linear / GitHub task tracking

The repository command `npm run task:tracking -- <arguments>` invokes the same CLI as `node scripts/task-tracking.mjs <arguments>`.

Tracking: **Super Agent v2 / SA2-TASK**, independent of the original Super Agent PRD.
Status: live create, status projection and read-only recovery verified on two labelled synthetic issue pairs. The installation uses the existing REI ↔ rein-protocol-foundation/nori-agent pairing. See the [dated matrix](../verification/super-agent-v2-verification.md).

## Reuse before implementation

[Linear's official GitHub integration](https://linear.app/docs/github) already supports two-way issue
creation/sync. Configure the selected repository and Linear team there, with Nori's actual accounts.
Review audience exposure first: title, description, labels and synced-thread comments can be copied.
Existing issues need the official importer; do not bulk-import or create duplicates automatically.
The official integration remains the only mirror writer. Nori writes the chosen source, then reads
both sides; humans can edit either product, and native sync handles those edits without this CLI.

GitHub Projects custom workflow statuses are not mirrored by this integration. The first adapter
uses GitHub open/closed and completed/not_planned, with detailed workflow state in Linear. GitHub's
issue-status preview is not assumed enabled. This is explicit coarse projection, not exact equality.
Configure PR merge automation so product work can remain awaiting acceptance where appropriate.
Linear cancellation can also close associated PRs under its configured relationships; inspect that
existing automation before choosing a cancellation state. This adapter does not rewrite automation.

## Private configuration and identity

Start from `config/task-tracking.example.json` and save actual settings under ignored private runtime
storage. The example has synthetic identifiers. `nativeSync: true` records the operator's declared
prerequisite; it is not remote proof that integration setup has succeeded. Live two-way acceptance
must confirm that separately. Supply the real Linear workspace/project selection through its team
setup and explicit issue pairs; this adapter does not create teams/projects or change integration settings.

`actor.mode: nori` selects Nori's own explicitly configured account IDs and token environment names.
For user-account work, an operator provisions `mode: delegated`, `principalId`, `grantId`, `expiresAt`,
and the exact account/issue pair scope. Supply requester, resourceOwner, outputAudience and writeSources. A protected operator change can set revoked to true. Keep the credentials and configuration outside the authority of chat users. The CLI requires an owner-only configuration file, rereads its grant across network boundaries and verifies provider identities before writing. It must represent a real authorized grant. Configuration is
trusted operator input, not chat/model input; keep it and credentials inaccessible to unauthorized
callers. Loading a skill does not grant access to it. A broad shell runner must retain its existing
host admission controls. This adapter is not a universal delegated-credential broker for other tools.

Every action checks the actual GitHub `/user` and Linear `viewer.id`; immediately before writes it
checks again. Wrong accounts, expired grants, wrong team/issue/repository and PRs masquerading as
issues are rejected. Use an actual account token (OAuth/API key as configured); GitHub installation
tokens without a `/user` identity need a separate reviewed actor-resolution implementation.

Only status is written. Task pair declarations require `audienceApproved: true`; this is a record of
operator review, not a detector for private text. No issue descriptions/comments, mailbox contents,
credential values or raw error bodies enter receipts. Store receipts outside shared `workspace/`.

## Commands

```sh
node scripts/task-tracking.mjs inspect --config /private/path/tracking.json --task example-task
node scripts/task-tracking.mjs set --config /private/path/tracking.json --task example-task --status in_progress --source linear --operation task-start-1 --apply
node scripts/task-tracking.mjs reconcile --config /private/path/tracking.json --task example-task --operation task-start-1
```

`set` supports `--source github` for unambiguous projections such as closure. To reopen from GitHub, use `--source github --projection open` in place of `--status`. The readback accepts only configured open Linear states and records the exact state reached. To choose a specific detailed active state, write from Linear. User edits in GitHub continue to
use official sync's own mapping; `inspect` shows the actual resulting Linear state.

`synchronized` is emitted only after observed values match the requested projection. Exit code 2
means drift, pending, conflict or unavailable/uncertain outcome; code 1 means invalid input or failed
preconditions. `inspect` is current state; a terminal receipt is historical evidence of that operation.
Call inspect for a fresh check after other users may have changed the task.

The private receipt stores immutable operation intent, account/pair binding, original snapshots and
latest observation. Repeating `set` with the same operation ID only reconciles. A new conflicting
operation cannot overtake pending work. `reconcile` never mutates either remote service. To explicitly
retry a source mutation use `retry --config ... --task ... --operation ... --apply`; it rereads both
sides and only writes when the original source snapshot is unchanged and the peer is unchanged or
already at the desired state. Already observed source success is not replayed. Conflicts require
review and a new intended operation; never blindly repair the peer while native sync is running.

## Concurrent edits and missing evidence

Status operations require GitHub GraphQL issue timeline access and Linear issue history access.
Before writing, the tracker records a fingerprint of the latest event on each side or an explicitly
empty history. Every subsequent sample checks the same issue pair and walks back to those markers.
GitHub closed and reopened events include the closing reason where available. Linear rows carry
the previous and next workflow state IDs. A single second can contain several different events.
For each provider, rows strictly older than that provider's original issue revision cannot
establish a new change or conflict. Equal timestamps remain eligible. The reader still checks
continuity back to the original marker. The private receipt retains workflow changes and event
fingerprints without actor or comment data.

A conflicting transition takes precedence over matching final values. For a changed pair the first
matching sample remains `sync_pending`. A second sample must confirm the same changes. A failed sample clears the first confirmation and preserves the record
of any observed source success. The observer takes one sample per check, so allow another tick. The CLI can use the next poll or a later
`reconcile`. An unreadable baseline blocks a new write. Missing transitions, unknown reasons, lost
markers and incomplete pages prevent success. Check again later with the same operation ID.
Historical operations that lack markers cannot be certified by a fresh snapshot. Repeating an old
snapshot-only success returns `unverified` and leaves the stored receipt intact.

If history remains unavailable, review both provider histories, the original intent and any
outstanding native sync before releasing the task. Only for an `observation_unavailable` receipt,
an authorized operator can explicitly end the local wait after that review.

```sh
node scripts/task-tracking.mjs retire --config /private/path/tracking.json --task example-task --operation task-start-1 --apply
```

This checks both identities and the linked pair again, saves current values privately and ends
the operation as `unverified` (exit 2). It makes no remote write. It preserves the old evidence
and allows a separately authorized new intent. Never use retirement to replay an uncertain write.

Native sync may overwrite a competing edit before Nori reads it. The tracker reports evidence
available during its observation window. It cannot prevent overwrites, identify the editor from
status data or rule out events omitted or published after terminal settlement. It never repairs
the peer. A same-state request does not force another native sync. If the peer remains stale,
inspect Linear's sync-error banner. No background process is installed.

The SQLite writer lock rejects overlapping CLI processes and the OS releases it when the holder dies. Each receipt update flushes a new file and its parent directory before returning. During migration, stop the preview CLI. A pre-existing preview `.writer-lock` requires checking the old owner and preserving the receipts before resuming. Do not delete receipts or create a fresh operation ID to evade uncertainty.
Rollback disables the caller/schedule and keeps receipts, tasks, native records and external issues.

## Validation and remaining acceptance

`node --test tests/task-tracking.test.mjs` covers both source directions, state precision, delayed
sync, restart, concurrent writers, write-after-timeout, scope changes, observed conflicts, redacted
errors, actual-account mismatch, team/pair mismatch and GraphQL partial failure. Tests use synthetic
clients/responses; they do not establish actual credentials, Linear automation or production acceptance.

The [task tracking skill](../../../workspace/skills/nori-task-tracking/SKILL.md) connects the CLI to an operator-authorized runtime. [Task links](task-links.md) attach native executions and privately stored acceptance rounds. Existing issue status never initiates a native stop, restart or reviewer decision.

Inspect, history reads, the observer and the last account check before a status write require
exactly one canonical GitHub issue URL on the configured Linear issue. The first 100 attachments
must be the complete list with an explicit false `hasNextPage`. A repeated URL, a second GitHub
issue in any repository or malformed evidence blocks the operation. Reference links, pull requests,
issue lists and new issue forms can coexist during status tracking. Review still rejects
additional paths under `/issues/`. A refusal during readback cannot undo a write already sent. Preserve
the receipt, review the pairing and reconcile before considering a new write. Native sync can
still change the pair between the final check and a provider mutation.

The adapter records the requester, executor, represented principal, both credential accounts, resource owner, cost attribution and output audience for each new write. Unknown cost stays unknown. Use explicit operator facts in the actor configuration. Changing either account, scope or state mapping prevents reusing an earlier write receipt. New operations preserve pre-existing discrepancies. Reconcile and compare both systems before resolving a conflict. The operator can disable the calling skill or schedule and retain all receipts.

Sources: [Linear API](https://linear.app/developers/graphql),
[GitHub issue updates](https://docs.github.com/en/rest/issues/issues#update-an-issue).

## Optional single-pass sync observer

An operator can follow one pending operation from an existing scheduler. The command installs
nothing, invokes no model, sends no notification and has no retry or remote write action.
Use a private output sink with the same audience as the receipt. For example, in Bash:

```bash
observer=(node scripts/task-sync-observer.mjs)
scope=(--config /private/path/tracking.json --task example-task --operation task-start-1)
"${observer[@]}" subscribe "${scope[@]}" --transitions conflict,synchronized,observation_unavailable,sync_pending,unverified --expires-at 2027-01-01T12:00:00-08:00
# Use the subscription ID returned above. Schedule only the check invocation.
scope+=(--subscription "$SUBSCRIPTION_ID")
"${observer[@]}" check "${scope[@]}"
"${observer[@]}" replay "${scope[@]}"
"${observer[@]}" ack "${scope[@]}" --event "$OLDEST_PROCESSED_EVENT_ID"
# To retire the subscription early:
"${observer[@]}" cancel "${scope[@]}"
```

Choose a future ISO timestamp with an explicit zone and a nonempty subset of the five destination
states above. One immutable subscription per operation starts at the current receipt, skipping all
earlier history. Repeating the identical subscription recovers its ID. Changes to the task pair,
accounts, actor, grant, audience or mapping invalidate the binding. A new binding cannot adopt
the subscription. Cancellation is local and permanent. Expiry also ends access to replay and ack.

Each check consumes new receipt history (including manual reconcile) and takes at most one new
paired sample. Only a status transition into a selected state creates an event. Revision changes
alone are silent. Events contain an opaque ID, before/after status, observation time and availability
or per-provider match flags. The writer lock serializes checks. One private receipt replacement
commits the sample, fingerprint, history cursor and events together. A crash before replacement
leaves the prior cursor. After replacement, recover lost stdout with replay. Check returns new events
only. Replay returns all unacknowledged events in order, including after terminal settlement.
An unacknowledged legacy synchronization event without a history baseline replays as
`unverified` with `available: false`, even for an older subscription that selected synchronization.
The stored event, ID, timestamp and queue position are preserved. Deduplicate by ID and
acknowledge the oldest after durable local processing. Repeated ack is safe.
Acknowledge before expiry or cancellation. No acknowledgement implies external delivery.

A check normally uses four requests and at most eight (two identity reads and up to three GraphQL
pages per provider, each with up to 100 entries),
each bounded by timeoutMs. Subscribe, replay and ack use two identity reads each. Cancel and checks
already stopped use none. Stop on conflict, synchronization or unverified retirement, even when
filtered out. Both current match flags may be true for a conflict found in history.
On lock contention skip this tick. For transport errors, HTTP 429 or 5xx, have the scheduler double
the interval from one minute up to one hour with jitter, respecting provider limits and expiry.
Issue read outages yield observation_unavailable. Identity outages fail without advancing. Reset
backoff after a valid sample. Exit 0 returns JSON. On other errors (exit 1), especially changed
authority, wrong account, unverified pair or expired subscription, stop and review before continuing.
To roll back, disable the scheduler invocation and retain private receipts, events and cursors.
