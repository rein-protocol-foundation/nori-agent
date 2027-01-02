# Optional Slack participation and policy replay

The optional `rein-slack-participation` policy filters unmentioned traffic before model routing in
explicitly configured Slack channels. Omission or `enabled: false` preserves the native behavior.
Native Slack configuration owns `requireMention`. The plugin scopes each decision to the admitted
account, workspace, channel and agent IDs. Participation creates no organizational role, tool grant,
billing grant or private-memory access.

## Dispatch behavior

The classifier receives the current Slack text, configured duties and the five most recent prior
messages available in the native, access-filtered conversation context, oldest first. Each prior
message contributes up to 600 characters and a per-request speaker label. When fewer are available
it uses that shorter window. The participation plugin never fetches additional history, future
messages, private transcripts or attachments. Direct tasks and plain-text requests to Nori invite
a response. An exchange directed only between other people normally stays silent, even about Nori.
Useful out-of-duty clarification may proceed. Uncertain helpfulness, invalid results, outages, timeouts
and Jev billing opt-out yield normal silent completion before worker dispatch.

Explicit mentions, direct replies to the bot, DMs and native controls retain their native behavior.
The adapter uses OpenClaw’s own control-command and abort detectors as well as native intent facts.
The existing router still checks manual model choice, attachments, current authority, restricted routes
and billing. The Jev participation evaluation is separate from any later model-routing decision.
The participation gate leaves positive decisions to native delivery, including native silence.
With the default group-mention acknowledgement policy, the gate starts the configured Slack
reaction on the admitted source message as soon as Jev chooses participation. It uses the native
account and workspace. Reaction delivery runs independently of the worker. Explicit mentions,
silent decisions, suppressed delivery and rerouted turns receive no additional reaction from the
gate. Custom status-reaction or remove-after-reply lifecycles stay with the Slack adapter.
Actual worker handling of `NO_REPLY` remains an end-to-end acceptance check. A passive attachment without current text skips
classification. An eligible turn carries its thread and attachments to the native dispatch unchanged.

The gate allows up to four pending classifier calls and twelve starts per scoped channel per rolling
minute in a process. A timed-out call retains its slot until the provider settles. The gate reserves a
message ID before awaiting a decision and keeps up to 1,024 recent passive event identities for five
minutes. Native ingress owns restart delivery deduplication.

## Native coverage and activation gate

On pinned OpenClaw, public `reply_dispatch` handles both agent and ACP dispatch. Synthetic tests use
the native registry, context builder and dispatcher to prove silence before worker execution.
`before_agent_run` would instead emit an error for a blocked run. The Slack preparation path furnishes
the account, workspace, channel, agent, bot, mention and sender facts through its public context builder.
The synthetic fixture does not exercise a network Slack event or hosted Jev.

A plugin-owned conversation binding can claim the turn before `reply_dispatch`. The pinned native
fixture reproduces the claim and bypass. Restricted Gateway runtime settings may also suppress takeover
hooks, and heartbeat dispatch skips inbound hooks. The native Slack producer supplies no restricted
Gateway runtime settings. These native paths remain available.

The first production activation uses the existing Nori in **#nori-development**. The pre-binding gap still limits coverage for plugin-owned conversations. The narrow
upstream extension would be a public pre-binding disposition hook at authenticated channel ingress. It
would expose host-owned scope and explicit-intent facts, permit only continuation or silent completion,
recheck the route after awaits, and leave native commands, attachments, memory and binding intact.

For an authorized test on the existing gateway in **#rein-agent-test**, independently verify the account,
workspace, channel and agent tuple, existing native access checks, and absence of a plugin owner claim.
Keep the existing Slack socket consumer. Load the plugin policy with the room’s mention gate still in
place, verify that the plugin registered its hook, then change only the verified test channel’s native
`requireMention` to `false`. Ensure the intended native unmentioned group policy allows replies
(`user_request`); `room_event` may intentionally suppress automatic delivery. Restore the original mention
gate before turning off the participation policy. The test must establish visible behavior, commands,
model selection, actual Slack delivery, and any native reactions or other status indicators.

Participation is its own plugin, `rein-slack-participation` (split from rein-router in #264). Its entry
needs `plugins.entries.rein-slack-participation.hooks.allowConversationAccess: true`, and the policy below
goes in `plugins.entries.rein-slack-participation.config.policy` (`policySource` for the review store).
Load it right after rein-router (`scripts/router-split-config.mjs` does). Jev needs the existing
separately authorized rein-router `decision.allowPaidJev: true` (the router console's dynamic switch, read
through `@rein-protocol/router-config`) and TypeSafe provider setup; the participation entry has no paid
Jev setting of its own. The host owns participation settings. `participation` and
`participationPolicySource` are no longer accepted in the rein-router entry (removed in #354). For
compatibility the state directory, the
`rein_router_participation*` log lines and the decision purpose keep their router names. Example policy
with synthetic channel IDs and activation disabled:

```json
{
  "enabled": false,
  "version": "slack-participation-v1",
  "duties": "Help with organization deployment and operational reliability.",
  "channels": [
    { "accountId": "default", "workspaceId": "TFIXTURE1", "channelId": "CFIXTURE1", "agentId": "main" }
  ],
  "timeoutMs": 3000,
  "minProbability": 0.8,
  "maxMessageChars": 4000,
  "recordEvidence": false
}
```

## Optional spending limits for a private Slack text window

Leave this off until the operator can account for **every** chargeable path. It restricts the existing
agent dispatch and uses the same participation rubric, Slack sender checks, worker and delivery.
It creates no listener, sender grant, provider, alternate reply or permission to spend.

1. Verify a dedicated private room, its audience, default Slack account, workspace, main agent,
   native access and existing membership checks. The exact room must be enabled with an explicit
   `users` list containing just the one to five approved senders. No account overrides, wildcard
   senders or development room. Never narrow a shared room or enable a global setting for a trial.
2. Keep the mention gate on. Preserve other scopes. For a directly configured, enabled participation
   policy with evidence recording, add the approved scope and set
   `rein-slack-participation.config.boundedChannelId` to that channel ID. A review-store release
   cannot supply this guard. Use the existing router entry, with its own conversation access, and
   set `rein-router.config.slackTextWindow` to the following shape (synthetic, expired example).
   Use immutable epoch milliseconds for a fresh window of at most 15 minutes within one usage day
   (the ledger resets at 16:00 PST or 17:00 PDT). Start with one decision and one gateway request.

   ```json
   {
     "workspaceId": "TFIXTURE1", "channelId": "CFIXTURE1", "senderIds": ["UALICE01"],
     "startsAt": 1700000000000, "expiresAt": 1700000300000,
     "maxDecisions": 1, "maxGatewayRequestsPerDay": 1
   }
   ```

3. Verify registration of both plugins, the priority 201 offer, priority 200 participation gate and
   priority 199 fallback. No matching live offer means no passive classification in the marked channel.
   The router reserves a slot in the private SQLite usage ledger only when the classifier is ready.
   Slack source timestamps must be inside the window and at most two minutes old. The ledger stores
   hashed source and window keys plus reservation time. Unknown results still consume a slot.
   Never reset the ledger, move the start or increase limits to retry. Up to 12 slots per window.
4. The existing decision authorization must already permit paid Jev. Require an independently
   verified hosted TypeSafe transport and a fixed decision model. By default the main decision model
   must be `typesafe/jev-1.13.0` or `typesafe/jev-1.16.0`, if supported by the installed provider.
   For a floating main model, set both `reviewAgentId: "nori-participation-review"` and
   `model: "typesafe/jev-1.13.0"` in the same `slackTextWindow`. Use an existing explicit agent
   roster (`agents.ownership: "explicit"`). Check that Slack and ambient services already have
   explicit owners. Adding a second agent can invalidate implicit single-agent selection.
   Add just `{"decisionModel":"typesafe/jev-1.13.0","skills":[],"tools":{"deny":["*"]}}`
   under that new ID in `agents.entries`. Keep it unbound and free of schedules and other work.
   Only the passive decision receives this owner. The Slack source, worker and evidence keep
   the original main identity. Missing or changed authority stops classification without fallback.
   Keep the assignment window off. After settlement restore both guards before removing the role.
   The grant allows up to 32 `assertCurrent` callbacks per evaluation, including SDK preparation
   and completion. Revocation, drift or expiry fails the next check. The HTTP client can resend
   between callbacks. Rejecting a late result cannot recall a request already sent.
5. The existing general default must be a verified medium/high subscription route with a distinct
   managed key restricted to that single upstream model, no router or native fallbacks and no
   competing main scoped policy. Independently confirm the subscription covers this use with
   no overage or provider-side paid fallback. A billing label and a singleton model listing alone
   cannot establish that. Bound user turns skip automatic model selection, limit output to 2,048
   tokens and use one concurrent lease, a 60-second request timeout and at most 32 gateway
   reservations per day. The router strips tool definitions and blocks tool execution for identified
   runs. Locked model choices, queued turns, and streams with a known guarded session retain checks.
   A gateway reservation counts a router invocation, not internal provider retries.
6. Only after separate authorization, enforcement of the remaining boundaries below and advance
   budget reservation, follow the native activation sequence above. Compare a fresh source with
   its registered policy, classifier count, actual worker route and independently read Slack outcome.
   Distinguish a refused reservation (zero classifier calls), classified silence and silence after
   worker admission. Restore the original mention gate first, wait for settlement, then restore both
   entries and verify the original scopes and health. Expiry denies new guarded work, leaves the
   configuration in place and cannot refund in-flight requests. Never replay a source.

**Jev spending remains unbounded by these checks.** In a [loopback assignment test](../verification/acceptance-evidence.md#assignment-decision-deadlines)
on OpenClaw 2026.11.13, the shared decision transport sent two POSTs in total. It resent the
first POST after HTTP 421 without another callback. Neither the slot count nor the callback count
establishes a billable request limit. Keep this window off until an independent spending cap covers
all retries or the transport enforces a verified limit before every send, including resends.
In the latter case, also verify the
[context limits](https://docs.typesafe.ai/models) and [tariff](https://help.typesafe.ai/articles/5187202169-how-much-does-jev-cost)
for the entire window. The assignment deadline does not apply to passive classification.

**Uncovered paths.** Slack audio/media preprocessing and plugin-owned claims can precede
`reply_dispatch`. Missing bindings or handlers may fall through to native dispatch. No zero-call
guarantee applies to any of those paths (#197). Native commands and explicit mentions bypass passive
classification. No source proof follows an untagged simple completion, independent ACP execution,
another session's background work or a plugin's own network calls. Require host enforcement before
preprocessing and binding, and propagation of the original budget to every provider, tool and
background dispatch, or independently exclude these paths. This tool-free worker cannot perform
assignment or email preparation. The [fixed draft command](partnership-workflow.md#optional-fixed-draft-in-a-test-thread)
has independent authorization and bypasses passive classification. It cannot verify ordinary
Slack participation. A passing synthetic test is insufficient for live acceptance.

## Private evidence and operator-reviewed replay

With `recordEvidence: true`, the runtime writes typed decision facts to
`<openclaw-state-dir>/rein-router-participation/evidence.sqlite` under the gateway’s OS account.
The directory is mode `0700` and the database is `0600`. Reports and reviews belong in private
runtime storage. The database binds each decision to its policy fingerprint, scope, Slack source
message and authenticated author. It records the rubric version, passive trigger, duty and helpfulness,
numeric scores, classifier attempts, elapsed time, decision failure, and gate outcome. It keeps the
first observation for a scope, policy and message combination across restarts. At 10,000 decisions it
stops recording new entries and emits a warning. Preserve existing evidence when rotating the ledger.

When the host supplies a dispatch run ID, inspection can show the models observed on individual worker attempts by
`llm_output` and the distinct Slack message IDs acknowledged by `message_sent`. Both joins
require the same run and session. The observer checks the worker agent and account or the
delivery account and destination. A worker's literal `NO_REPLY` is recorded separately from
delivery. Without a send or dispatcher receipt, delivery stays `unobserved`. A failed or superseded attempt can emit the same model hook. For a live final payload,
`reply_payload_sending` can supply the authenticated source message ID, run ID and winning
model from `usageState.resolvedRef`, even if ingress had no run ID. The observer checks the
original sender, destination, configured scope and session before recording `workerAgentId`, `workerRunId` and `actualModel`.
This identifies the worker on the source dispatcher. A steered message can share that run,
and preparing the payload does not establish delivery. Pre-worker suppression is
`gate-silence`. The ledger retains identifiers, a session digest and typed facts only.

**Source dispatcher receipts (#199).** On OpenClaw `4325eea797`, ordinary Slack ingress
and `message_sent` still lack a shared run ID. For a new, locally deliverable decision the
observer keeps a weak reference to that inbound dispatcher, keyed by policy, scope and
source message (up to 1,024 entries). Once the final payload identifies the worker, it reads
the public `waitForIdle()` receipt asynchronously. Waiting inside the hook would block delivery.
One visible final with no pending delivery, cancelled, failed or invisible finals sets
`finalDelivery: "slack-visible"`. This also sets `delivery` unless an exact `slack-sent`
receipt supplied Slack message IDs. A visible tool or block alone is insufficient.
The dispatcher attests visibility, without identifying the platform timestamp. A restart,
eviction, lost dispatcher or ambiguous receipt can leave evidence incomplete. Inspection
does not start work, send messages, or infer a match from time, text or session.

A worker that stays silent may never emit a final payload. The public hooks cannot prove
terminal worker silence from a literal `NO_REPLY`, an idle dispatcher or an empty thread.
Only `gate-silence` confirms that participation stopped the turn before worker execution.

The proposed upstream extension is a passive settled-turn hook with the authenticated source
(account, workspace, channel, message), session, actual worker run ID(s), and settled worker model and delivery
receipts or an explicit deliberate-silence outcome. Preserve the original source on queued or
adopted messages and mark indeterminate outcomes explicitly. Existing `llm_output` supplies
attempt-level model observations. Exercise two simultaneous messages in one thread, a deferred run, a partial delivery,
and a silent run with no visible delivery before accepting native support. Until then, retain the
private manual readback procedure for ordinary Slack turns.

Run the review script as the OS owner of the private runtime files. Use owner-only JSON files for
the active **participation policy alone**, scope and review. The inspect output supplies the scoped
decision IDs and exact policy fingerprint.

```sh
node scripts/slack-participation-review.mjs inspect --state-dir /private/runtime/openclaw --policy-file /private/runtime/policy.json --scope-file /private/runtime/scope.json --output /private/runtime/inspection.json
node scripts/slack-participation-review.mjs compare --state-dir /private/runtime/openclaw --policy-file /private/runtime/policy.json --review-file /private/runtime/review.json --output /private/runtime/comparison.json
node scripts/slack-participation-review.mjs stage --state-dir /private/runtime/openclaw --policy-file /private/runtime/policy.json --review-file /private/runtime/review.json --output /private/runtime/staging.json
```

The `inspect-thread` command takes the decision ID and queries the scoped Slack Web API
for the source and later replies through a fixed cutoff. New decisions retain the native
thread timestamp when available, so a nested source can use the same check. It uses the same private
reader configuration and token as `ingest`. The private report joins the decision and available
worker facts with timestamps returned by Slack for the configured bot, plus a count of other
thread messages. A successful empty read means no bot reply was visible through that cutoff.
A failed, incomplete or wrong-scope read produces no report. Only `verifiedReplyIds`
intersects run-bound receipts with the configured bot's observed timestamps. Other
`botReplyIds` describe the thread and can belong to sibling turns.

```sh
node scripts/slack-participation-review.mjs inspect-thread --state-dir /private/runtime/openclaw --policy-file /private/runtime/policy.json --feedback-config /private/runtime/slack-reader.json --decision-id <decision-id> --output /private/runtime/thread-observation.json
```

The scope file holds one configured scope object. The review file includes `schemaVersion: 1`,
`scope`, the inspection’s `policyDigest`, a fresh `candidateVersion` and a `reviews` array.
Each item contains `decisionId`, `messageId`, `actorId`, `signal`, `sourceMessageId` and `split`.
The operator attests from native Slack records that the feedback source belongs to the same audience
and the original message author, and that its actor still has access. The CLI compares the author and
source decision to the private ledger. `sourceMessageId` points to the reviewed Slack feedback note.
Signals are `false-wake`, `missed-wake`, `wrong-answer`, `correct-wake` and `correct-silence`.
A `wrong-answer` item requires a `reply` object with the independently verified `messageId` and
fully qualified `actualModel`. Answer correctness remains a different observation from wake accuracy.

The script tunes a threshold on items marked `calibration`, then compares the candidate against
fixed synthetic cases and independent items marked `holdout`. A candidate must reduce a calibration
error without increasing either error count, and any newly wrong holdout case blocks staging. It
reports projected worker admissions, observed wrong answers and actual recorded classifier attempts.
Replay calls no providers. Candidate answer quality and billed cost require independent evaluation.

The manual `stage` command preserves a comparison and rollback proposal. Use the verified Slack
workflow below to stage a candidate for the isolated policy store.

## Verified Slack feedback ingestion

The `ingest` command reads one explicit feedback message in the original Slack thread. Use the
configured account and Agent tuple from the decision inspection. Give the process an approved Slack
reader credential only for this invocation through `REIN_PARTICIPATION_FEEDBACK_SLACK_TOKEN`. For
public and private channel threads, use an authorized user token whose scopes can read channel info,
membership, thread replies, and the actor’s Slack identity. Slack may restrict thread reads for bot
tokens. The command uses the fixed Slack Web API origin and the read-only methods `auth.test`,
`conversations.info`, `conversations.replies`, `users.info`, and `conversations.members`.

Create an owner-only config file with the independently verified reader and Nori bot IDs and one
explicitly opted-in tuple. Example with synthetic IDs:

```json
{
  "schemaVersion": 1,
  "enabled": true,
  "scope": { "accountId": "default", "workspaceId": "TFIXTURE1", "channelId": "CFIXTURE1", "agentId": "main" },
  "readerUserId": "UREADER1",
  "noriBotUserId": "UNORIBOT",
  "noriBotId": "BNORIBOT"
}
```

The original author posts one plain-text reply in the thread using
`nori-feedback <label> <source-message-ts>`. Supported labels are `false-wake`, `missed-wake`,
`wrong-answer`, `correct-wake`, and `correct-silence`. For `wrong-answer`, append the exact Nori
reply timestamp after the source timestamp. That label requires a reply to the source thread root,
authored by the configured Nori bot. Slack verifies the reply reference; actual worker model and
candidate answer quality remain unobserved through this path.

Create a separate owner-only request with `schemaVersion: 1`, the inspection’s `decisionId`,
`threadId` (root Slack timestamp), `feedbackMessageId` (feedback reply timestamp), and `split`
(`calibration` or `holdout`). Choose the split before evaluating a candidate.

```sh
node scripts/slack-participation-review.mjs ingest --state-dir /private/runtime/openclaw --policy-file /private/runtime/policy.json --feedback-config /private/runtime/slack-reader.json --feedback-request /private/runtime/feedback-request.json --output /private/runtime/feedback-receipt.json
```

The importer matches the workspace and reader identity, channel ID, source and feedback message
timestamps, thread and original author. It verifies an active human Slack user, plus current
membership for the author, reader, and Nori bot. It declines edited or app-attributed feedback,
external shared channels, ambiguous or incomplete API reads, and mismatched labels. A repeated
verified receipt is idempotent. Conflicting labels or split changes for an existing decision require
operator review. The owner-only `rein-router-participation/review.sqlite` records typed facts and
references. It stores no text, tokens, actor profiles, or raw API responses.

## Compare, apply and roll back in the isolated policy store

Initialize the store from the configured policy for the selected tuple, with `enabled: true`,
`recordEvidence: true`, and one Slack account, workspace, channel and agent tuple. The private
companion SQLite file holds its active policy and transition journal. Use separate runtime state
directories for distinct policy scopes. By default the gateway reads `plugins.entries.rein-slack-participation.config.policy`.
### Keeping other channels on their configured policy

For one tuple, keep the existing workflow with `policy.json` as the full policy. For multiple
tuples, keep **all** channels in the gateway policy and in the private `policy.json` file.
Set `config.reviewScope` alongside `config.policySource: "review-store"` in the participation
entry. Copy one complete test tuple from `policy.channels` into both `reviewScope` and the
private `scope.json` file. A channel ID alone is insufficient. Never select the development room.
Generate the store baseline without editing the host configuration.

```sh
node scripts/slack-participation-review.mjs project-policy --policy-file /private/runtime/policy.json \
  --scope-file /private/runtime/scope.json --output /private/runtime/test-policy.json
```

Use `test-policy.json` for initialization and baseline feedback. Use the current one-tuple
policy for subsequent feedback and inspection of the target. Use the **full** `policy.json`
for `verify-policy` and for inspection of every other tuple. Only the target receives the
release version, threshold, generation, registration ID and full `configuredDigest`.
Other tuples retain the original fingerprint and routing. A store for another tuple, a
mismatched baseline or a multi-scope selection of an active development room falls back to
the full configuration. Restore the previous stage and verify its behavior before removing
`reviewScope` and `policySource` together. Leave other channels intact.

The bounded Slack text window requires direct policy configuration. `boundedChannelId`
and `policySource` are mutually exclusive, even if they name different rooms. A store
release supplies no cost limit or decision reservation. Keep the mention gate in place
and defer live probes when that window is the only approved cost protection.

### Store commands

The commands below show the single-tuple case. Pause for verification between transitions.

```sh
node scripts/slack-participation-review.mjs init-policy --state-dir /private/runtime/openclaw --policy-file /private/runtime/policy.json --output /private/runtime/policy-init.json
node scripts/slack-participation-review.mjs compare-captured --state-dir /private/runtime/openclaw --policy-file /private/runtime/policy.json --candidate-version review-2026-11-19 --output /private/runtime/comparison.json
node scripts/slack-participation-review.mjs stage-policy --state-dir /private/runtime/openclaw --candidate-version review-2026-11-19 --output /private/runtime/staged.json
node scripts/slack-participation-review.mjs apply-policy --state-dir /private/runtime/openclaw --stage-id <stage-id> --output /private/runtime/applied.json
node scripts/slack-participation-review.mjs rollback-policy --state-dir /private/runtime/openclaw --stage-id <stage-id> --output /private/runtime/rolled-back.json
node scripts/slack-participation-review.mjs status-policy --state-dir /private/runtime/openclaw --output /private/runtime/policy-status.json
```

`compare-captured` reads trusted receipts and generates a candidate and held-out comparison without
network or model calls. An authorized scheduler can run this command with a fresh candidate version
and private output path for each run. `stage-policy` persists eligible output with a stage ID,
baseline generation, exact feedback digest, candidate, and rollback policy. `apply-policy` atomically
checks the staged generation, policy fingerprint, and evidence snapshot. A competing apply or new
feedback makes a previous stage stale. `rollback-policy` checks that the selected stage is still
active and atomically restores its earlier policy. Use `status-policy` to recover the authoritative
policy and transition history after an interrupted command or output failure.

For an authorized controlled rollout, set `policySource: "review-store"` alongside `policy` in
`plugins.entries.rein-slack-participation.config`. Keep the original full policy in `policy`. It anchors the store to the configured baseline and is used if the private store
is unavailable or fails its baseline, journal or policy checks. The rollout can change the policy
version and probability threshold for that exact tuple. The source setting is inert when
participation is disabled or omitted.

1. Initialize the store as the gateway's OS owner, using the gateway's existing state directory.
   After enabling the source, restart the gateway and check that its `rein_router_participation_policy`
   log reports `source: "review-store"`, generation `0` and the baseline digest from `status-policy`.
2. Review the comparison, apply the selected stage, then restart the gateway. Check the running
   gateway's policy log for the candidate version, generation and digest from `status-policy`.
   Check that the expected decision behavior changes in the intended tuple. An apply changes the
   store immediately and takes effect when the participation plugin registers again.
3. Roll back the same stage and restart the gateway. Compare the new generation and restored
   version and digest in the running gateway's log with `status-policy`. Check the baseline decision
   behavior again. To return policy ownership to the gateway config, remove the source and any scope selector together and
   restart the gateway. The companion store and decision history remain available.

If registration logs `rein_router_participation_review_store_unavailable`, it uses the configured
policy and reports `source: "config"`. Compare its digest with the intended baseline and check
`status-policy` and the state directory's ownership and permissions before retrying. Keep the original
configured baseline when reviewing later candidates. For `compare-captured`, supply the currently
effective policy from `status-policy` after confirming it matches the running gateway.

### Verify each rollout phase

For a controlled test, stage the candidate first. Keep the initial policy file unchanged.
Use the same stage ID for all three checks. Capture **only** the JSON after
`rein_router_participation_policy` from the intended gateway's latest startup in a private
file (mode 0600). Confirm the process and state directory independently. Each successful
review-store registration has a new `registrationId`. An old log and its matching decision
cannot establish which process is running now.

| Phase | When to verify | Expected policy |
| --- | --- | --- |
| `before` | After staging, before applying | Previous digest at the stage's base generation |
| `candidate` | After applying this stage and restarting | Candidate digest at base + 1 |
| `restored` | After rolling back this stage and restarting | Previous digest at base + 2 |

At each phase use a fresh authorized passive request in the exact tuple. Never replay a
previous message. Use `inspect` with the effective policy (`status-policy` → `active.policy`)
and match the source message to its decision ID. Run the check before the next transition,
using a new output path. The example assumes the operator has set the shell variables
for that phase.

```sh
node scripts/slack-participation-review.mjs verify-policy --state-dir /private/runtime/openclaw \
  --policy-file /private/runtime/policy.json --registration-file "$REGISTRATION_FILE" \
  --stage-id "$STAGE_ID" --phase "$PHASE" --decision-id "$DECISION_ID" --output "$RECEIPT_FILE"
```

The check reads both stores without writing to them. It matches the stage journal, configured
baseline, current release, startup log and decision. The score must give different outcomes
under the two thresholds. For example, 0.76 is silent at 0.80 and admitted at 0.76.
An outage, fallback, unrelated score, old evidence or a missing registration cannot qualify.
If a candidate check fails, stop the rollout, inspect `status-policy` and restore the same
stage if still active. Never undo a competing change. Keep all three receipts private.
They establish gate behavior only. Verify actual Slack outcomes separately.

Slack author verification establishes the source and scope of a feedback label. Candidate answer
quality and manually attributed worker models are independent review items. The release owner carried
the November 19 independent human review waiver forward for this rollout’s acceptance. Record those
review items as waived and verify Slack identity and gateway behavior through their own evidence.
The local rollout and rollback fixture uses synthetic feedback and a stubbed decision API. It
registers the real participation plugin and checks the reply-dispatch hook outcome against native-built inbound
contexts. A separate fixture exercises the native dispatcher. Live Slack feedback capture,
scheduled operation, and promotion to a live gateway require their own evidence and existing
operator authorization.

## Silence after worker admission

The native group silent-reply default can require a visible answer. A live Slack test admitted the request and then produced an empty-response error when the worker tried to stay silent. On the dedicated test gateway, setting `surfaces.slack.silentReply.group` to `allow` permitted a real worker to finish with `NO_REPLY` and no visible Slack message. This setting covers Slack groups on that gateway. Check its scope before enabling it on a shared gateway. Pre-worker participation silence uses the dispatch hook independently.

## Shadow evaluation of a verified test message

An authorized operator can assemble a private, owner-only input JSON from the Slack Web API with the
existing Nori Slack account. Put the official `auth.test` response in `authTest`, the official
`conversations.info` response in `conversationInfo`, and the exact test message readback from
`conversations.history` or `conversations.replies` in `messageRead` (up to 16 messages). Include
`schemaVersion: 1`, `expectedSenderId`, `expectedMessageId`, the enabled one-scope `policy`, and
`decisionModel` such as `"typesafe/jev-latest"`. Set `scopeReviewed: true` after verifying the actual
gateway account and Agent binding. The driver matches the workspace, conversation, sender and exact
message ID, and accepts only the configured #rein-agent-test scope.

```sh
cd vendor/openclaw
../../.toolchain/node_modules/node/bin/node --import ./scripts/tsx.mjs ../../scripts/slack-participation-shadow.ts --input /private/runtime/slack-readback.json --output /private/runtime/shadow.json
```

To permit one hosted Jev evaluation, pass `--allow-paid-jev` with the separately authorized API
key in `REIN_PARTICIPATION_TEST_JEV_KEY`. The driver uses the pinned Slack text projection, native
context builder, participation implementation and TypeSafe provider transport. It saves typed gate
outcome, provider evaluation count, classifier model and usage when observed, and latency.
`hostedCalls` does not count HTTP resends. The driver opens no Slack
connection and performs no model-worker or Slack delivery operation. Context fields derived from
binding state, native live ingress, commands and visible Slack outcomes require separate gateway
verification. A no-credential run yields no hosted classification.

## Local verification

```sh
.toolchain/node_modules/node/bin/node --test tests/slack-participation*.test.mjs tests/router-console.test.mjs tests/subscription-router.test.mjs
.toolchain/node_modules/node/bin/node scripts/check.mjs
git diff --check
```
