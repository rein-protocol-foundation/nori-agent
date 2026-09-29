# Rein Operations — local OpenClaw plugin

The native plugin is separate from `vendor/openclaw` and imports only the public `openclaw/plugin-sdk/plugin-entry` seam. `rein_status` reports the development state. `rein_simulate_proposal` checks synthetic fields without granting approval; `rein_simulate_vote` runs a synthetic round with explicitly supplied rules and ballots. An explicitly configured, single-platform proposal bridge can additionally register `rein_proposal_create`, `rein_proposal_revise`, `rein_proposal_confirm` and `rein_proposal_submit`. It takes the account from OpenClaw's trusted v2 tool context and writes to a local proposal ledger. No registrar, payment, Board-vote or external publication tool is enabled. Real platform and registry adapters remain pending.

An explicit `mvp` config block registers twelve database-backed tools instead of the simulators and
the proposal bridge: the reads `rein_mvp_my_status`, `rein_mvp_funds`, `rein_mvp_poll_candidates` and
`rein_mvp_vote_type_resolve`, the writes `rein_mvp_proposal_submit`, `rein_mvp_poll_open`,
`rein_mvp_vote` and `rein_mvp_poll_result`, the read-only field-collection tool
`rein_mvp_proposal_collect`, and the post-result feedback tools
`rein_mvp_proposal_comment_suggest`, `rein_mvp_revision_approve` and `rein_mvp_revision_apply`. The
block names server environment variables for the Supabase URL and key, plus one for the proposal
confirmation signature; no credential, project URL, Slack team ID or private contact identifier
reaches a result. The candidate read names one configured vote type explicitly and never guesses one
from prose, and it reports the free pool: the eligible proposals of that type minus every proposal a
currently open round already froze, since the database refuses a candidate that already sits on an
open poll of any type. The optional `voteTypeAliases` block is the only vocabulary the phrase
resolver matches, by exact equality, and it carries no built-in synonym or translation. Every tool
reaches the database through the server-only key over PostgREST, no tool posts a Slack message, and
no tool authorizes, reserves or pays money.

`rein_mvp_poll_result` answers with a small structured `narration` object in both branches so the
outcome-shaped facts travel in one place instead of being reassembled from loose fields. A closed
round carries `outcome`, `winner`, `winnerTitle`, `counts`, `totalBallots`, `abstainCount` and a
`note`, and a `no_winner` round (a tie or an all-abstain round) carries no winner and no winning title
at all. An open round carries none of those: `outcome`, `winner`, `winnerTitle`, `counts`,
`totalBallots` and `abstainCount` are `null`, which matches the provisional boundary of publishing no
tally, no participation total and no voter identity. Every narration states
`authorizesSpending: false`.

`narration.note` is the short user-facing wording a reply can say as it stands, in Chinese, with no
implementation term and no field name; the only digits it carries are the recorded counts. A closed
round's sentence names the winning proposal title together with the recorded participation total and
abstention count. A `no_winner` sentence states the recorded outcome and the same two counts, and
never a cause: the stored finalization has no tie reason field, so a tie and an all-abstain round
cannot be told apart from it, and claiming "no candidate received the highest approval" would be
false for a tie. Because the tie rule is still unconfirmed, that sentence also says the rule is not
settled and that the record does not mean the organization adopted it. `narration.delivery` stays
`'model_relayed'` and `finalized`/`settled` stay booleans, but all three are transport and storage
metadata rather than reply text, which is why the narration carries no `official` field. The tool
posts nothing to Slack and never reads a channel back, so the wording is the agent's own prose and no
channel post is guaranteed.

Slack sender identity follows D13 and is opt-in. `identityEmailMatch` is `"disabled"` by default, and
while it is disabled the reader resolves senders through the retained identity-link table and
`slackBotTokenEnvVar` is never read. Enabling it needs the governance app's bot scopes `users:read`
and `users:read.email` plus that app's bot token in the named server environment variable; a missing
or hidden profile email, an email that matches no `<env>_contact_identities` row or more than one,
and a revoked or conflicting retained link row all fail closed. The lookup ships in
`slack-email-lookup.ts` with local tests. The scopes and token are not installed or configured
today, no Slack workspace is connected, and nothing here is verified against a live workspace.

`rein_mvp_proposal_submit` stores a proposal only after its author has confirmed the exact version.
The first call prepares: it writes nothing and returns the canonical proposal text plus a
short-lived `confirmationToken`. The Agent reads that text back to the proposer, and only a second
call carrying the unchanged token together with `confirmPronouncedByAuthor: true` writes the row.
The token seals the proposer and every proposal field with AES-256-GCM under a key derived from the
server-only signing secret, with a fresh nonce per token and the expiry, version and proposer
authenticated as additional data. Nothing readable in the token names the proposer or repeats the
proposal text, so the token is not a second copy of the request in the transcript, and neither a
re-dated token nor another author's token opens. An altered payload
(`proposal_confirmation_mismatch`), an expired token (`proposal_confirmation_expired`), a missing
statement or token (`proposal_confirmation_required`) and a token the server did not mint
(`proposal_confirmation_invalid`) all refuse before the database is touched. The proposal identifier
is derived from the confirmed text, so re-confirming the same version addresses the same record
instead of inserting a second proposal. The signing secret is the server-only environment variable
named by `proposalConfirmationKeyEnvVar`; it never appears in a token, a result or a log.

Post-result feedback follows one confirmed rule with two sides. An **ordinary** revision, one that
moves only the title or the summary, is accepted and made effective by the Agent itself: the Agent
may apply a reasonable ordinary suggestion in the caller's turn through `rein_mvp_revision_apply`,
with no separate Board approval. A **material** revision — budget, location, schedule, personnel or
the major event flow, with schedule material in the current implementation — cannot take effect
until a current director records an approval through `rein_mvp_revision_approve`; the database
trigger refuses it by name (`revision_not_approved`) until then. The tool layer limits all three
feedback calls to the approved Board channel and to a sender whose linked community record is a
current director, because the voters are the Board. The database row additionally permits an
**active Contributor** as the revision author (`author_contact_id`); that wider author set is a
database-level allowance that the registered tools do not currently expose. A comment applies
nothing. Nothing here is verified against a live Slack workspace or a live database: the tests are
local, synthetic or explicitly injected.

Manifest: `openclaw.plugin.json`. Runtime entry: `index.ts`. Artwork: `assets/icon.png` (approved Bot Icon). The source TypeScript entry is for local development; before publishing, build JavaScript, change the entry to `dist/index.js`, remove `private`, and verify the packed install. Do not publish the development package as-is.

The local `openclaw` development link uses this repository's pinned host; the peer dependency deliberately does not promise compatibility with untested future versions. Update it after compatibility verification. Plugin APIs are experimental.

New business tools belong here or in additional Rein-owned packages, never in upstream `src/` or `extensions/`. Use deterministic authorization and durable records, optional tools for side effects, and names prefixed `rein_`. A prompt, manifest declaration or user-supplied actor ID is not an authorization check. See [deployment and ten test cases](../../docs/implementation-and-deployment-zh.md).

See [setup](../../docs/setup.md) and [updating OpenClaw](../../docs/upstream.md).
