# What is deployed

Snapshot taken Dec 13 2026 PST. OCI read-only status, remote checkout HEAD and GitHub main agreed on [98368fa](https://github.com/rein-protocol-foundation/nori-agent/tree/98368fa0d05fa4e7e56aeca4a45102b79e522e99). Main rechecked Dec 14. The primary local checkout started at c441b85 and moved to a concurrent branch. Research used a separate git archive of deployed source, including the CMO update missing locally. The 18 worktrees included nori-agent-querit, nori-cmo-* and T3 checkouts. They are branch variants. A history search for plugins/*/openclaw.plugin.json yielded 18 unique paths, 15 current. The sibling nori-website and ReinProtocolFoundation had no matching tracked manifest. This is a local and deployment audit, not a census of inaccessible private repositories.

OpenClaw is pinned at [4325eea](https://github.com/openclaw/openclaw/tree/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0), version 2026.11.13. Inspected via sibling openclaw-upstream Git objects, including src/plugins/hooks.ts (claiming dispatch at 860 and 1052). The checkout submodule stayed uninitialized. A separate published package identified the same short commit in local tests.

## Dependency map

Arrows denote required behavior. The private Slack channel nori-development is an input to Main. Historical worker IDs and separate Director pilot configuration do not define another coordinator.

```text
Slack native event → participation → trusted sender + thread → Main
                     ↘ scheduling → cron store → future native runs
                      ↘ router fallback gates → eligibility → Magpie / models
Main → rein-acp → continuation SQLite → sessions_spawn ACP → acpx
  │          ↑ executionSettled / wait / owner lookup          ↓
  │          └────────── Codex development or Claude launcher ─┘
  │             → review → tests + Git + artifacts → Slack receipt
  ├─ CMO → sandboxed editorial children → Querit → draft DB → return investigation (ACP)
  ├─ operations + introductions → Foundation backend → identity and governance
  ├─ partnership → Slack approval → saved Lobster workflow → test mail
  └─ Lark workspace → tenant APIs
Across turns: host guard, run stop, presentation, cron alert format
Independent observation: Slack acknowledgement ledger → service monitor
```

1. **Most coupled** — ACP depends on dispatch ordering, session keys, native spawn and wait evidence, filesystem roots, SQLite worker and Slack delivery. Its cron-diagnostics.mjs also reads host transcript metadata and the host database. agent-creation.mjs resolves the actual OpenClaw CLI. flow-store-backend and run-control differentiate older TaskFlow hosts from the new SQLite path. CMO observes child and model events and looks up the ACP investigator through a process symbol. Replacing only tool registration breaks both.
2. **Shared ordering** — packages/slack-trust and packages/router-config supply contextual membership, scheduling and gate markers. Participation and scheduling record passes, router refuses missing decisions. Router also wraps provider streams and checks budgets. Stop must precede work and suppress late replies. A hook with the same name is insufficient.
3. **Data boundary** — packages/foundation-backend contains both transport and reader/writer adapters. The sibling [Foundation source](https://github.com/rein-protocol-foundation/ReinProtocolFoundation/tree/b8b773479c667d179b4106bcf90739917ea20f9f) at app/api/agent/operations/route.ts authenticates callers by operation, validates ingress assertions, resolves platform identity and rechecks restricted actions. lib/agent/governance/{reader,writer}.ts owns data access. app/api/agent/deployments/route.ts is a separate reporting endpoint. lib/agent/process.ts also processes applications and resources independently. Keep these contracts. A Slack member's development access confers no governance role.
4. **Lower coupling** — pure presentation, request shaping, outcome classification and business rules survive. packages/isolation-core is a library after adapter retirement. Native shared room history is not private per-member memory. Preserve trusted ownership before read, retrieval, write and reply. See docs/agent/reference/{setup,channel-user-isolation,slack-development,slack-task-loop,task-continuation,director-acp}.md.

## Operation and lifecycle

OCI active path /home/ubuntu/rein-agent. runtime/openclaw/openclaw.json and rein-acp/continuation.sqlite were examined only for allowlisted metadata and aggregate states. See config/{slack-task-loop,subscription-router,operations}.example.json. Examples are not live settings. Separate systemd Slack, Discord, web and router services and deploy/nori-{webhook,update,report}.py handle merge events, build, cutover, rollback and reporting. deploy/nori-cron-monitor.py and nori-slack-acknowledgements.service depend on host-specific evidence. Include dashboards, reconciliation scripts, permission bindings and release probes in any replacement.

deploy/acp/launch-development-codex selects codex-acp full access and a dedicated writable HOME, bound values and shared HTTPS GitHub login. The script references Codex 0.170.0 and describes elevated worker capabilities. This is source intent. The guessed installed launcher path was absent, so exact live binary and permission parity remain unverified. deploy/acp/launch-claude instead uses a separate bubblewrap workspace, cleared environment and optional credential mount. Neither should be inherited by an ordinary gateway shell. Nori should plan, delegate, monitor, resolve, verify and report. Host-side repository takeover is a deviation to measure.
