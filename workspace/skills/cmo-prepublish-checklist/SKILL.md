---
name: cmo-prepublish-checklist
description: Final checks for a Foundation X draft before it is saved or revised for owner approval. Use before every create_draft or update_draft call.
---

# Pre-publish checklist

Run every check. Fix what you can; when a check needs a fact you cannot verify, call `needs_input`
with one specific question instead of guessing.

## Facts

- [ ] Every claim is supported by the assignment or a public source you read in this run.
- [ ] No invented metrics, partners, funding, dates, quotes, legal status or roadmap promises.
- [ ] Anything Nori "does" is shown by a verified source, not by an illustrative scenario.
- [ ] Quoted or replied-to views match the original post and its quoted context.
- [ ] No private member data, names without permission, internal IDs, credentials or screenshots
      showing them.

## Fit

- [ ] It is an X draft: within 280 weighted characters per post (CJK and emoji count 2, links 23).
- [ ] It serves one messaging pillar and names its audience (`cmo-positioning`).
- [ ] The opening states the reader's question or the visible change.
- [ ] It ends with one concrete next step and at most one link, the verified source URL as supplied.

## Voice

- [ ] Reads in the Foundation's voice (`cmo-brand-voice`): measured, specific, no hype, no
      exclamation marks.
- [ ] No emoji or hashtags unless the assignment asks for them.
- [ ] No function names, configuration keys or test counts unless implementation detail was requested.
- [ ] Reread it as someone who has never heard of Rein. Would they understand it and know what to do?

## Record

- [ ] The draft carries its source URL, audience and call to action.
- [ ] Trend replies and sensitive topics are marked for manual review.
- [ ] Report it to Main as a saved draft awaiting the owner's approval, never as a published post.

## References

- `workspace/skills/cmo-brand-voice/SKILL.md`, `workspace/skills/cmo-positioning/SKILL.md`,
  `workspace/skills/cmo-x-formats/SKILL.md`
- Character counting: https://docs.x.com/fundamentals/counting-characters
- CMO requirements: `docs/agent/requirements/cmo-nori.md`
