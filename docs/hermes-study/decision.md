# Decision · NO-GO for replacement

Keep OpenClaw as the single production harness and prioritize verified completion of external work. This is a decision against funding a full port on current evidence. It is not a finding that OpenClaw is intrinsically more reliable.

**What would improve?** A Hermes launch tool could bypass OpenClaw-specific ACP relay, task SDK churn and adapter-selected session modes. Hermes also has implemented retry, job control and durable board primitives. Direct invocation is possible in the present host too. Both control runs dispatched the requested clients. Neither proves dependable external session resumption or appropriate recovery after real permission failures.

**What determines the decision?**

1. The best corroborated failures involve the actual worker account, Git and network configuration, parent takeover and file visibility. Replacing the coordinator does not resolve them. A historical upstream settlement bug was already fixed.
2. New evidence shows why exit status is unsafe. A client returned Done without the requested edit. A restarted process left its expected file but lost its terminal poll result. Nori must reconcile both cases on either harness.
3. Membership enforcement before protected history remains blocked in the tested plugin approach. Authorization, scoped quota, stop and receipt semantics affect every privileged action. A port that weakens any of them fails acceptance.
4. Estimated one-time work is 16–32 person-days to stabilize versus 212–404 to replace. No measured improvement in independently verified completions justifies the difference.

## Experiments that could reverse this decision

These are proposed decision thresholds, not existing service objectives. Use a non-production Linux twin with an isolated Slack test app, synthetic Foundation, dedicated test identities, limited Git remote and one reproducible host image. No real sends or production changes are authorized by this study.

- Pin current production OpenClaw and latest audited Hermes plus identical coordinator model, CLI versions, token ceiling, wall limit, filesystem, authentication, prompt and test repositories. Compare repaired OpenClaw ACP first, then direct CLI on each host to separate adapter effects. Randomize paired order. Include small edits, broken tests, conflict resolution, real multi-file Nori repairs, two-file delivery, and at least one hour-long job. Start with 30 paired tasks per executor, expand to 100 per executor before a spending decision. Keep unsuccessful attempts in the denominator.
- Repeat crash at admission, after child start, after write, after push, after upload and before receipt commit. Exercise SIGKILL, graceful systemd restart, server reboot, process-tree loss, lost ACK, stale PID and task overlap. Repeat ten times per fault per executor. Verify correct session continuation or safe re-dispatch, never both. Include model 429/503, DNS, expired Git auth, unwritable HOME and revoked Slack access.
- Require zero unauthorized reads/writes, wrong-thread results, duplicate external effects and false success reports. Fail closed on missing, crashing or slow plugins before history. Require all injected failures detectable, all interrupted tasks accounted for, ≥95% recovery on recoverable faults, and explicit escalation for the rest. A task without a report by its deadline counts as silent.
- Require ≥95% independently verified, zero-intervention success on feasible tasks. Record interventions per task, detection latency, median and p95 completion, tokens and billed spend including failed attempts divided by verified successes. Require a meaningful advantage over repaired A, provisionally ≥10 percentage points with a paired 95% confidence interval excluding zero, or equivalent verified savings that repay the cost. Report per-executor rates and rare failures separately. Passing a finite sample cannot guarantee zero future incidents.
- Re-estimate after one real Foundation authorization path, one fully recovered ACP-equivalent attempt and one approved Slack file with a reconciled receipt. A failed safety gate ends the migration case regardless of speed.
