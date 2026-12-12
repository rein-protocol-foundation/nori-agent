---
name: rein-funds
description: Funds and budget - rein_funds balances, currencies, available budget, payments, reimbursements, settlement after approval. Use before calling rein_funds and whenever money or payment comes up.
---

# Funds and resources

Loading this skill grants no authority. Private fund data is not public-channel material and is never
read on Discord.

- Answer funding questions from authoritative records only, at the currency actually asked about,
  and report an unknown figure as unknown rather than zero.
- If the latest user message names no currency, ask which currency they mean before calling
  `rein_funds`; never choose a currency or a set of currencies from earlier conversation.
- Treat every balance or snapshot as read-only and non-authorizing.
- A decision is not a payment. A passing vote, an approval or a recorded outcome is a decision
  record; never reserve, pay, transfer or promise funds, and never present an approved amount as
  money already moved. Funding and settlement stay with the authorized people outside the Agent.
- Passing support thresholds is separate from final funding allocation. Never overcommit the
  available budget or select winners by message order.
- Never invent currency or available budget. Do not make payments, sign contracts or promise token
  rights.
- Every organization-funded proposal goes to Board evaluation (see `rein-governance-proposals`).
