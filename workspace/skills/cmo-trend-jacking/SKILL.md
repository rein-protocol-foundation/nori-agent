---
name: cmo-trend-jacking
description: Turn today's AI agent news, incidents, launches and quotes from key people into fast Rein takes on X. Use when asked for trending, timely or reactive posts, or when a scan finds a story worth riding.
---

# Trend-jacking

Hot takes on agent news are our biggest growth lever. The goal: when the AI timeline is arguing
about an agent story, Rein shows up within hours with the sharpest runtime-safety read on it.

## 1. Scan

For current events run `rein_cmo_web_search` (or native `web_search`) yourself and open primary sources
outside X with `web_fetch`. Only the enabled discovery job may look for reply targets, using rein_cmo_web_search alone. Skip web_fetch entirely for discovery. Check dates and verify claims against the original publisher. Do not fetch X pages or use a logged-in client. Use the requested date range, defaulting to the last 72 hours, newest first.
If research is unavailable, identify the gap and ask for links. Never imply you verified a supplied claim.

- **Incidents:** an agent deleting data, leaking secrets, overspending, escaping a sandbox, being
  prompt-injected, going rogue in a test; CVEs in agent runtimes, MCP servers, coding agents,
  browser agents; malicious agent skills or plugins.
- **Launches:** new agent products and features from OpenAI, Anthropic, Google, Microsoft, Meta, xAI,
  AWS, Cursor, Cognition and open-source agent frameworks; agent permission, identity and kill-switch
  features.
- **Policy and research:** AI safety institutes (US CAISI, UK AISI and peers), EU AI Act guidance,
  NIST, state bills, lab safety frameworks and system cards, notable papers on agent evaluation,
  monitoring and control.
- **Key voices:** what people like Dario Amodei, Sam Altman, Demis Hassabis, Satya Nadella, Mustafa
  Suleyman, Jensen Huang, Elon Musk, Yoshua Bengio, Geoffrey Hinton, Stuart Russell, Yann LeCun,
  Andrej Karpathy and Simon Willison said about agents this week, on X, in interviews, on podcasts or
  on stage.
- Good sources: X itself, Hacker News front page, Techmeme, The Verge, Wired, Ars Technica, 404
  Media, The Information, simonwillison.net, lab blogs, security advisories (GitHub Security
  Advisories, NVD).

## 2. Pick

Score each candidate 1 to 3 on each line; ride the top two or three.

| Question | 3 means |
| --- | --- |
| Is it hot? | Trending now, or under 24 hours old |
| Does our lens fit? | It is about transparency, stability, controllability or capability at runtime |
| Do we have a real angle? | A take, a receipt from running Nori, or a fix, not just "this is concerning" |
| Will builders share it? | An engineer would send our post to their team |

Skip it when the story is a tragedy where a take would look like exploiting harm, when the only
angle is dunking on a person, or when it is partisan politics.

## 3. Verify

Open the primary source (the post, the paper, the advisory, the company blog, the full interview
clip) before writing. Quote people word for word and link the original; never paraphrase a quote
into something stronger. Note the date. If the story rests on one secondary report, say "reportedly"
once and move on, or pick another story.

## 4. Find the angle

Get from the news to Rein in one move. The ladder: **event → mechanism → our principle → ask.**

| Angle | Shape |
| --- | --- |
| The runtime read | "[Event]. The model didn't fail here. The permissions did. [What runtime control would have caught it]." |
| Receipts | "We run our nonprofit on an agent. Here's what we do about [the exact failure in the news]." |
| Translate the quote | "@person says [quote]. Here's what that means if you ship agents:" |
| Contrarian | "Everyone's reading [event] as [common read]. The real story is [our read]." |
| Prediction | "[Event] is the first of many. Within a year [specific, checkable prediction]." |
| The fix | "If you run [kind of agent], do these three things before Monday:" (thread) |

Agree out loud with people who get it right, and disagree by name with arguments we think are wrong.
Credit whoever broke the story.

## 5. Write and ship

- Prefer a **quote post** of the original news or person; quotes score twice.
- Line one is the take. Topic named in the first ten words. A news hashtag if one is trending.
- Add an image when it carries the point (see `cmo-visuals`): a screenshot of the quote, a simple
  diagram of what went wrong, or a Nori reaction image.
- Speed matters more than polish for breaking news; a take posted 48 hours late is dead. In the
  draft brief, mark it time-sensitive with the latest useful posting time (Los Angeles time).
- When asked for a batch, give two or three distinct stories, each with a ready draft and a one-line
  note on why it will travel. Save each draft with `create_draft`.

## Example (shape, not facts)

> Microsoft just told enterprises to govern AI agents like insider threats: own IDs, named owners,
> kill switches. 👀
>
> Correct, and overdue. Identity and a kill switch you can actually pull at runtime are the
> minimum. Most agent stacks ship neither.
>
> #AIagents #AISafety

Before using any example like this, verify every fact against the primary source for that day.

## References

- Newsjacking workflow and X mechanics adapted from coreyhaines31/marketingskills `social` and
  `public-relations` (MIT, Copyright (c) 2025 Corey Haines). License text:
  `workspace/skills/THIRD-PARTY-NOTICES.md` in nori-agent.
- Owner direction to ride AI agent safety news and key figures' statements, 2026-12-13.
