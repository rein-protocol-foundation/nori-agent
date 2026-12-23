# Delegated work and user delivery

## Audit inventory (2026-12-23 PST)

The inspection follows production launch sites, native lifecycle and return hooks, formatter branches and Main instructions. File names below are relative to plugins unless prefixed with workspace or packages.

| Boundary | Failure path before this change | Required behavior |
| --- | --- | --- |
| rein-cmo/editorial, index, store, editorial-input | Required parent URL, one supplement write and automatic approval coupled drafting to publication. A failed create could leave no row. | Preview pasted evidence, revision of the rejected edition, no posting without approval. |
| rein-cmo/reply-review, reporting, tool-results | Reviewer reasons cut to three 200-character strings, bodyPreview used for tooling, save counted as completion. | Preserve all safe reasons and use full, assignment-scoped editions. Keep queue previews for navigation only. |
| rein-cmo/member-results, runtime, thread-returns | Early returns on questions, card delivery and rejection. Worker output cut at 8,000, unsaved output cleared, timeout returned empty drafts. Missing investigator logged only. | Reconcile actual outputs, partial text and review, then return to the original parent. Track host and Slack receipts separately. |
| rein-cmo/private-work, work-sandbox | Analysis and ACP results were bare text or generic exceptions. | Normalize isolated analysis and execution at the authorized caller. Never expose private files, sandbox diagnostics or credentials. |
| rein-acp/run-control, flow-store-backend, task-loop | Native terminal evidence cut to 4,000 and errors to 1,000. Tool lookup success could mask a blocked run. Failed silent turns skipped the notice. | Keep evidence intact in owner scope, differentiate transport from work, summarize to Main. |
| rein-acp/continuation, waker, slack-report-delivery | Deadline and budget exits could persist without a report. A reviewer could submit status alone. Ambiguous acknowledgements must not cause duplicate posts. | Synthesize a report through the existing revision-fenced sender, preserve late evidence and reconcile receipts. |
| rein-acp/runtime, rein-router/lark-development, rein-reply-presentation/{index,turn-context,completion-check-answer} | Legacy director and native child returns lacked a common intent check. Routing and completion-check recovery only covered selected turns. | Gate native child returns independently of Markdown formatting. Keep account, run, topic and session checks. |
| workspace/AGENTS.md, workspace/skills/{nori-task-loop,nori-cmo-delegation}, rein-cmo/runtime | Main could be told to pass through a status, end after acknowledgement or report only saved work. | Main compares the answer with original criteria and owns any remaining gaps. |

Queue lists, retained history indexes and Slack parent card excerpts are navigation or input context, never authoritative deliverables. Scheduled broadcasts, standalone delivery jobs, stop controls and authorization refusals do not confer authority to launch a new worker or choose a different audience. Native OpenClaw remains read-only.

## Shared contract

The public projection lives in [task-result.mjs](../../../packages/reply-presentation/task-result.mjs). A caller first selects authorized evidence by owner, session generation, task and current revision. The worker contract requests JSON. The reader takes only the five public fields, conservatively recovering usable text from legacy or malformed responses. A worker never chooses a destination, grants approval or confirms delivery.

| Field | Invariant |
| --- | --- |
| `outcome` | `completed` and `completed_with_warnings` need a usable answer and no blocking gaps. Any outstanding blocker with work becomes `blocked_with_partial_output`. Without usable work the outcome is `failed`. |
| `deliverable` | Include the full safe draft, findings and advice. Mark rejected and unsaved copies clearly. Preserve the current edition. Exclude credential material, private notes and diagnostic traces. |
| `execution_summary` | Give two to four short factual steps. Only this section has an item limit. |
| `blockers` | Include every safe reason, missing requirement and applicable receipt gap. Keep operator diagnostics in restricted evidence. |
| `next_action` | Explain how to resolve a gap or verify an uncertain action before retrying. Leave empty for a completed task when nothing else is needed. |

Main checks the original request and acceptance criteria, then the shared renderer puts work before process, blockers and next action. An incomplete candidate can receive one bounded revision. Programmatic checks cover status-only text, evidence scope, requested draft count, review outcomes and receipts. The model still evaluates whether prose answers the question. The contract cannot manufacture missing facts or recover text that never reached a visible result or authorized draft store.

## Delivery and recovery

- **CMO** stores current drafts, validation previews, review facts and return state in the existing editorial database. A known missing dispatch after parent exit can be handed back once after a grace period. A late send attempt prevents this replay. A timeout progress notice leaves subsequent verified settlement available. Host delivery and matching Slack receipts have separate states.
- **Managed Slack tasks** keep review, outcome and page receipts in the revision-checked Flow. A periodic deadline check runs alongside event and status reconciliation. A failed owner review can return a settled attempt with unverified criteria and external effects disclosed. Each long report page gets an independent identity. Recovery looks up an ambiguous page before continuing. Three definite retryable refusals trigger an owner wake with the remaining text. A missing acknowledgement alone never authorizes a resend.
- **Ordinary native runs** join a user-triggered accepted spawn to its host requester, child and parent session. The presentation plugin handles Slack, Discord, Feishu and Lark. The watchdog uses an opaque reference and the captured session target. It waits one minute after settlement or thirty minutes without a terminal event. Matching send events distinguish provider confirmation from a host acknowledgement. Logs carry the run and disposition without message bodies. These hook correlations and timers are in memory. A gateway restart can lose them. Persistent recovery remains with managed Flows and the CMO return store.
- **Boundaries** include authorization revocation, an unresolvable or changed destination and ambiguous send receipts. They prevent automatic redisclosure. Scheduled broadcasts, queue previews and explicitly cancelled tasks retain their separate policies. No fallback authorizes publishing, writing files, starting a replacement worker or changing accounts.

## Contract tests and acceptance

[Shared contract and native hooks](../../../tests/task-result.test.mjs) exercise the four channel identifiers, out-of-order completion, missing events, thread and content mismatches, review denial, visible partial evidence and ambiguous acknowledgements. [CMO input](../../../tests/cmo-input.test.mjs) and [return investigation](../../../tests/cmo-return-investigation.test.mjs) cover missing metadata, interrupted Main turns, failed creation alongside a saved sibling, late results and missing investigation services. [Continuation](../../../tests/task-continuation.test.mjs) runs against the task fixture, SQLite and native RunControl modes. Tests cover exit budgets, lost page acknowledgements, permission changes and interrupted review.

Live acceptance remains pending. In an authorized test thread, check a missing link, a rejected revision, a child timeout and a lost receipt. Compare the visible body and final paragraph with the authorized inputs. Verify the right thread, absence of duplicate pages and provider identifiers separately from run completion. For rollback restore plugin code, workspace instructions and dependency manifests together. Preserve the existing ledgers and reconcile partially sent reports before resuming delivery.
