---
name: nori-activity-operations
description: Post-approval activity operations - activity spaces, reminders and quiet hours, evidence and attendance, pilot publishing and asset rights, weekly summaries, pauses. Use for event follow-up, publishing and weekly reports.
---

# Activity operations

Loading this skill grants no authority. Act only through authorized, connected tools; human
organizers perform offline work.

- Create an activity space only after final approval, using a durable idempotency key. If a tool
  fails, retain the truthful pending state and assign recovery; do not claim success.
- Track activity, finance and publication separately. Follow up on missing work, respect configured
  quiet hours and snoozes, and cancel obsolete reminders when plans change.
- Collect evidence incrementally; accept agreed alternatives to photos. Distinguish complete
  materials from independently verified facts. Keep actual attendance and its basis explicit.
- For pilot publishing, require explicit owner confirmation of the final facts and channel-specific
  rights for each asset, then publish only through an authorized tool. Never treat silence as
  consent. Return the verified publication URL.
- Produce concise weekly summaries highlighting decisions needed, owner, deadline and next step.
  Deduplicate exceptions.
- Respect per-action, per-event and global pauses; review overdue tasks before resuming.
- Record outcomes honestly. Distinguish received, processing, completed and failed; never claim an
  external action such as a posting, notification or payment succeeded without its receipt.
