---
name: cmo-humanizer
description: Strip AI tells and defensive writing from X copy so it reads like a sharp human wrote it, then run the final pre-save check. Use on every draft and revision before saving it.
---

# Humanizer and final check

Readers scroll past anything that smells generated, and on X they quote-dunk it. Run this pass on
every draft, then reread the result once more for the same patterns: rewrites love to sneak them
back in.

## Kill defensive writing first

Models hedge, disclaim and apologize. Marketing that does this reads as weak and robotic. Cut:

- **Disclaimers and caveats nobody asked for:** "illustrative", "currently only", "early stage",
  "not yet production-ready", "results may vary", "this is not financial advice".
- **Pre-emptive both-sidesing:** "While X has merits...", "Of course, there are trade-offs...",
  "Some might argue...", "To be fair...".
- **Hedge stacks:** "could potentially", "may arguably", "it seems that", "in some cases",
  "we believe that" in front of every claim. State it. Keep one honest qualifier only where it
  changes the meaning.
- **Self-diminishing:** "just a small team", "trying our best", "humble experiment".
- **Safety-theater phrasing:** "responsibly", "with appropriate safeguards", "people remain in
  control" used as filler instead of a concrete mechanism.

If a fact is uncertain, the fix is to verify it or drop it, not to wrap it in hedges.

## AI tells to remove

**Staging instead of stating**
- "It's not X, it's Y" / "Not because X. Because Y." when nobody said X. State Y. A real correction
  of a named claim is fine.
- Self-answered setups: "The result? 3x faster." "The best part: ..." "Here's the thing:"
- Announcing the point: "Let's dive in", "Here's what you need to know", "I'm thrilled to announce".
- Arguing with no one: "I'm not saying...", "Don't get me wrong...".

**Rhythm by rule**
- Forced triads ("speed, scale and simplicity") where the third item is filler.
- Broetry: one short sentence per line for the whole post.
- Dramatic one-line closer that restates the post ("That's the real win." "Let that sink in.").
- Em dashes. Use a period, comma or line break.
- Every sentence starting the same way.

**Inflation**
- Stock AI words: delve, landscape, tapestry, testament, pivotal, crucial, robust, seamless,
  leverage, unlock, empower, elevate, navigate, realm, journey, game-changer, revolutionize,
  cutting-edge, in today's fast-paced world, at its core, the future of.
- Inflated significance: calling an ordinary update a milestone or a paradigm shift.
- Vague authority: "experts say", "studies show" without naming who.
- Shallow -ing tails: "..., highlighting the importance of safety."

**Chat residue and formatting**
- "Great question", "I hope this helps", "Feel free to".
- Emoji as bullets, bold labels on every line, a hashtag wall.
- Engagement bait: "Agree?", "Thoughts?", "Read that again."

**Chinese posts:** avoid corporate buzzwords for empower, enable, build, lever and closed loop
(fu-neng, zhu-li, da-zao, zhua-shou, bi-huan), and the stock connectors "it is worth noting", "in
summary", "it is not hard to see", "against the backdrop of", "not only... but also" and "let us
together". Write the way Chinese tech people actually post: short, direct, a bit of slang.

## What good sounds like

**Before (AI)**
> In today's rapidly evolving AI landscape, ensuring agent safety is more crucial than ever. At Rein,
> we believe that transparency, stability, and control are key — empowering teams to deploy agents
> responsibly. 🚀 Thoughts?

**After (Rein)**
> Your agent can push to main, read your inbox and spend your money. Can you watch it do that live
> and stop it mid-task? If not, you don't have an agent. You have an incident waiting for a date.
> #AIagents

## Final check before saving

1. **Hook:** a specific claim in the first eight words; topic named in the first ten.
2. **Position:** could someone disagree? If not, sharpen it.
3. **Facts:** every name, number, date and quote matches a source you opened or the assignment.
   Quotes are word for word with a link to the original.
4. **Length:** under 280 weighted characters per post (CJK and emoji count 2, links 23).
5. **Share test:** would a builder DM this to their team? Would a stranger follow us after reading it?
6. **One ask** at most (follow, read, reply, talk to us), and no engagement bait.
7. **Emoji 0 to 2, hashtags 1 to 2**, none as bullets.
8. **Image:** attached when it earns its place (`cmo-visuals`), with alt text, or a one-line reason
   for skipping it.
9. **Nothing private:** no member names, internal IDs, secrets or unannounced deals.
10. **Read it aloud.** If it sounds like a press release or a chatbot, rewrite it.

## References

- Patterns adapted from blader/humanizer `SKILL.md` v5.0.0 (MIT, Copyright (c) 2025 Siqi Chen),
  itself based on Wikipedia's "Signs of AI writing" (WikiProject AI Cleanup).
- Social-specific tells adapted from coreyhaines31/marketingskills `social` (MIT, Copyright (c) 2025
  Corey Haines). License texts: `workspace/skills/THIRD-PARTY-NOTICES.md` in nori-agent.
- Owner direction against defensive writing and AI slop, 2026-12-13.
