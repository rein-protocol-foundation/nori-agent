# Implementation sequence

## Recommended now · one existing coordinator

1. Reconcile the two past-deadline rows from the snapshot against attempt records, actual Git state and Slack receipts. Read-only first. Do not replay unknown external effects. Record an explicit blocked or unknown result when settlement cannot be established.
2. Verify deployed launcher path and version under the actual worker UID. Run a bounded, non-mutating preflight per checkout for HOME, repository ownership, remote protocol, DNS, credentials, quota and writable artifact staging. Report exact failure category. No permission expansion, credential copying or host takeover.
3. Reuse continuation SQLite. Persist owner, thread, goal revision, checkout, executor session, attempt, deadline, last observed progress, tested Git head and receipt together where possible. Record pending intent before any external effect. Periodically reconcile stale work and at startup, independent of model wake success. Compare revision before transitions. Separate timeout, stopped, failed and unknown.
4. Dispatch one bounded correction for a verified task gap. Stop for missing authority, unreconciled effects, exhausted budget or no progress. Require independent diff, expected outputs and tests. For a PR require remote head and checks. For delivery require receipt including intended destination. Never infer success from silence. Alert on overdue unreported outcomes.
5. Run the paired evaluation in [decision.md](decision.md). Keep runbooks, dashboards and owner-specific deletion behavior intact. Prioritize a reproducible active failure over an upstream upgrade.

## Only after a new GO and explicit authorization

|Stage|Acceptance and stop conditions|
|---|---|
|Admission spike|In an isolated Hermes profile prove deny-before-history, actor revalidation, cost policy, stop and attachments. If public interfaces cannot enforce them, stop and seek a narrow upstream extension.|
|Coordinator|Use one Hermes-native tool for approved external invocations, one durable attempt record and the existing trusted rules. Replay crash matrix against disposable repos. No generic runtime interface or permanent compatibility layer.|
|Feature parity|Port rules and channels in dependency order. Start with identity, router, host guard and scheduling. Then ACP-equivalent, operations, member reads, CMO, search and delivery. Rehearse approvals and telemetry. Retire only the three deleted adapters. Optional feature loss requires explicit scope agreement.|
|Data rehearsal|Dry-run importer on synthetic data first. Reconcile every task, summary tombstone, owner, cron next fire, draft, review, usage balance and receipt. Verify restores, access controls and no duplicate jobs. Never rely on the importer for plugin state.|
|Single switch|After approval, pause intake and scheduling, drain or explicitly account for active attempts, take restorable snapshots and record last external receipts. Start only Hermes consumers and verify health plus original-thread delivery. Never run two writers.|
|Rollback and retirement|On authority, evidence or duplicate-delivery fault, stop new writers, reconcile effects since snapshot, restore the previous release and resume from confirmed offsets. Quarantine unknowns. After an agreed observation period remove OpenClaw services, SDK, submodule dependency and obsolete deployment probes. Preserve required audit and recovery data.|
