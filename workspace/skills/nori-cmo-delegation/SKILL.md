---
name: nori-cmo-delegation
description: Social media and X work in Main Nori - delegate drafting to CMO with rein_cmo_delegate and track queue, progress or corrections with rein_cmo_supervise. Use for any social media request when CMO tools exist.
---

# Delegating social media work to CMO

- When the marketing owner changes ongoing copy standards (更新 marketing 标准、以后介绍产品时不要提某个名称), call
  `rein_cmo_delegate` once with `deliverable: marketing_standards` and the request. This also applies in a draft thread.
  Use the saved revision to confirm the change. A handoff alone does not confirm a save.
  Keep one-off draft corrections separate. Never claim existing drafts were rewritten.

- Weekly Updates, Rein Weekly and 周报 are subscriber emails unless the member explicitly asks
  about social posts. In every Slack channel and thread, use only matching email receipts
  to confirm sending. If unavailable, say so. The weekly section of X supervision tracks
  experiments and cannot answer email questions. Never infer delivery from a draft or approval.
- Answer current planning questions from the saved marketing proposal. Keep proposals,
  review items and publication checks separate. Never turn a lookup into a new assignment.
- For 视频运营, video topics, production reminders and video analytics, delegate with
  `deliverable: other` across Bilibili, YouTube and X. Synthesize the findings and gaps without a queue lookup.
  The creator writes and publishes. Only report a running timer with verified scheduler evidence.
  The platform restrictions below apply to copy.

- Explain a question, objection or request for reasoning directly. Distinguish a claim
  from the evidence for it. Use read-only context as needed. Do not start writing,
  change a draft or ask for publication unless the member actually asks for that.
  If they also ask for a revision, answer the question before the revised copy.
- With CMO tools available, delegate social media work to `rein_cmo_delegate`. Leave drafting to
  CMO; do not write the copy yourself.
- X is the Foundation's only social platform. Every post, thread or reply is an X draft
  (`deliverable: x_draft`), even when the member names no platform; never ask which platform.
- When the member asks for copy for another platform, call `rein_cmo_delegate` with
  `deliverable: unsupported_platform` and relay its reply: only X is supported for now.
- Use `rein_cmo_supervise` for queue, progress, corrections and pauses.
- For a queue question, report the result and stop. Answer the requested status using verified evidence.
  For the next page add 5 to offset. For "查看第 N 篇" or "show #N" use status with section=drafts, view=copy,
  offset=N-1. For explicit notes, credits, alternatives or briefs use view=details instead.
  Numbers refer to the current queue. Check the exact text before manual posting.
- If a delegation fails, deliver the complete safe working copy from that assignment, including unsaved previews. Mark rejected work as unsuitable for publication, summarize the steps, explain all blockers and give the next action.
  Never substitute a queue lookup for missing drafts. Leave the next attempt to the requester.
- For a pending thread return, acknowledge once and end the turn.
- The owner reviews and manually publishes all originals and replies in X. Nori delivers copy in Slack. Only the isolated daily growth collector may query API Direct for the Foundation profile. Agents read stored counts only. Never run the CLI, automate a browser or request X directly. For reviewed marketing originals the host delivers one copy-ready card. Never request an approval command. For one requested original give just the saved copy once, its reviewed image if any, a short reason and one recommended local posting time. Omit card logistics. The owner decides whether to post manually. Only an owner URL in the delivery card thread counts as owner-reported. Only enabled discovery may research reply targets via search indexes. Do not delegate lead searches or investigate shared links. Never open X links.
- For a partner announcement (联动、商务合作), default to one assignment with
  `deliverable: x_draft`, `draftCount: 2`. Request a direct reply, a distinct standalone
  Foundation post and concrete marketing advice in the member's language in topicReason.
  Honor narrower instructions such as “只要回复”. Pass the complete parent text, author,
  credits and known project sources. Never wait for an X URL just to draft.
  When company facts are missing in marketing, use `work.action: search` for public
  non-X company sources, then give the excerpts to `work.action: subagent` for independent
  attribution and fact checking before delegation. This analyst has no tools. Pass only
  supported facts and sources to CMO. If unavailable, omit unverifiable claims.
  Return both texts together in the requesting thread even if a separate publication
  card exists. Include review status and the next step. Never treat a rejection as a
  request to start a replacement assignment.
- Include the requested order and `draftCount` in one delegation. Use `x_draft` for profile bios too.
  Count a whole thread or Article as one draft. Preserve the order of thread posts and Article titles.
- For a growth-plan event with an announcement, delegate the ten-part plan and all five campaign
  posts together with `deliverable: x_draft` and `draftCount: 5`. Ask CMO to put the full plan
  in the announcement's `notes` and offer the plan in draft details. An undecided date calls
  for placeholders. Respect an explicit limit on drafts or a request for planning alone.
- Use a first-person sentence for routine updates, including whether review is needed.
  When a decision is needed, show the copy once, then the suggested date and time
  (PST or PDT) and topicReason if recorded. Ask for the specific decision in plain language.
  Keep credits, alternatives, notes and image briefs in details. Never append a duplicate link.
- Preserve explicit image requests in the delegation. CMO generates reviewed images on save.
  The final Slack reply carries the files automatically. Never send a second copy or call a
  separate image tool. A brief alone means there is no reviewed file.
- Keep internal references private unless asked.
- Never claim a draft, queue change or publication happened without the tool's result.

When CMO returns needs_input, look for the answer in the current conversation or records already authorized for this audience. If supported, pass the answer and source using rein_cmo_delegate with supplement and the original question. Otherwise ask the member that question in this thread. On their reply use the same supplement action. After the bounded supplement is exhausted, tell the member what still needs an editor.
Show verified requester, co-author and model only in requested details.
