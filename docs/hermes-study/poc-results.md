# Experimental results

**Both harnesses reached real executors. Neither demonstrated independent development.** On Dec 13 2026 PST, real Codex CLI 0.177.1 and Claude Code 2.1.332 edited disposable Git repositories on macOS. All coordinator and executor model responses were deterministic HTTP fixtures on 127.0.0.1. They supplied the commands, edit and final prose. There was no external inference, production credential, message delivery or deployment in these tests. This tests plumbing, safeguards and evidence capture. It cannot rank model judgment, estimate unscripted completion, or establish a speed advantage.

[Selected logs](poc/test-log.txt) · [Reproduction](poc/README.md) · [Incident comparisons](failure-analysis.md)

## A. Plugin slices

- **Low coupling, essential** — [probe.py](poc/probe.py) registered pre_tool_call on a real PluginContext. [reuse.mjs](poc/reuse.mjs) reused host-guard/guard.mjs, blocking a protected deletion string and permitting git status. No deletion executed. Also transformed escaped Slack Markdown via the existing presentation package. First load failed when Markdown dependencies were absent. The thrown transform yielded no replacement. Installing declared dependencies fixed the fixture.
- **High coupling, essential** — exposed the real ACP outcome classifier through review_fixture and Hermes registry dispatch. Clean exit plus blocked credentials mapped to environment, failing tests to task, ordinary OK to no diagnosis. Three additional environment reports classified correctly. No automatic claim that no diagnosis means success. The operation did not recreate continuation storage, owner lookup, terminal settlement, stop or reporting.
- **Critical boundary** — exercised the original TypeScript operations/ingress-proof.ts in Node with one valid grant and four denials (expired, absent, changed actor, two events on one run). This tests the store in one invocation, not cross-process custody or Foundation authorization. Independently, an actual GatewayInboundHooksMixin call passed allowed input, dropped explicit skip, and continued after a thrown membership check. A missing or failed participation plugin must not expose private history. This remains a cutover blocker.
- **Measured effort** — Dec 13 file timestamps put initial plugin harness and final extra probes around 22:13–22:19 PST, interleaved with setup and research. This is a short instrumented prototype window. No reliable person-hour log exists. Four current plugins had reusable code executed, plus one synthetic participation boundary. Zero of 15 reached full parity acceptance.

## B. Coordinator scenarios

Each primary run starts with the deployed acp-failure.mjs in a new one-file Git repo. A failing Node check requires EHOSTUNREACH to classify as network. The verifier requires the intended tracked diff, exact resulting file, prior ENETUNREACH behavior and clean success behavior. It does not check every untracked file or the whole repository. The model cannot make the verifier pass by saying Done.

|Requested scenario|Observed evidence and limit|
|---|---|
|1. Codex|Hermes AIAgent → registered tool → ProcessRegistry → codex exec → scripted Responses function call. Verified in 1.48 s, worker interval 0.69 s.|
|2. Claude Code|Same chain, claude --bare -p → scripted Messages Read and Edit. Verified in 0.95 s, worker 0.79 s.|
|3. Long process|Four-second shell job outlived a one-second wait. Short proxy only, no sustained load.|
|4. Progress and result|Poll saw working then final. Registry output and exit captured. No Slack progress or hours-long stream tested.|
|5. Unexpected loss|Synthetic shell killed itself, observed −9. Test code dispatched fresh Codex and verified its edit. No actual mid-edit client recovery.|
|6. Model/network faults|One scripted 503 before Codex followed by successful tool and answer. Separate connection drop rebuilt client and recovered in two requests. No real provider outage tested.|
|7. Timeout|Wait left job running. Explicit kill of 30-second sleeper produced −15. A wait timeout is not cancellation.|
|8. Auth/permissions|Three synthetic GitHub/login, DNS and public-key failures caught despite success status. No live credentials tested.|
|9. Restart|Abrupt owner exit without startup recovery produced zero adoptions and no receipt. With recover_from_checkpoint before launch, one live process reattached, then poll returned not_found after completion despite a file receipt. Client session, owner and final exit were not recovered.|
|10. Parallel work|Both real CLI processes made verified edits in separate Git trees, 0.81 and 0.84 s worker intervals. No shared branch or remote mutation.|
|11. Independent checks|Initial negative test, post-run Node checks, git diff and exact content verified on all four final comparison runs.|
|12. Failed attempt|Fresh dispatch after synthetic loss worked. A real failed Claude edit required fixture correction by the investigator. No autonomous model replan demonstrated.|
|13. Final report|Final scripted reports matched artifacts on both final Hermes runs. Earlier false reports were caught by assertions outside the agent. No proof of safe outbound suppression.|
|14. Harness improvement|Real Nori classifier improvement completed with no intervention during final scripted runs, using a reduced checkout. Full-repo investigation, self-directed solution, review, CI and original-thread delivery remain untested.|

## Matched controls and denominators

[baseline.py](poc/baseline.py) ran OpenClaw 2026.11.13 embedded local agent with only exec on the tool allowlist and a scripted workload, using the same worker wrapper (including Hermes process code), inputs, CLI versions, 30-second worker wait and synthetic HTTP protocols. Coordinator entry points, privileges, startup and budgets differ. OpenClaw includes cold Node startup and a Python subprocess, Hermes timing starts after agent construction. This is a control for routing and invocation, not production ACP versus Hermes lifecycle.

|Final fixture cohort|Verified edits|Manual interventions within run|Reports consistent with artifact|Elapsed to observed return|
|---|---|---|---|---|
|Hermes v1.0.3|2/2|0/2|2/2|1.48 s and 0.95 s|
|OpenClaw 2026.11.13|2/2|0/2|2/2 positive text matches|6.41 s and 6.33 s|

The hand-authored fixture had multiple development failures. Initial OpenClaw plugin registration left an empty tool allowlist, so the final control used native exec. Earlier Claude Write was unavailable even though requested, returning zero and Done without a diff. A subsequent max-turn exit still elicited a scripted success report. Read and Edit resolved the fixture. At least two misleading outputs were detected by external verification. Counting only the corrected trials would overstate reporting quality.

- **Detection** — 3/3 injected environment reports and 1/1 killed shell detected. **Recovery** — 2/2 transient coordinator faults, 1/1 scripted replacement after a shell loss, no demonstrated model-driven repair. These populations differ.
- **Silence and persistence** — no silent missing edit among four final verified fixtures. In the startup-initialized restart probe, 1/1 running ID was visible and 0/1 terminal statuses were retrievable by that poll. No end-user silent failure rate or durable task success rate can be inferred.
- **Cost** — real tokens, execution spend per success and intervention frequency for unscripted tasks unavailable. Fake usage fields and client list-price calculations are meaningless for billing. No extrapolation from fixture latency.
- **Supporting regressions** — Nori 186/186 passed after restoring workspace dependencies and the published SDK. Hermes process selection 127 passed, 19 skipped and one warning. Slack selection 19 passed. Importer 35 passed. All 23 Linux liveness cases skipped on macOS. See [log](poc/test-log.txt).

The most important result is the gap between a verified artifact and process status. The saved receipt file proved the restart job wrote a marker. Only a separately checked result can establish the original task outcome.
