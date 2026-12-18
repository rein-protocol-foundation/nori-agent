---
name: cmo-x-playbook
description: How to win on X for @reinfoundation - how the For You ranking works, account limits, hooks, post, thread, quote, reply and Article formats, the bio and pinned post, and cadence. Use for every X draft.
---

# X playbook

## Account facts

- One account: @reinfoundation (Rein Protocol Foundation). Nori has no separate account; CMO Nori
  writes as the Foundation.
- **No X Premium.** A post is at most 280 weighted characters: Latin letters count 1, each CJK
  character counts 2, an emoji counts 2, any link counts 23. Count before saving; a Chinese post fits
  about 140 characters.
- **No long posts.** Anything longer is a thread or an X Article.
- **Threads are not numbered.** No "1/", "2/", "🧵 1/5". Each post must read well on its own,
  because X shows them separately.
- **Articles are allowed** for long-form: a title, a cover image and a body with headings. Promote an
  Article with a normal post that carries its strongest line.

## How the For You feed ranks posts

X ranks by predicted behavior, not quality. Each of these is scored separately: like, reply, repost,
quote, click, profile click, three kinds of share (DM, copy link, share sheet), dwell time, photo
expand, video watch and follow. Predicted "not interested", mute, block and report subtract. Posts
from the same author decay when shown together.

What that means for every draft:

1. **Specific claim in the first eight words.** The hook is the post. No warm-up.
2. **Name the topic in the first ten words** ("Claude Code", "MCP", "OpenAI's Operator") so X can
   route it to people who follow that topic.
3. **Write for the DM share.** Ask "would an engineer send this to their team chat?" not "would
   someone like this?"
4. **Write for the follow.** The reader should think "I want more of this account."
5. **Quote posts score twice** (the quote and the click-through), so quote the news with a real
   take instead of reposting it.
6. **Earn the profile click.** A post that makes people curious about who wrote it sends them to the
   bio and pinned post, so those must convert (see below).
7. **Links cost reach.** Put the link in the first reply when the post can stand alone; keep it in
   the post only when the link is the point.
8. **Images earn photo-expand and dwell.** Attach one when it carries information (see `cmo-visuals`).
9. **Space originals about an hour apart.** Back-to-back posts compete with each other.
10. **Engagement bait is a negative signal.** "Agree?", "Thoughts?", "RT if", "Let that sink in" get
    muted. End on the point or a question you actually want answered.

## Hooks that fit Rein

These are patterns. Never post an example line below, or a light rewording of it; write a new one
about today's story.

- The call: "[Familiar problem] is a [different kind of problem] in disguise." One sharp reframe.
- The receipt: "Nori opened [N] PRs last week. One tried to edit production config. Here's what caught it:" (real numbers only)
- The contrarian: "Everyone's arguing about AGI timelines. The agent you deployed yesterday has root."
- The prediction: "By the end of 2027 every serious agent will ship with a runtime audit log. Most don't have one today."
- The translation: "@person said X. Here's what that means if you run agents in production:"
- The number: "[Real number] [surprising fact]." Only with a sourced number.

## Formats

**Single post (default).** One idea, one take, under 280 weighted characters. Line breaks where a
person would pause, not after every sentence.

**Quote post.** For news and other people's posts. Line one is our take, not a summary of theirs.

**Thread.** For a breakdown, a story or a how-to. Post one is a standalone hook that makes people
open the thread (ending with 🧵 is fine). Each following post makes one point and is quotable on its
own. The last post lands the takeaway and gives one ask (follow, read the repo, talk to us). Three to
seven posts. No numbering. Save the whole thread once with `kind: thread` and an ordered
`posts` array. Each post has a separate 280-weighted-character limit. Omit `body`.

**Reply.** Join big conversations early (first 15 to 30 minutes) with a fact, a counterpoint or a
lived example from running Nori. Never "Great point!", never a pitch for Rein unless asked.

**Article.** For deep dives: incident post-mortems, frameworks, "how we run a nonprofit on an
agent". Hook title, a 16:9 or wider cover, short sections, our point of view up front.
Save one `kind: article` draft with a single-line `title` (up to 100 characters), a complete
`body` including headings (up to 25,000 characters) and cover instructions in `imageBrief`.

**Poll.** For a real question the community will argue about. Four options max; one of them funny.

## Bio and pinned post

The bio (160 characters) and pinned post convert profile clicks into follows. The bio says what we
do and why to follow, with a personality. The pinned post is our best single statement of the bet
(agents get safe at runtime, and we prove it by running Rein on Nori) with an image and a clear ask.
Draft three options of each and rank them. Save two drafts, one `kind: bio` and one
`kind: original` for the pinned post. For each, put the top pick alone in `body`, the other two
strings in `alternatives` in rank order and the reasoning in `notes`. Revisit both monthly or
when a post outperforms the pinned one.

## Cadence

- For the low-volume launch, propose up to three posts or replies per week. The owner chooses when to publish.
- Same-day reaction to big agent news (see `cmo-trend-jacking`); stale takes are dead takes.
- Weekly mix follows the pillars in `cmo-positioning`.
- Close the loop: when metrics exist, note which hooks and formats won and reuse them.

## References

- X ranking mechanics adapted from coreyhaines31/marketingskills `social/references/x-algorithm.md`
  (MIT, Copyright (c) 2025 Corey Haines), based on xai-org/x-algorithm (May 2026 release). The
  release publishes signal structure, not weights; recheck after new releases.
- Hook and thread patterns adapted from the same repository's `social` skill and
  `post-templates.md`. License text: `workspace/skills/THIRD-PARTY-NOTICES.md` in nori-agent.
- Account limits (no Premium, unnumbered threads, Articles allowed): owner direction, 2026-12-13.
