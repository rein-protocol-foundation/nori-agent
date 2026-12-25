# Task links across sessions

The Task link registry keeps a stable business Task associated with the operator-approved Linear
issue, GitHub issue, native OpenClaw executions, and private acceptance rounds. Reuse the same
Task ID in later sessions and after reruns. Linear and GitHub keep their existing issue sync.
OpenClaw remains authoritative for execution, and the acceptance store remains authoritative for
product verdicts and reviewer decisions.

## Configure a private scope

Use the existing [task-tracking configuration](task-tracking.md) with these additional fields.
The example uses synthetic paths and owner keys. Keep the real configuration owner-only, and use
the registered Task and issue IDs already approved for the same audience.

```json
{
  "taskLinks": {
    "stateDir": "/absolute/private/task-links",
    "acceptanceStore": "/absolute/private/acceptance",
    "gatewayConfig": "/absolute/private/openclaw/openclaw.json",
    "gatewayState": "/absolute/private/openclaw",
    "gatewayUrl": "ws://127.0.0.1:18789"
  },
  "tasks": [
    {
      "id": "fixture-task",
      "linearIssue": "00000000-0000-4000-8000-000000000008",
      "githubIssue": 42,
      "audienceApproved": true,
      "nativeOwnerKeys": ["agent:fixture:primary", "agent:fixture:followup"]
    }
  ]
}
```

Use the actual configured loopback Gateway URL and existing authorized access. The command
`tasks.get` checks native access. Both the returned owner and requester session keys must be
explicitly approved for the Task. Add a follow-up session only after confirming the same task
audience and scope. Removing a key hides its run and attached report links from subsequent reads
while preserving their history in the private registry. A Task, its sessions, and its issues
continue to have separate identifiers.

Keep the registry outside Git and shared workspace memory. Its parent must exist. The CLI creates
an owner-only directory with a private SQLite database. Pair and run uniqueness are enforced
inside transactions; repeated linkage of the same record is idempotent. Changing a stored pair,
platform account, gateway profile, delegated grant, or acceptance store causes a scope mismatch.
Resolve changes with the operator before adding further links.

## Attach existing records

Use the native task ID returned by an authorized native status lookup. The registry asks the
Gateway for that task and records the actual run ID only when the task, run and owner scope
can be confirmed. It keeps identifiers and the observed status at the time of attachment, with
no task prompt, result, credential, raw session key, or private conversation. For fresh execution
status, use the authorized native status command.

```sh
node scripts/task-links.mjs link-run --config "$PRIVATE_TRACKING_CONFIG" --task "$TASK_ID" \
  --native-task "$NATIVE_TASK_ID"
node scripts/task-links.mjs show --config "$PRIVATE_TRACKING_CONFIG" --task "$TASK_ID"
```

When preparing a [product acceptance plan](../verification/nori-acceptance.md), set its `links.task` to the business
Task ID, `links.linear` to the matching Linear issue UUID, and `links.github` to the configured
`owner/repository#number`. Attach a recorded round from the configured private acceptance store.
Supply the linked native task ID when that specific execution produced the result.

```sh
node scripts/task-links.mjs link-report --config "$PRIVATE_TRACKING_CONFIG" --task "$TASK_ID" \
  --report "$REPORT_ID" --round 1 --native-task "$NATIVE_TASK_ID"
node scripts/task-links.mjs show --config "$PRIVATE_TRACKING_CONFIG" --task "$TASK_ID"
```

After a return and retest, attach the new recorded round using its round number. Older links
stay available. `show` reads the linked acceptance round and its feedback from the original
store, checks the round digest, and returns separate execution and review statuses with no
feedback text or evidence files. A missing or invalid report shows both statuses as
`unavailable`. A passing report stays `awaiting_review` until the authorized reviewer accepts.
The registry does not create issues, update their status, post comments, share reports, start
runs, or approve a round. Keep product acceptance and issue lifecycle decisions separate.

## Diagnose a failed native lookup

Set `"diagnostics": true` inside `taskLinks` in the private configuration for an operator-only
`link-run` session. On a failed Gateway lookup, stderr keeps the original error on line one
and adds one JSON line with `category`, monotonic `elapsedMs` and a fresh random UUID `id`.
Keep stderr private. Success, scope checks and other commands produce no diagnostic.
Remove the setting or set it to false to restore single-line errors. No registry migration
or relinking is needed.

The first applicable failure wins.

1. Process error codes ETIMEDOUT and ENOBUFS map to `timeout` and `overflow`. Other process
   errors map to `spawn_error`. A parseable prefix cannot override a process error.
2. A terminating signal maps to `signal`, then an unsuccessful exit to `nonzero_exit`.
   The CLI never infers timeouts from stderr or elapsed time.
3. Only a successful process reaches stdout validation. Invalid UTF-8 or NUL maps to
   `binary`, then a failed JSON read to `invalid_json`. Gateway stderr is discarded.

## Trace a recorded round

```sh
node scripts/task-links.mjs trace --config "$PRIVATE_TRACKING_CONFIG" --task "$TASK_ID" \
  --report "$REPORT_ID" --round 3
```

Use the exact report ID and a positive decimal round. The command opens the existing registry
read-only. It checks the Task and issue pair, filters by the current owner and requester scope
before reading reports, and reloads the private configuration before output. Missing and hidden
links both return `task_links_round_not_visible` in an existing registry.

- `evidenceValid: true` means the recorded packet matches its linked digest and pair, and any
  stored review passed the acceptance reader's checks. It does not re-execute checks or inspect
  evidence files. Read `executionStatus` and `reviewStatus` separately.
- `run` contains only the explicitly linked native task ID, run ID, runtime and historical
  `statusAtLink`. With valid evidence, `run: null` means the round was attached without a run.
- If verification fails, `evidenceValid` is false, both statuses are `unavailable`, and `run`
  is null. Never infer a run from timestamps or another round.
- `history` shows the visible entries among the ten preceding links for this Task and report,
  newest round first. Each round is checked independently. Feedback text and paths stay private.

## Verify locally

```sh
node --test tests/task-links.test.mjs
```

The fixtures exercise scoped native responses, multiple sessions, restart, immutable pair
conflicts, concurrent duplicate links, private permissions, and reports with real local signed
return and acceptance receipts.

With the pinned Gateway built, run the opt-in integration from the repository root.

```sh
REIN_RUN_NATIVE_TASK_LINKS=1 node --test tests/task-links-native.test.mjs
```

This test starts an isolated loopback OpenClaw Gateway and a deterministic loopback model. It
executes two native Agent turns in distinct sessions, restarts the Gateway between turns, and
attaches both completed task/run references to a single Task through the public `tasks.get` method.
The test confirms that attachment creates no additional native runs and links the follow-up's
returned output as a private acceptance round awaiting review. It uses synthetic issue references
and makes no chat deliveries or external issue changes.

## Record a review on the original Linear issue / 在原单记录验收

Use the separate operator command only for a fresh, authorized case. It requires Nori's own
tracking accounts, the verified original pair, a shared private registry and a report assigned
to an independent reviewer. No chat message or Slack role is a review receipt. Keep Slack event
IDs and the mapping to the authenticated reviewer private. Do not pass the tracking file or
credentials to a chat tool. The command never sends Slack messages, runs a fix, edits status,
writes GitHub or grants access.

仅在新授权案例中使用独立操作员命令。核对 Nori 自有跟踪账号、原单配对、共享私有登记库和独立验收人。
Slack 消息与角色不能代替验收回执。事件编号和验收人身份对应关系仅私下保留。禁止向聊天工具传入配置和凭据。
此命令不发送 Slack 消息、不执行修复、不修改状态、不写 GitHub，也不授予权限。

1. Confirm the original task and both issue IDs. For each passing candidate, link a distinct
   completed native run and the corresponding recorded round **before** collecting the decision.
   Use the [tracking command](task-tracking.md) under separate authorization to place Linear in
   `awaiting_acceptance` (started) with GitHub open. Preserve the same report ID through retests.
2. Put one approval inside `taskLinks.review` in the owner-only tracking file. Change it for
   each step. Approve the exact short public summary for both audiences. The text filter allows
   letters, digits, spaces, commas, Chinese stops and hyphens (2–240 characters). It cannot
   detect private meaning. Never paste a receipt, report link, raw feedback or private fix reference.
3. Inspect first. Only use `--apply` to append this approved summary. Confirm `comment=verified`
   by readback before the next step. Offer the packet privately using the
   [review guide](../verification/nori-acceptance.md). Check that the designated reviewer can read
   the selected material and an unrelated account cannot. Ingest the authentic receipt.
4. Use `returned` with the approved reason. After a verified return, move to `in_progress` if
   authorized. Fix the product, prepare the rerun with the change reference, collect affected
   evidence and check reused items. Repeat steps 1–3 with the new round and summarize the fix
   and retest in `awaiting_review`. For `accepted`, summarize the actual final feedback.
5. Only after verified acceptance and separate lifecycle authorization, use tracking to set
   `done` from Linear. Recheck without `--apply`. Only `projection=completed` confirms both
   Linear completion and GitHub closed as completed. Preserve the tracker receipt privately.
   An open issue, cancellation or delayed sync cannot establish completion.

```json
{"task":"fixture-task","reportId":"00000000-0000-4000-8000-000000000009","round":1,
 "stage":"awaiting_review","publicApproved":true,"summary":"Export sample ready"}
```

```sh
node scripts/task-review.mjs --config "$PRIVATE_TRACKING_CONFIG" --task "$TASK_ID"
node scripts/task-review.mjs --config "$PRIVATE_TRACKING_CONFIG" --task "$TASK_ID" --apply
```

1. 核实原任务与双端编号。每轮通过后，在收取决定前关联不同的已完成原生运行与本轮报告。另获授权后用跟踪命令将 Linear 设为待验收，GitHub 保持开放。沿用原报告编号。
2. 在仅所有者可读的配置中逐步更新 `taskLinks.review`。每次只填写两端都允许公开的短摘要。字符检查不能判断内容是否私密。不得粘贴回执、报告链接、原始意见或私有修复引用。
3. 先只读检查，再用 `--apply` 追加。回读确认后再继续。按验收指南私下交接，核实指定验收人能读、无关账号不能读，导入真实回执。
4. 用 `returned` 记录获准公开的退回原因。获准后转回处理中，修复并记录修改引用，仅复测受影响项，核对沿用证据。新轮次重复前三步，送审摘要写明修复和复测结果。用 `accepted` 记录实际接受反馈。
5. 确认接受且获准更新状态后，从 Linear 设为完成。只读复查 `projection=completed`，私存状态回执。GitHub 仍开放、取消或同步延迟均不算完成。

Exit 2 means missing confirmation or a pending projection. Exit 1 means a failed precondition or
lookup. After any uncertainty, inspect the original comment and private claim. A repeat never
resends a claimed step. Resolve edits, missing claims, multiple issue attachments, more than 100
comments or attachments, or more than ten rounds manually. An edit after the last read may race
the append. Preserve both facts. To disable, remove `taskLinks.review` and keep the database.

退出码 2 表示评论或状态未确认，1 表示前提或查询失败。结果不明时核对原评论与私有占位，重复执行不重发已占位步骤。
遇到编辑冲突、占位缺失、多条工单关联、评论或附件超过百条、超过十轮时人工核对。最后一次读取后的并发编辑仍可能发生，保留双方事实。
移除 `taskLinks.review` 即可停用，保留原库。
