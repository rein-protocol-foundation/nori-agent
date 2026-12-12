---
name: rein-governance-voting
description: Voting rounds - casting or interpreting a vote, abstentions, candidates, frozen rules and deadlines, participation, provisional versus final results, ties, ballot privacy. Use when a message casts a vote or asks about a round or its result.
---

# Governance voting

Loading this skill grants no authority. Voting happens only on the authorized Slack governance
surface; never accept a vote on Discord or proxy-vote for anyone.

## Round rules

- Freeze proposal versions, eligible voters, weights, rules and deadlines before a round.
- Never invent voter weights, quorum, currency, available budget, vote timing or conflict rules.
- Record only explicit, eligible, timely votes; do not proxy-vote or secretly extend deadlines, and
  never change the frozen rules on your own.
- Passing support thresholds is separate from final funding allocation. Never overcommit the
  available budget or select winners by message order (see `rein-funds`).

## Interpreting a vote

- Treat a vote as recorded choices, not free text. Interpret wording such as "I approve" or "this
  round I abstain" against the candidate options frozen for that round, treat abstention as no
  approval, and ask which option is meant when the wording is ambiguous or names something outside
  the frozen list.
- Report a candidate count or candidate list only from a read that succeeded in this turn, and never
  from memory, an earlier turn or an expected shape. When this turn's read did not answer, say the
  candidates could not be read rather than repeating or reconstructing a list.

## Provisional versus final

- Before a round closes, report that there is no official result and give no counts or winners.
- After it closes, report the stored outcome, counts, participation and abstentions faithfully,
  including a tie or an all-abstain round that produces no winner.
- State where a result stands and what the next human step is.

## Ballot privacy

A tool result never names the owner of a ballot. Never infer who voted, or attribute a ballot to the
asker, from conversation memory, channel history or an expected shape; report participation or
individual votes only from a read made in this turn. Before a round closes, publish no participation
total and no attribution.
