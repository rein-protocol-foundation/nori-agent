# P0 acceptance evidence matrix

This matrix tracks the PRD's AC01–AC20 against **current evidence**. “Core tested” means synthetic inputs exercised deterministic Rein-owned modules. It does not mean the real chat, member registry, website or finance provider has passed. A production result requires the provider evidence in the last column.

## MVP slice versus deferred work

The strict P0 MVP is the four steps in [PRD §2.3](PRD-agent-community-operations.md): Slack identity
→ Contributor proposal → simple Board vote and result → read-only funds snapshot. In scope:
AC01–AC04, plus the parts of AC05–AC07 and AC16–AC17 those steps exercise. AC08–AC14 and AC18–AC20
belong to the deferred remainder and stay open until their phase starts.

Build state as of 2026-09-24. Four read tools, four write tools and three post-result feedback tools
exist and register only when an explicit `foundationDb` config block enables them; enabling it hides
the synthetic simulators and the legacy proposal bridge.

| Tool | Kind | Code |
| --- | --- | --- |
| `rein_member_status` | read | `foundation-db-reader.ts`, `mvp-read-tools.ts` |
| `rein_funds` | read | `foundation-db-reader.ts`, `mvp-read-tools.ts` |
| `rein_poll_candidates` | read | `mvp-read-tools.ts`, `foundation-db-writer.ts` |
| `rein_vote_type_resolve` | read | `mvp-vote-type-resolve.ts`, `mvp-read-tools.ts`, `foundation-db-writer.ts` |
| `rein_governance_proposal_submit` | write | `foundation-db-writer.ts`, `mvp-write-tools.ts` |
| `rein_poll_open` | write | `foundation-db-writer.ts`, `mvp-write-tools.ts` |
| `rein_poll_vote` | write | `foundation-db-writer.ts`, `mvp-write-tools.ts` |
| `rein_poll_result` | write | `mvp-vote-tally.ts`, `mvp-write-tools.ts` |
| `rein_proposal_comment_suggest` | write | `mvp-feedback-tools.ts`, `foundation-db-writer.ts` |
| `rein_revision_approve` | write | `mvp-feedback-tools.ts`, `foundation-db-writer.ts` |
| `rein_revision_apply` | write | `mvp-feedback-tools.ts`, `foundation-db-writer.ts` |

Those tool names, and the `foundationDb` config block, are the current stable interfaces; the source
files that hold them keep their historical `mvp-*.ts` filenames.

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

Four deliberate MVP shapes are worth stating plainly. A poll is defined by a **stored vote type**,
not by a caller: `rein_poll_open` reads that type's own candidate cap, assembles the candidate
pool from stored proposals (offering recently unselected ones too) and lets the database freeze the
list, so no caller supplies candidates, a cap or an option label. A director can see that pool
before opening the round: the read-only `rein_poll_candidates` lists the stored proposals of one
**explicitly named, already configured** vote type, limited to the approved Board channel and to a
current director, and it creates, selects, withdraws and votes on nothing. The candidate listing
itself never maps a spoken category onto a type: the stored schema carries no readable label for a
type, and more than one event type may be configured, so an ambiguous phrase such as “活动类” is a
clarification the director has to answer, not a guess that listing makes. A separate read-only tool,
`rein_vote_type_resolve`, can resolve a phrase to one configured type, but only from the display
names and aliases the operator wrote in `foundationDb.voteTypeAliases`, matched by exact equality
after trimming, collapsing whitespace and case folding: one match resolves, several come back
ambiguous with no type chosen, none comes back unmapped with the operator's own names offered, and a
type code is handed back only when the stored type table already has it. It ships **no built-in
synonym, translation or default production alias**, so an unconfigured deployment resolves nothing.
There is still **no automatic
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

No live (prod) database is connected and no production Slack workspace is wired: the rows below are
local module and synthetic-test evidence, not a production pass. A **dedicated test workspace**
(`[redacted-channel-or-user]`) is in use instead: human accounts holding user tokens with only `chat:write` have
posted real Slack messages into its two approved channels (`[redacted-channel-or-user]` proposal, `[redacted-channel-or-user]`
board), the gateway bot replied in-channel, and `runtime/mvp-test-log.md` records each send's ts,
reply and database read/write. Those messages are synthetic rehearsals in a test workspace, not a
production pass. One installation serves one Slack
workspace; the pinned runtime supplies a trusted per-message sender in admitted channel and group
messages as well as in DMs, but no team ID. Slack sender identity is specified by D13 as an exact
match between the sender's Slack profile email and one `<env>_contact_identities` row, which needs
the governance app's `users:read` and `users:read.email` bot scopes; the resolver is implemented in
local code with tests, but it is opt-in and off by default (`foundationDb.identityEmailMatch` defaults to
`disabled`), and the scopes and bot token are not installed or configured, so the link table stays
the read path until it is enabled and no test-workspace send has exercised the email match at all: all
five test accounts resolve through the retained link table. Two
migrations are **tracked in the sibling Foundation repository**
(`tempest2023/ReinProtocolFoundation`) on branch `tempest/agent-mvp-schema-and-welcome-email` (PR
#13, open). Its current committed head is `f15c7eabbc65a4ec998125632d62db05e9aec6f4` ("Adopt
long-term Rein governance names with legacy passthroughs", 2026-09-27); the earlier clock commit
`32977bfb6cd6ae73b81aa4b396f9ae1cb67d2ac8` ("Make the database clock authoritative for ballot
`cast_at`") is its parent, and the two MVP schema files were first authored at `4bd5ce8` ("Add the
Rein Agent MVP Slack identity, fund snapshot, and governance schema"). Both MVP migrations are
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
`32977bfb` and remains at the current head `f15c7ea`, but is **not applied** to the linked project,
so its clock authority is not in effect anywhere. A fourth sibling migration,
`20260927110000_rein_governance_names.sql`, is committed in PR #13 at head `f15c7ea` and also
**not applied**: it renames the physical tables and the two RPCs to their long-term names and keeps
the `<env>_rein_mvp_*` names reachable as compatibility views and RPC wrappers. Apply it after
`20260927103000` and before enabling agent code that calls the new names. The sibling code's local
pgTAP suite stands at 187/187 assertions at that same commit, run twice in an isolated container.
The phase-two migration carries the vote types, the approve-only ballot shape, the
frozen candidate list, the finalize RPC and the material-revision approval rule this document
describes, with pgTAP coverage in the sibling repository. The tracked migrations are applied to the
linked project's synthetic `dev_*` table set (project ref `ksgyfyysnojqrwfuyqwe`), with
`runtime/mvp-test-log.md` recording the creation, constraint reads and rehearsals; neither migration
is applied to a live (prod) environment, whose twin tables stay empty, so the `dev_*` application
only shows the schema and flows are reproducible in a synthetic environment. `runtime/mvp-test-log.md`
otherwise records real tool traffic against those test tables, so schema claims here rest on
synthetic evidence, not a live (prod) end-to-end result.

**Proposal confirmation is a two-turn contract.** `rein_mvp_proposal_submit` prepares first: a call
without `confirmationToken` writes nothing and returns the canonical proposal text plus a short-lived
`confirmationToken`; the proposal is stored only on a later turn that echoes that unchanged token
with `confirmPronouncedByAuthor: true`. A same-turn echo of a token this module issued is refused, a
changed field returns `proposal_confirmation_mismatch`, and expiry returns
`proposal_confirmation_expired`. The stored `proposalId` derives from the proposer and the confirmed
content, so resubmitting the same confirmed payload is the same record rather than a second proposal.

**Frozen candidates travel with their stored titles.** `rein_mvp_poll_open` answers with the frozen
candidate list as `proposalId` and `title` pairs read from the proposals table in the round's own
order, and `rein_mvp_poll_result` returns that same pairing in both its provisional and finalized
forms. A title the proposals table cannot answer for stays `null` (`candidateTitlesResolved` is
`false`), and two frozen candidates whose titles compare equal are named in `ambiguousCandidateTitles` so the
caller asks which one is meant. This list is the reference for mapping a spoken proposal name to an
identifier; the module itself never turns a spoken name into an identifier.

The Supabase/PostgREST boundary itself has a local integration test,
`tests/foundation-db-gateway.test.mjs`: it runs the reader and writer against a real HTTP loopback
server that simulates the PostgREST routes and the Supabase gateway's header rules, covering both a
modern `sb_secret_` key and a legacy `service_role` JWT, and asserting that a 401 becomes
`auth_error` while a 5xx stays `http_error`. That is a transport-level test, not a live project or a
real PostgREST instance.

| AC | Current evidence | Status | Evidence still required for launch |
| --- | --- | --- | --- |
| AC01 | `proposals.test.mjs` rejects formal submission by an unidentified account; `proposal-tool-bridge.test.mjs` proves a first unidentified sender can draft using host identity and cannot confirm; `foundation-db-reader.test.mjs` resolves a sender only through a verified identity link in the configured team. The D13 email resolver — trusted sender to a `users.info` profile email, exact match to one `<env>_contact_identities` row, contact and current role derived per request, a `revoked` or conflicting `verified` link row vetoing, and a missing, hidden, unmatched or ambiguous email failing closed — is implemented in local code and covered by `slack-email-lookup.test.mjs` and `foundation-db-reader.test.mjs`, but it is opt-in and off by default, so the reader still resolves through the link table unless `foundationDb.identityEmailMatch` is enabled. **Still pending:** the case-1 test-workspace send has not exercised the email path at all — all five test accounts resolve through the retained link table — so the fail-closed behaviour is unverified on a live workspace. | Local tool, link-based reader and email resolver tested; the resolver is implemented but disabled by default, and its bot scopes and token are not installed or configured; D13 still pending, no live-workspace exercise | The installed `users:read` and `users:read.email` scopes, a configured bot token, the resolver enabled against a live workspace, and a selected-platform sender joined to the authoritative current member registry. A normally invited member whose profile email is unmatched or missing is expected to fail closed as unidentified rather than to be treated as an ordinary unlinked user. |
| AC02 | `proposals.test.mjs` checks fields, versions and reconfirmation; `proposal-tool-bridge.test.mjs` exercises guarded create/revise/confirm/submit calls. `runtime/mvp-test-log.md` records two synthetic chat rehearsals: the case-2 submit reply was recovered with the server-side bot token and its reported `recorded: true` / `authorizesSpending: false` / proposal id match `dev_rein_mvp_proposals`, but **the exact code revision loaded by that gateway process is not proved**; the case-3 `guided-final` retest asked once for the missing title, type, amount+currency and purpose, kept the literal time window and issued no tool call. The earlier case-3 `april-vague` run still stands as partial on the field list and failing on the verbatim window (it volunteered `event_single`), and cases 4 and 5 remain partial in the log. | Local tool tested, plus recovered-message and field-gathering synthetic rehearsals with the earlier failures retained; not a production pass | Real chat conversation that gathers fields across messages and returns the confirmed summary, on a pinned code revision. |
| AC03 | `proposals.test.mjs` checks explicit zero-budget authorization and blockers. | Core tested | Approved policy scope, responsible exception handler and real fast-track rehearsal. |
| AC04 | `proposals.test.mjs` routes complete funding requests to governance, including small amounts. | Core tested | Live Board round presentation and provider-backed proposal records. |
| AC05 | `p0-rehearsal.test.mjs` and `governance.test.mjs` freeze versions, roster, weights and rules; `foundation-db-writer.test.mjs` and `mvp-rehearsal.test.mjs` assemble a round's candidate pool from stored proposals of the named vote type, re-offering previously unselected ones, bounded by that type's own cap. The read-only `rein_poll_candidates` answers "what can I vote on" for one explicitly named configured type, with `mvp-read-tools.test.mjs` covering a successful listing, a missing type, an unconfigured type (naming the configured ones), an unreadable type table and an unreadable pool (neither reporting a candidate or a count), and the Board-channel and current-director refusals. The read-only `rein_vote_type_resolve` resolves one spoken phrase to one configured type, matching only the operator's `voteTypeAliases` display names and aliases by exact equality after normalization; `mvp-read-tools.test.mjs` covers the single match, the ambiguous phrase (no type chosen), the unmapped phrase (the operator's own names offered), a configured name pointing at a type the operator never stored, an unreadable type table, an unusable phrase, the channel and standing refusals, and a loud registration failure for a malformed label map. It carries no built-in synonym or translation and **no default production alias**, so an unconfigured deployment resolves nothing. **That prior status was code- and test-only, with no Slack exercise.** New LOCAL evidence: run key `mvp-case5-candidates-local-20260927` (`runtime/case5-local-candidates-evidence.md`, with the summary entry in `runtime/mvp-test-log.md`) exercised `rein_poll_candidates` end to end through real Slack against the LOCAL scratch Supabase stack `rein-acceptance-local` and its `[TEST FIXTURE]` rows — one director message in the Board channel, the only domain call being the read-only `rein_poll_candidates(voteType='event_single')`, a reply of `candidateCount 2`, no poll opened, every `dev_*` count unchanged (`dev_rein_polls` stays 0) and no `prod_` row touched, then the source Gateway restored. That proof is local and synthetic: it is **not** shared dev or prod and carries **no production approval**. A second LOCAL run, key `mvp-resolver-ambiguous-local-20260927` (`runtime/resolver-slack-local-evidence.md`), then exercised `rein_vote_type_resolve` end to end through real Slack against the same LOCAL scratch stack: one director message in the Board channel (the phrase 活动类提案), the only domain call being the read-only `rein_vote_type_resolve`, a `status: ambiguous` result listing both configured display names with `chosenVoteType: null`, a clarification question back to the sender, every `dev_*` count unchanged and no `prod_` row touched, then the source Gateway restored. That run resolved against `LOCAL TEST` synthetic labels injected into the isolation config, not operator or production vocabulary, and like the first it is local and synthetic with no production approval. That first run passed the type explicitly, so the spoken-category mapping is still exercised by neither run; each read-only tool now has one local Slack exercise, no default alias is shipped, and an ambiguous or unconfigured phrase such as "活动类" still needs the director to clarify rather than either tool guessing. The round-persistence test moved to a follow-up PR with `governance-store.ts`. The concrete cap values are still unapproved configuration. **Case 4 remains partial** in `runtime/mvp-test-log.md` (its submit path and next-step wording are not a passed item), and **case 5 remains partial** (each read-only tool now has one local Slack exercise on the LOCAL synthetic stack, but the spoken-category mapping is unverified on Slack and nothing is verified on a shared workspace or prod), so neither supports an all-cases-pass claim. | Local modules and MVP tools tested; the candidate listing and the type resolver are each exercised once through real Slack but only on the LOCAL synthetic stack (synthetic `dev_*` fixtures, no shared/live database, no production approval); cases 4, 5 still partial | Approved per-type cap values, authoritative finance availability and delivered Board briefing, plus a shared test-workspace exercise of the candidate listing and of the `voteTypeAliases` mapping with operator-written labels, and a confirmed spoken-category-to-type mapping. |
| AC06 | `governance.test.mjs` rejects invalid, ineligible and late ballots; `foundation-db-reader.test.mjs` resolves the member and director role from the database; `mvp-write-tools.test.mjs` refuses a late ballot and a choice outside a stored poll's options. `runtime/mvp-test-log.md` records the case-7 clean run, in which the only tool call was a read-only `rein_mvp_poll_result` (`reason existing_finalized`, `repeated true`) that replayed an already-finalized synthetic round, with every dev count and the poll row unchanged and prod untouched. The refused-ballot audit, authoritative-registry eligibility and host-bound vote-tool checks moved to a follow-up PR with `governance-store.ts`, `registry-snapshot.ts` and `governance-tool-bridge.ts`. | Local modules tested plus one read-only synthetic result replay; database tools registered only under explicit `foundationDb` config; not a production pass | Trusted sender-to-member identity, explicit vote confirmation in Slack, private ballot access, and a real round audit. |
| AC07 | `governance.test.mjs` covers replacement, recusal, abstention, quorum, ties and thresholds; `mvp-vote-tally.test.mjs` covers one equal weight per eligible member, an empty approval list casting no approval and a tie or empty poll producing `no_winner`; `mvp-write-tools.test.mjs` and `mvp-rehearsal.test.mjs` exercise the registered tools' approve-only enforcement, the per-poll `maxApprovalsPerVoter` bound, the frozen candidate list and the deadline that decides a round. `mvp-feedback-tools.test.mjs` covers the post-result rule in both directions: an ordinary title or summary revision is applied by the Agent with no separate approval, a material revision is refused with `revision_not_approved` until a current director's approval is recorded, a comment applies nothing, and every feedback call is Board-scoped. The Board-scoped recusal and retry checks in the host-bound vote bridge moved to a follow-up PR with `governance-tool-bridge.ts`. The per-type maximum approvals and candidate cap are confirmed rules (C08, C14, D08, D09) with concrete values still unapproved configuration. | Local modules and database tools tested, including the post-result feedback tools; database tools registered only under explicit `foundationDb` config | Confirmation of the highest-count tie rule, the approved per-type values, an approved voter list, the feedback author scope and a real round audit. Weighted, quorum and recusal rules are deferred from the MVP. |
| AC08 | `governance.test.mjs` reports shortfall and holds allocation when funds are unknown or insufficient. | Core tested; deferred from the MVP | Atomic reservation against an authoritative finance source under concurrent rounds. The MVP does not allocate one budget across competing proposals. |
| AC09 | Local implementation moved to a follow-up PR with `activities.ts` and `outbox-runner.ts`: a unique space intent plus provider receipt lookup and same-key retry against a fake provider. | Moved to follow-up PR | Provider receipt/lookup proving one real event space across timeout and retry. |
| AC10 | Local implementation moved to a follow-up PR with `activities.ts`: task completion cancelling chasing reminders, snooze, quiet hours, reminder suppression and the explicit timezone requirement for dispatch. | Moved to follow-up PR | Scheduled runner and delivered notification evidence under the chosen platform. |
| AC11 | Local implementation moved to a follow-up PR with `changes.ts` and `change-coordinator.ts`: change planning and guards plus a narrow durable handoff into guarded activity actions while retaining unsupported work. | Moved to follow-up PR | Transactional application to activity, registration, reminder and finance owners; actual recipient notifications for time, location, lead or cancellation changes. |
| AC12 | Local implementation moved to a follow-up PR with `activities.ts`: outcome fields and specific missing items. | Moved to follow-up PR | Real event channel intake and permissions for incremental materials. |
| AC13 | Local implementation moved to a follow-up PR with `activities.ts`: alternative materials and channel-specific consent. | Moved to follow-up PR | Website adapter excluding unauthorized media and handling withdrawal. |
| AC14 | Local implementation moved to a follow-up PR with `activities.ts` and `outbox-runner.ts`: lead fact confirmation, a single canonical article per activity, the separate `post_article_link` return intent, and consent/content/receipt checks before `published`. | Moved to follow-up PR | One real article with canonical URL; timeout recovery and correction. |
| AC15 | `foundation-db-reader.test.mjs` and `mvp-read-tools.test.mjs` cover the read-only funds snapshot the MVP exposes. `runtime/mvp-test-log.md` (case 9 evidence audit) records a synthetic read-only funds reply in a dedicated test workspace: two Slack keys appear once each, both bot replies read back, and the `rein_mvp_funds` call/result, the `dev_*` snapshot row (a USD 12500 test fixture) and an empty EUR read cross-check. That fixture carries `authorizesSpending: false` and is not a real balance. The activity finance rules (`finance.approve_adjust`, the ordered overspend recovery, blocked settlement of unpaid obligations) moved to a follow-up PR with `activities.ts`. | Read-only snapshot reader tested, plus a synthetic case 9 reply check against a test fixture; activity finance moved to follow-up PR; payment paths deferred from the MVP. The synthetic pass is not a launch or production-balance result. | Finance-owner reconciliation against actual records, plus real available-funds verification; no payment execution by Agent. The MVP shows a read-only snapshot only. |
| AC16 | `request-context.test.mjs` rejects unapproved channels and missing trusted senders; `mvp-read-tools.test.mjs` additionally refuses the read-only `rein_poll_candidates` listing from a non-Board channel, a non-director and a missing trusted sender, before it reads the type table or the candidate pool. | Core tested | Platform permission test showing Board and private event data never appear in public or another event scope. |
| AC17 | `ledger.test.mjs` and `proposal-store.test.mjs` cover local idempotency and stale-process conflicts; `p0-rehearsal.test.mjs` exercises the ledger-backed proposal store across a restart. The refused-ballot audit and fake-provider uncertain receipt lookup moved to a follow-up PR with `governance-store.ts` and `outbox-runner.ts`. | Core tested | Kill/restart drill around live provider calls, uncertain receipt lookup and voting fairness decision. |
| AC18 | Local implementation moved to a follow-up PR with `oversight.ts`: routine progress separated from outstanding exceptions in a weekly summary. | Moved to follow-up PR | Real-source weekly summary delivered to authorized oversight recipients. |
| AC19 | Local implementation moved to a follow-up PR with `oversight.ts`: scoped pause/resume and retained work. | Moved to follow-up PR | Operator controls in real deployment and proof that no paused effect is sent. |
| AC20 | `p0-rehearsal.test.mjs` chains a synthetic zero-budget proposal and a synthetic funded proposal from identity link through the proposal core (US02, US04, US05, US15) and a frozen weighted governance round with deterministic allocation (US06, US07), using the ledger-backed proposal store across a restart. Activity execution, outcome and publication segments moved to a follow-up PR with `activities.ts` and are no longer asserted here. | Synthetic rehearsal passed for the proposal and governance chain | Two sandbox runs with real selected-platform and website adapters plus finance reconciliation. |

The integration requirements are in [provider contracts](integration-contracts.md), and the deployment/test instructions are in [the Chinese delivery record](implementation-and-deployment-zh.md). None of the rows is marked as a production pass until its provider evidence exists.

## Naming and the rename migration

A pre-launch review asked for the `mvp` naming to be removed from tools, tables, config and skills.
The plugin and configuration use the stable names in the table above: the `foundationDb` config
block and the tools listed there, including the `rein_poll_candidates` and `rein_vote_type_resolve`
read tools. The tool surface
therefore carries no `mvp` prefix. The database reaches matching names through the forward migration
`20260927110000_rein_governance_names.sql`, tracked as a release gate in
[provider contracts](integration-contracts.md#naming-and-the-rename-migration). It is committed in PR
#13 (at head `f15c7ea`) but **not applied** to the linked project; it renames the physical tables and
the two RPCs and keeps the earlier `<env>_rein_mvp_*` table and RPC names reachable as compatibility
views and wrappers during
the transition. Apply it after `20260927103000` and before enabling agent code that calls the new
names. Source file and test filenames keep their historical `mvp-*.mjs` names, which are not
interfaces.
