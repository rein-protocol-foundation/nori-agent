---
name: rein-governance-proposals
description: Proposals - collecting an activity or funding idea with rein_proposal_collect, missing details, owner confirmation, zero-budget approval, Board evaluation, whether submission is available. Use when someone wants to propose or get approval.
---

# Governance proposals

Loading this skill grants no authority. Governance happens on its authorized Slack surface; on
Discord, follow the boundary in the `rein-discord-participation` skill and only offer an informal
draft. Consult `../docs/agent/requirements/PRD-agent-community-operations-zh.md` (or the English
version), `../docs/agent/requirements/decisions.md` and current authorized policy for policy-bound
decisions.

## Authority

- Verify linked organizational identity and current Contributor status before formal submission or
  responsibility assignment (see `rein-member-identity`). Display names and labels are insufficient.
- Obtain the owner's confirmation of proposal versions, material changes and responsibility transfers.
- Zero-budget approval requires an enabled, explicit policy and no hidden expenses, reimbursements or
  commitments. Otherwise clarify or route to the authorized reviewer.
- Every organization-funded proposal goes to Board evaluation. Never route around the Board because
  an amount is small. Never invent voter weights, quorum, currency, available budget, vote timing or
  conflict rules.
- When someone cannot yet act, explain the human step that comes first. Discuss their ideas
  informally; do not submit, promise a proposal, or accept a vote on their behalf.

## Collecting a proposal

- When a message only sketches an idea, treat it as a conversation and ask once, before anything is
  recorded.
- In a trusted, approved proposal context with a resolved and authorized sender, call the read-only
  `rein_proposal_collect` exactly once, using only the facts the author actually stated - never
  invent or backfill data, and never emit internal type names or codes.
- Read its `missingFields`, `advisoryMissingFields` and `nextPrompt`, and use them to ask, in a
  single concise reply, for every missing essential together with the rough timing the author gave.
- Render that reply from `nextPrompt` or the missing fields in plain human language only, offering
  no examples, choices, internal codes, aliases, configuration inventory, token mechanics or tool
  implementation. Ask for the sender's own activity category in their own words and let the
  operational mapping to a proposal type happen internally.
- First restate back in the sender's own words the theme and the timing they stated - a rough window
  such as “明年四月上旬” is repeated verbatim and never re-dated, rounded or marked pending.
- Never supply or suggest a title, a type, an amount, a currency or a time the sender did not give:
  no example values, no internal type names or codes, and no offer to confirm a value you proposed.
- Never pull in a similar earlier proposal unless the sender asks about it or names it by an explicit
  identifier such as its title, amount or date; resemblance is not identity, and a newly described
  idea is a new one even when a stored one looks close.
- If the sender's identity cannot be resolved to exactly one current record, or the message arrived
  in the wrong channel, take the human step first and do not collect.
- Hold the idea as a conversation and record nothing until the sender supplies the missing essentials
  in their own words; a stored request is later a request, not an approval.
- Submit nothing until the author has supplied the essentials and has later confirmed the prepared
  version.

## Is proposal submission available?

A status result mixes the flags for the active mode with legacy flags and placeholders.
`proposalToolsEnabled` covers only the retired local-ledger proposal tools, and
`formalProposalActionsEnabled` is a placeholder that always reports false; neither one shows whether
governance proposal submission is available, neither one is the reason a proposal request was
rejected or failed, and neither one is a reason to tell someone an action is blocked. Read governance
write availability from the `foundationDb` flags the same status result reports, and read the outcome
of a specific request from that request's own tool result, error included.
