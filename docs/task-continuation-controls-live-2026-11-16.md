# PR #94 live control verification — November 16, 2026

Tracking: #58 / SA-M2-01–05. Owner: Codex. Status: scoped live control checks passed;
broader concurrency/recovery acceptance remains open. The user confirmed merge and automatic
deployment and authorized Slack verification. No source/config change, restart or deployment
was performed by this verification.

## Deployment and entry

PR #94 merged as `66700d0`. OCI was running clean checkout `9ed4cb2`; GitHub compare confirmed
it is five commits ahead and zero behind that merge. Router, web, Slack and Discord services
were active; updater transaction and pending deployment/report queues were empty.
This verifies current deployed behavior including later changes, not isolated #94 behavior.

[Dedicated real Slack thread]([redacted-source]),
#rein-agent-test, November 16 at approximately 17:20–17:25 America/Los_Angeles.
Independent read-only SQLite queries were restricted to this thread's two native Flow records.
Other active acceptance threads and all their tasks were left alone.

## Prepared scope change and stop

Flow `[redacted-uuid]`:

- Initial test instruction incorrectly requested runtime `research`; validation rejected it
  without creating a Flow. Corrected to supported `subagent`, then begin/delegate prepared
  one assignment without sessions_spawn.
- Changing goal from 17+24 to 18+24 advanced scope revision 1 to 2 and retired the original
  prepared attempt. Original deadline and limits (4 attempts, 2 no-progress reviews) remained.
- Stop persisted intent and produced phase `stopped`. A subsequent delegate returned
  `terminal_no_restart`; final native state still held one retired attempt and no run receipt.
- Concrete missing criterion remained in the report. Effects remained `unknown`; no claim
  of cancellation of an executing task or external-effect rollback is made.

## Accepted subagent stop and real delivery

Flow `[redacted-uuid]`, run
`[redacted-uuid]`, task
`[redacted-uuid]`:

- Requested a bounded subagent with a 180-second runtime limit, assigned only a 120-second
  Python sleep and marker output. No file/network/business mutation was requested.
- Before sending stop, independently observed native Flow `running`, linked accepted attempt
  and native task status `running`.
- Stop intent timestamp `1794878652516`; settlement endedAt `1794878653253`; confirmation
  timestamp `1794878653377`. Native record independently showed Flow `stopped`, attempt native
  status `cancelled`, cancellation `confirmed`, settlement source `native_cancel_record`,
  and error `Cancelled by operator.` Result was null; no replacement attempt existed.
- Slack delivered the stop/status response and a subsequent cancellation-event reply in the
  test thread. This is observed delivery, not an inference from agent_end. The durable report's
  `delivery=pending_or_uncertain` remains; exactly-once delivery is not claimed.

## Limitations and observations

- Initial spawn acknowledgement quoted stale `prepared` fields despite an accepted run.
  Independent storage showed `running`; later stop/status replies matched the actual state.
  Record this as a presentation issue, not evidence that spawn failed.
- Cancellation-event reply included an unrelated first-heartbeat configuration banner.
  No configuration was changed to suppress it.
- The model supplied `effects=none`, while stored effects stayed `unknown`; the test does not
  prove zero process-level effects or rollback. Runtime status/settlement is the claim tested.
- Not tested here: active scope replacement, pre-admission races, failed/pending cancellation,
  ACP cancellation, restart, disable/enable or budget exhaustion. Existing synthetic and prior
  live evidence remain separately scoped; no product-wide milestone is marked complete.

Next: retain these receipts; address stale acknowledgement/banner presentation separately,
and use a dedicated follow-up for the remaining race/ACP acceptance scenarios. Both test Flows
are terminal and their histories remain intact. No rollback or cleanup mutation was needed.
