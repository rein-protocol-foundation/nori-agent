# 🛠 Repository development rules

**Agents must read and follow the full repository policy before beginning work.** It covers model routing, delegation, verification, usage reporting and organizational boundaries. [Full policy](docs/agent/reference/repository-development.md)

| When | Apply this rule |
| --- | --- |
| 🔧 Changing behavior | Read the setup and plugin contracts, preserve native capabilities and test the affected callers. |
| Fixing missed replies | Apply fixes prospectively. Do not replay historical messages, backfill missed replies or restart expired work without a fresh explicit request. Test upgrades with stale records and fresh work together. |
| Social accounts | The owner posts by hand on X, and only the isolated daily growth collector may use API Direct for one public Foundation profile read. Other X access requires the official API once adopted under [cmo-account-safety](workspace/skills/cmo-account-safety/SKILL.md). |
| 🔐 Handling data | Keep secrets, real member records and runtime memory out of Git. Develop against synthetic fixtures. |
| 🧩 Extending OpenClaw | Use public SDK interfaces. Keep the upstream submodule read-only. |
| 🌲 Creating worktrees | Don't initialize `vendor/openclaw` in a new worktree unless the task changes OpenClaw module code (a pin bump, an upgrade or an upstream patch). Skip `git submodule update --init`, and leave the submodule out when a tool offers to include nested repositories. Native OpenClaw checks run in CI. When the submodule is needed, clone it from a local mirror rather than GitHub, and remove the worktree once its PR is merged or closed. |
| 🔀 Merging PRs | Development and fix PRs need no human review or owner approval to merge. Merge them automatically, even though merging deploys to production. Once the required checks pass on the current head with no conflicts, merge with `gh pr merge --admin`. The owner account bypasses only the review rule, so CI stays enforced. If anything else blocks the merge, report the blocker and the action needed instead of ending the turn as "tracking". Only say a PR is being watched while a watch is active. Nori's runtime self-improvement workflow keeps its own merge rule. |
| ✅ Handing off | Record checks, failures and remaining acceptance work. Follow the full policy for dated records and token reporting. |
| 🕒 Reporting times | Write times in task reports, status updates, handoffs and token-usage lines in Los Angeles time (America/Los_Angeles), labeled PST or PDT as in effect on that date, not UTC. Convert UTC from logs and APIs; raw log or evidence excerpts may keep their original UTC. |

Runtime policy lives in the agent workspace. Live account operations, external sends and deployment require explicit authorization.

## macOS Permission Preflight for Unattended Tasks

- When using a new tool, browser, runtime, or standalone subprocess, run a single small-scale, real-world test before starting batch execution. Verify that all required permissions are granted and the entire workflow completes successfully.
- Never assume subprocesses automatically inherit macOS privacy permissions granted to T3 Code, Codex, or the terminal.
- During the initial test, use Computer Use to inspect system permission dialogs and grant necessary permissions within the user's authorized scope. If authorization cannot be completed, pause the task and notify the user.
- Set appropriate timeouts and cleanup mechanisms for external processes. If an unexpected hang occurs, immediately suspend batch execution and retries. Check for pending permission dialogs, stalled permission services, and orphaned processes before proceeding.
- Repeat the permission preflight whenever a tool is upgraded, its executable path changes, or its execution environment changes.
