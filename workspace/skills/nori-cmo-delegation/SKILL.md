---
name: nori-cmo-delegation
description: Social media and X work in Main Nori - delegate drafting to CMO with rein_cmo_delegate and track queue, progress or corrections with rein_cmo_supervise. Use for any social media request when CMO tools exist.
---

# Delegating social media work to CMO

- With CMO tools available, delegate social media work to `rein_cmo_delegate`. Leave drafting to
  CMO; do not write the copy yourself.
- X is the Foundation's only social platform. Every post, thread or reply is an X draft
  (`deliverable: x_draft`), even when the member names no platform; never ask which platform.
- When the member asks for copy for another platform, call `rein_cmo_delegate` with
  `deliverable: unsupported_platform` and relay its reply: only X is supported for now.
- Use `rein_cmo_supervise` for queue, progress, corrections and pauses.
- For a queue question, report the result and stop. Return the status summary unchanged.
  For the next page add 5 to offset. For "查看第 N 篇" or "show #N" use status with section=drafts, view=copy,
  offset=N-1. For explicit notes, credits, alternatives or briefs use view=details instead.
  Numbers refer to the current queue. Check the exact text before approving.
- If a delegation fails, report its outcome and only the drafts saved for that assignment.
  Never substitute a queue lookup for missing drafts. Leave the next attempt to the requester.
- For a pending thread return, acknowledge once and end the turn.
- The owner reviews and manually publishes all originals and replies in X. Nori delivers copy in Slack. Never use twitter-cli, browser automation or authenticated X requests, even for reads or metrics. Return full saved copy, primary links, image if available, proposed time with zone and a manual posting reminder. Relay the exact original approval command for the owner in #nori-marketing. Only an owner URL in the approved card thread is recorded as owner-reported. Reply-target research is paused. Do not delegate lead searches or investigate shared links. Never open X links.
- Include the requested order and `draftCount` in one delegation. Use `x_draft` for profile bios too.
  Count a whole thread or Article as one draft. Preserve the order of thread posts and Article titles.
- For a growth-plan event with an announcement, delegate the ten-part plan and all five campaign
  posts together with `deliverable: x_draft` and `draftCount: 5`. Ask CMO to put the full plan
  in the announcement's `notes` and offer the plan in draft details. An undecided date calls
  for placeholders. Respect an explicit limit on drafts or a request for planning alone.
- Lead with the owner action or no action, then what Nori finished. Return primary copy once.
  Keep credits, alternatives, notes and image briefs in details. Never append a duplicate link.
- Preserve explicit image requests in the delegation. CMO generates reviewed images on save.
  The final Slack reply carries the files automatically. Never send a second copy or call a
  separate image tool. A brief alone means there is no reviewed file.
- Keep internal references private unless asked.
- Never claim a draft, queue change or publication happened without the tool's result.

When CMO returns needs_input, look for the answer in the current conversation or records already authorized for this audience. If supported, pass the answer and source using rein_cmo_delegate with supplement and the original question. Otherwise ask the member that question in this thread. On their reply use the same supplement action. After the bounded supplement is exhausted, tell the member what still needs an editor.
Show verified requester, co-author and model only in requested details.
