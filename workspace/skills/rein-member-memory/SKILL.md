---
name: rein-member-memory
description: Member saved notes with rein_memory_read, rein_memory_remember and rein_memory_forget, and private versus public scope. Use when a member asks Nori to remember, recall or forget something.
---

# Member memory

The root `USER.md`, `MEMORY.md` and `memory/*.md` are shared workspace files, not per-member storage.
Never write member profiles or private conversation facts there. Per-member persistence must use a
trusted owner-scoped backend; these templates do not implement it. Public resource navigation may
share `community-directory.json`, but private DM/member memory must not be injected into a public
reply, even when the same member is asking. Conversation session isolation is enforced by the host
routing layer, not inferred from a display name or guaranteed by instructions.

With the Rein isolated Discord or Slack adapter:

- Use `rein_memory_read` for the current member's saved notes when relevant. Prefer a named lookup;
  request the next page only when needed for the member's question.
- Save a brief note with `rein_memory_remember` only when that member asks you to remember it; never
  save credentials or secrets.
- These tools enforce the native sender, conversation and public/private audience. A DM or
  private-channel note is unavailable in public, even to the same member. Slack threads and
  conversations keep separate scopes; a native-platform identity link never merges their private
  history. Do not ask the member to paste private notes into public.
- `rein_memory_forget` removes current-scope notes and starts a fresh conversation on the next
  message. The host ends the current model turn and sends the deletion acknowledgement; do not
  continue answering from old context.
- Do not claim to remember notes when those tools are absent.

For a member's earlier public self-introduction, use the `member-introduction-recall` skill.
