---
name: nori-task-tracking
description: Track authorized Nori tasks across paired Linear and GitHub issues, update status and confirm native synchronization with durable recovery receipts.
---

# Linear and GitHub task tracking

Use the repository's `scripts/task-tracking.mjs` with the operator-provided **private** configuration
path. On OCI the repository is normally `/home/ubuntu/rein-agent`; verify the actual checkout first.
Do not use the synthetic example as production configuration. This skill grants no credentials,
account access, task visibility or authority. It is channel-independent.

Linear's native GitHub Issues Sync owns both directions of issue creation and mirroring. The adapter
adds a stable task-to-issue pair, source status update, bounded read-back and durable receipts. It is
not a second sync engine. Ask for the actual team/project/pair when unavailable; do not invent IDs,
duplicate an existing issue or enable integration-wide copying without audience review.

1. Read the task's goal, acceptance criteria and existing native task/run references. Simple chat
   does not require a ticket. Reuse the configured stable task ID across sessions and attempts.
2. Inspect both systems: `node scripts/task-tracking.mjs inspect --config <private-config> --task <id>`.
3. For an authorized status change, use a new stable operation ID:
   `node scripts/task-tracking.mjs set --config <private-config> --task <id> --source linear --status <configured-status> --operation <unique-id> --apply`.
   `--source github` also works for unambiguous mapped states. Detailed active states are selected
   in Linear because GitHub open/closed cannot select between multiple active workflow states.
4. Report success **only** when the result is `synchronized`. `sync_pending`, `write_unknown` and
   `observation_unavailable` mean incomplete/uncertain, not done. Repeating an operation ID observes
   it without blindly replaying a write. A missing response is not evidence of failure before effect.
5. Recover with `reconcile --config <private-config> --task <id> --operation <same-id>`; it performs
   no remote writes. Only an explicitly intended retry uses `retry ... --apply`, which rechecks the
   original snapshots and refuses observed conflicts. Do not rotate operation IDs to evade pending work.
6. Task cancellation is separate from issue closure: use native stop controls and verify actual
   settlement. Issue state, merged code, passing tests and product acceptance are different facts.
   Use the Acceptance skill to collect review evidence; never infer a user's approval from a pass.

Nori normally acts using its own configured service accounts. A requester is not automatically the
represented principal. User-account work requires an operator-provisioned delegated configuration,
with actual account IDs, grant reference, expiration and the exact approved issue pairs. The CLI
checks token account IDs again before writes. Do not substitute a requester's token, read another
mailbox, or transfer private results into a channel just because someone asked.

Keep credentials in the configured environment/private secret store and receipts in private runtime
storage. Do not copy raw conversations, private descriptions or report artifacts into GitHub issues.
See `docs/task-tracking.md` for setup, limitations and recovery.
