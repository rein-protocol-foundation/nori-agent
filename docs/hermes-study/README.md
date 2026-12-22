# Should Nori replace OpenClaw with Hermes?

**Decision confirmed December 14, 2026 (PST). Nori stays on OpenClaw. Hermes migration is off the roadmap for now.** Fix the existing development path first. The strongest evidence points to worker permissions and network access, missing verification, and the coordinator taking over failed work. A different harness would still need to solve all three.

This study uses the Dec 13 2026 PST production snapshot and a Dec 14 PST source refresh. Nori remains the coordinator. Codex and Claude Code execute work. nori-development is the Slack input channel.

|Decision question|Finding|
|---|---|
|What could Hermes solve?|Direct CLI delegation can bypass some ACP mode, relay and SDK problems. Both harnesses invoked both clients successfully in scripted trials. No autonomous reliability advantage was established.|
|What is hard to preserve?|Trusted admission before history, owner-bound restart and stop, independent review, thread and file receipts, subscription limits, governance proofs and editorial returns. The tested Hermes ingress hook continued after a synthetic error. Native authentication still applies.|
|How much can stay?|15 current plugins, three retired. Five light adaptations, eight partial rewrites, one full rewrite and one blocked approach. An estimated 51–71% of 27,553 plugin lines may survive. No complete plugin has passed parity testing.|
|What would it cost?|Estimated 212–404 engineering days including 88–167 regression days for replacement. Stabilization is estimated at 16–32 days.|
|What is the biggest uncertainty?|No paired live-model Linux trial. A recovered process disappeared from polling after writing its receipt. A clean Claude exit produced no edit in an early trial. Agent prose and exit status alone are unsafe.|
|What next?|Reconcile two overdue flows, verify the actual worker preflight, enforce independent checks and delivery receipts, then compare repaired OpenClaw with Hermes under identical faults.|

The experiments used real CLI binaries with scripted local models and disposable repos. They were run on [v1.0.3](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.3). The [v1.0.4](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.4) source was inspected after the interruption. Do not read the test numbers as v1.0.4 results or production success rates. No production deployment, external send, merge or migration was performed.

## Evidence and next steps

- [Architecture and dependency map](current-architecture.md) · [Plugin inventory](plugin-inventory.md) · [Historical failures](failure-analysis.md)
- [Hermes capability evidence](hermes-capability-analysis.md) · [Migration matrix](plugin-migration-matrix.md)
- [Experiments and metrics](poc-results.md) · [Reproduction](poc/README.md) · [Selected logs](poc/test-log.txt)
- [Cost and horizons](migration-cost-estimate.md) · [Decision gates](decision.md) · [Conditional roadmap](migration-plan.md) · [Checklist](checklist.md)
