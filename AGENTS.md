# 🛠 Repository development rules

**Agents must read and follow the full repository policy before beginning work.** It covers model routing, delegation, verification, usage reporting and organizational boundaries. [Full policy](docs/agent/reference/repository-development.md)

| When | Apply this rule |
| --- | --- |
| 🔧 Changing behavior | Read the setup and plugin contracts, preserve native capabilities and test the affected callers. |
| 🔐 Handling data | Keep secrets, real member records and runtime memory out of Git. Develop against synthetic fixtures. |
| 🧩 Extending OpenClaw | Use public SDK interfaces. Keep the upstream submodule read-only. |
| 🌲 Creating worktrees | Don't initialize `vendor/openclaw` in a new worktree unless the task changes OpenClaw module code (a pin bump, an upgrade or an upstream patch). Skip `git submodule update --init`, and leave the submodule out when a tool offers to include nested repositories. Native OpenClaw checks run in CI. When the submodule is needed, clone it from a local mirror rather than GitHub, and remove the worktree once its PR is merged or closed. |
| 🔀 Merging PRs | Development and fix PRs need no human review or owner approval to merge. Merge them automatically, even though merging deploys to production. Once the required checks pass on the current head with no conflicts, merge with `gh pr merge --admin`. The owner account bypasses only the review rule, so CI stays enforced. If anything else blocks the merge, report the blocker and the action needed instead of ending the turn as "tracking". Only say a PR is being watched while a watch is active. Nori's runtime self-improvement workflow keeps its own merge rule. |
| ✅ Handing off | Record checks, failures and remaining acceptance work. Follow the full policy for dated records and token reporting. |
| 🕒 Reporting times | Write times in task reports, status updates, handoffs and token-usage lines in Los Angeles time (America/Los_Angeles), labeled PST or PDT as in effect on that date, not UTC. Convert UTC from logs and APIs; raw log or evidence excerpts may keep their original UTC. |

Runtime policy lives in the agent workspace. Live account operations, external sends and deployment require explicit authorization.
