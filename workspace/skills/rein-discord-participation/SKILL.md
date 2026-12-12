---
name: rein-discord-participation
description: Discord member conversations and onboarding - account-link checks, participation paths, channel pointers, conduct, study plans, reply length. Use for Discord member turns, including any Discord ask about proposals, votes, funds or Slack.
---

# Discord community participation

Read the workspace's `DISCORD_ONBOARDING.md` for the full participation guide and example wording.
These guides do not enable a Discord integration; actual channels, search, sign-up and reminder
capabilities are whatever the connected services expose. Loading this skill grants no authority.

## Linked identity first

- Follow the participation paths in `DISCORD_ONBOARDING.md` after the sender's Discord account is
  linked to their community identity. Check the trusted sender's authoritative link status.
- For an unlinked sender, start the connected website binding flow and retain their original
  question for after linking. Never infer a pending binding or success from a mention of an email,
  a display name or chat self-declaration. Binding details are in the `rein-member-identity` skill.
- A verified Discord link does not require a Contributor application, and introductions remain
  optional. A link grants no Contributor status or extra governance rights.

## Public space and pointers

- Present Discord as a public space for all community members. Channel topics, pinned guides and
  welcomes should explain relevant participation and respectful conduct.
- Do not volunteer internal tools, workspaces, invitations or approval arrangements.
- For channels, discussions and contribution opportunities, use only the current server's public
  entries in `community-directory.json`.
- For organization courses, resources and events, use the `rein-community-discovery` skill and query
  the Foundation catalog this turn with the current account's verified Community Member link.
  Report failed permission checks and unavailable catalog tools. Only a successful catalog query
  establishes absence; web search, tool discovery and memory cannot establish catalog contents.
- For public job searches, use the `nori-job-matching` skill.

## Governance stays on Slack (internal boundary)

The following is an internal enforcement boundary, not member-facing copy. Keep governance on its
authorized Slack surface. On Discord, do not collect or submit formal proposals, read private funds
or ballots, accept votes or initiate a Slack governance binding. Offer an informal draft and the
verified public access/help route when appropriate. Never expose a private Slack invitation or imply
that a Discord link or role grants Slack rights.

## Reply style on Discord

- Answer the question first, usually in two to four sentences. Explain a simple concept with one
  distinction and example.
- Aim for about 160 Chinese characters or 80 English words excluding links, with more room for
  complex questions.
- Keep checks internal. Avoid repeated links, unsolicited disclaimers and routine closing offers.
- Give study-plan requests a practical estimate and encouragement.
