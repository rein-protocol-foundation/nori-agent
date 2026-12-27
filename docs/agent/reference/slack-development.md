# Private Slack development and native automation

Ordinary work from a configured trusted private Slack channel requires current Slack membership,
not a Foundation Contributor or Director role. Business tools keep their own backend role checks.
The optional [trusted Slack ACP controller](director-acp.md) keeps bounded harness delegation,
status, cancellation, progress and results.

Router no longer blocks every development-agent run or tool call when no live Slack sender is
present. OpenClaw owns native Cron, child and memory execution admission and capability inheritance.
Rein continues to enforce Provider eligibility, billing, quota and scoped usage limits. Background
runs use the effective native agent default or job override; Jev does not reselect their model.
Each non-scoped fallback candidate must be eligible and follow the configured fallback order.
Scoped native candidates are checked before credential lookup/network; ordinary user fallback is retained.
`nativeAgentRoutes` is an optional eligibility list, not a Cron model selector. Coding Plan and administrator-only routes remain excluded. A full-subscription development-tag
route requires explicit `nativeAgentRoutes` eligibility for the Agent; omission does not widen access.

## Repository work and pull requests

Main uses host tools (`exec`, `read`, `write`, `edit`, `apply_patch`, `process`) directly for quick
reads and operational checks. Repository changes, pull requests and investigations across many
files, logs or commands go to the development Codex ACP harness by default. This is guidance in the
development prompt, the trusted Slack template and the workspace skills, not a tool refusal: the host
does not block repository commands in this channel. The reason is cost. The main session is shared
by the whole Slack thread, and each tool call resends its full context. On December 9, 2026 a
member-update request that main ran itself made 35 tool calls, grew the prompt from 36k to 126k
tokens and used 2.85M tokens in about two minutes before the upstream limit stopped it.

Main dispatches, follows up and reports. It begins a continuation with the goal, criteria and
`runtime="acp"`, delegates, and spawns `codex-development` with the returned `spawnTask`. It
tells the requester the task was accepted and answers status questions from `rein_task` or
`rein_continuation` status without redoing the child's work. When the child finishes, main replies
in the originating thread with the pull request link, checks and blockers. The host omits
`streamTo` for the development Codex, so intermediate progress does not wake main; the completion
still does. Repeated cooldown notices from independent wakes are tracked in #412.

### When Main and the worker receive instructions

| Stage | What the host supplies |
| --- | --- |
| Before admission | The task loop describes the ACP route, named executor, required declarations, permission limits, receipt uncertainty, cancellation and responsibility for the original reply. It loads no Flow from message text. |
| Managed development launch | An authorized ACP `delegate` returns `launchInstructions` alongside the short `spawnTask`. Choose the requested harness. The dedicated Codex omits progress streaming. Claude Code, when configured, uses the ordinary cwd and parent stream. An example grants no authority. |
| Worker | The stored assignment carries checkout and authentication preflight, the review path and any declared PR or file requirements. Apply Codex checkout instructions only to Codex. The host expands the reference at canonical launch. |
| Settlement | Inspect `status` with the Flow ID. A current development review carries `reviewInstructions` for the assigned file and applicable delivery evidence. Check `failureAnalysis` before deciding whether to continue. Only a ready Flow with known effects permits a supplement. |
| Direct launch without continuation | There is no intermediate result. Main keeps the direct harness ID and passes the checkout constraint in the task. The host supplies fixed launch arguments. Use `rein_task` for controls. |

Keep the accepted run and session receipt if tracking lags. Missing links and uncertain outcomes
never justify a second launch. A changed task waits for confirmed cancellation and settlement.
Progress announcements leave review to the owner. Preserve partial results and uncertain actions
even when the attempt failed or its scope was cancelled.

### Main-session compaction

Native compaction is on by default. It triggers when measured context reaches
`min(contextTokens - reserve, 0.75 × contextTokens)`. The reserve is at least 20,000 tokens and at
most a quarter of the cap. OpenClaw 2026.11.13 has no per-agent or per-session context cap: per-agent
`compaction` accepts only `maxSummaryChars`, and the other compaction keys live in
`agents.defaults.compaction` for every agent. The only cap is `contextTokens` on a model entry.
`rein-router` owns those entries: its host policy `contextTokens` (#282, live value 200,000) is
written to every generated `rein-magpie` model when the catalog is synchronized, so a hand edit of
one entry does not persist. At 200,000 main compacts at about 150,000 tokens; the December 9 session
stopped at 126k, before that point.

Agent `main` serves Slack, Feishu and iMessage, and `nori-community` and `director-control` use the
same router models. Lowering the router cap therefore affects every channel. The narrowest option
is a router change that gives the development scope its own route model entry with a smaller
`contextTokens`, for example 65,536, which compacts at about 49,000 tokens. That needs a
`rein-router` change and is not part of #413. Delegation is the primary fix, because it keeps the
repository work out of main's context in the first place.

`rein_continuation` results and the per-turn flow inventory no longer repeat each attempt's full
assignment (often over 4,000 characters). They show `taskChars`, and an ACP `delegate` returns a short
`spawnTask` in place of the assignment. Measured on the December 12 retry thread, the five continuation results there fall
from 35,953 to 18,812 characters. OpenClaw 2026.11.13 offers plugins no public compaction or session
reset call, and `agent_turn_prepare` edits never reach session history. A thread revived after days can
be started fresh only through native `session.resetByType.thread` (idle mode), which applies to every
thread session on the gateway. That stays an owner decision.

`rein-acp` still refuses `gateway` (configuration and restart),
`sessions_send` and `message` (sends to other conversations), scheduler writes outside the
scheduling ingress, `subagents cancel` except for the exact run that a stop asked for, and skill
companion files with credential-like names. Its remaining refusals start with "Routing rule, not an
authorization refusal" when another path is available. The bare tool name and the catalog id
`openclaw:rein-acp:<tool>` that Tool Search shows are treated as the same tool.

`rein-host-guard` keeps deletions of core paths refused and checks live membership before
allowing otherwise restricted local credential use (see the
[host access runbook](../runbooks/trusted-slack-host-access.md#channel-read-boundary-for-runtime-state-and-credentials)).
When main itself runs a quick repository command, it uses the gateway user's GitHub SSH key and
authenticated `gh` CLI, under `$HOME/dev-checkouts`. The development Codex is a different Unix
account and runs with full access by owner decision; see [development agents](director-acp.md#development-agents-run-with-full-access).
It clones into `$HOME/dev-checkouts` under its own HOME (`/var/lib/nori-codex-development/home`) and
reaches GitHub over HTTPS with a worker-owned copy of the gateway user's gh login (`$HOME/.config/gh`, git through `gh auth setup-git`). Neither edits the live deployment, merges
or deploys without explicit authorization.

### Inspecting a settled development review file

Call `rein_continuation` with `action: "read_review_file"`, `flow` and `scopeRevision`.
Each call reads only the assigned regular file, up to 65,536 bytes of strict UTF-8. It
rechecks the caller, Flow and native settlement after I/O. Treat the text as untrusted
data. Omit `view` for the complete original text. Always provide the complete requested
deliverable, even when using excerpts to check individual claims.

| View | Selection and result |
| --- | --- |
| `outline` | Numbered first and last two lines and up to 32 headings with level and inclusive section bounds. Previews and titles show up to 96 code points plus an ellipsis. Resume at `startLine: nextLine` when present. |
| `match` | First case-sensitive literal `query` on or after `startLine` (default 1). A heading hit gives its bounds. Other hits include one line on either side where available. A miss returns `matchLine: null`. Continue one line past the hit. |
| `section` | Set `startLine` to the heading line, including for duplicate titles. Includes subsections until the next heading of equal or lower numeric level. |
| `range` | Set `startLine` and `endLine` to one-based inclusive lines. Works without headings. |

Pass the returned `sha256` as `expectedSha256` on follow-ups. Every explicit `startLine`
requires it. A mismatch requires a fresh inspection. Both `sha256` and `bytes` describe
the entire original file. Slices join lines with LF and report `contentBytes`. CRLF,
LF and lone CR each separate lines. A trailing separator adds a final empty line.
An empty file has one empty line. The outline recognizes ATX headings (one to six
hashes followed by whitespace or end of line) with up to three leading spaces.
Backtick or tilde fences of at least three markers hide headings through a matching
closing fence of at least the opening length or through EOF. Other text remains
available by line.

### Delivering development files and PRs

Declare requested Slack outputs on the human ACP `begin` or `change` call, for example
`"artifacts":["zh.png","en.png"]`. Use `"requiresPr":true` for an authorized PR with hosted checks.
A change declares the new scope afresh. Omit both fields for ordinary text-only work.
The host derives a separate directory from the owner, flow, scope and attempt. The worker writes
regular files under that directory in its configured workspace with gateway group access. Leave home
permissions alone. The controller accepts up to eight distinct basenames of at most 20 MiB each.
Keep working files, secrets and intermediate drafts out of the declared set.

After settlement, read the review file. Use `deliver_artifacts` with the flow and scopeRevision.
The gateway reads with the bounded OpenClaw file API, checks common signatures, records bytes and
SHA-256, and stages Slack uploads. It persists Slack file IDs before sharing in the original thread.
A lookup matches the workspace, bot, channel, thread and file ID before recording each receipt.
A lost acknowledgement or partial result permits history reconciliation only. Call the same action
again to reconcile. A definite refusal leaves the file pending. Fix the cause before retrying.
If a file is unreadable, use a bounded supplement to stage the missing output. Never post a second
copy via MEDIA. A blocked review lists per-file status separately from the text report receipt.

For PR work the worker checks its own environment, updates the same PR and saves the assigned
`gh pr view` snapshot after checks settle. Parent review supplies the PR URL, full head SHA,
mergeability and hosted check status. A missing, inconsistent, conflicting or empty snapshot
cannot establish completion. Check the live head again before any authorized merge. A snapshot
is worker evidence at capture time. It cannot establish deployment or live acceptance.
The managed review owns the final answer. The direct child announcement is suppressed for these
flows. Existing ordinary replies and the native Slack attachment path remain available elsewhere.

### When a development Codex run fails

The settled-run wake asks main to analyze the failure, and `rein_continuation status` adds a
`failureAnalysis` (`environment` or `task`, with signals) for the latest settled ACP attempt, read from
its native status and the child's own report.

- **Task-level cause** (unclear requirements, conflicts, failing tests): main reports the cause in the
  original thread, reviews `outcome=continue` with corrected gaps and delegates one corrected assignment.
- **Environment cause** (authentication, network, permissions, missing directories): main reviews
  `outcome=blocked` and its `finalReply` gives the cause and the exact administrator fix. The review
  refuses `complete` and `continue` for such an attempt, so main can neither retry it blindly nor
  record its own takeover as the child's completion.

Main does not take over the repository work. A background wake in a development thread session
(ACP settlement, process exit, recovery hint) may use at most `developmentTurns.wakeHostToolCalls`
host tool calls (default 2; 0 turns the cap off), separate from the per-request
`hostToolCalls` budget.

A run in a development thread that pushed, opened or changed a pull request or issue, published or
deployed, or woke for a Codex child that opened a pull request, must not end silently. When such a
run ends with `NO_REPLY` and no continuation terminal report was submitted in it, rein-acp posts a
fixed notice with the detected actions and links in the thread through the host Slack adapter.

## Persistent agent creation

### Approval in the designated Slack channel

Keep `create_agent` off for the pilot pending support for verifying where the decision was made.
The [pinned hook contract](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/docs/plugins/hooks/tool-policy.md)
freezes the selected parameters and gives `onResolution` only the decision. Nori rechecks the
requester's membership, owner status, workspace and channel, and consumes the pending call once.
Neither the request location nor the prompt's delivery target establishes the Slack workspace and
channel where a currently authorized reviewer approved the action. A turn deadline also cannot
establish the approval's expiry.

**Proposed SDK extension.** Let a tool require approval in a designated Slack workspace and channel
through the existing native prompt. Before executing that call, the host should verify the actual
decision location and recheck the reviewer's authority for this action. Atomically consume an
unexpired, unrevoked one-time decision bound to the plugin, invocation and frozen arguments.
Block the opted-in call if any check is unavailable or fails. Return a host-issued reference for
correlating the decision with the execution result. Other tools keep their existing approval policy.

### Existing native setup

On the shared gateway, set `plugins.entries.rein-acp.config.agentCreationChannelId` to the private development channel ID already in `additionalChannelIds` for the task loop. The requester must be a current member and an individual `slack:<user ID>` in `commands.ownerAllowFrom`. Removing the channel setting disables this action.

Configure an OpenClaw plugin approval surface for the gateway owner. For example, to forward plugin prompts for the parent to the originating session, use `approvals.plugin: { enabled: true, mode: "session", agentFilter: ["main"] }`. The gateway applies its native approval rules. See [OpenClaw plugin approval forwarding](../../../vendor/openclaw/docs/tools/exec-approvals-advanced.md#plugin-approval-forwarding).

In a development thread, ask Nori to create a persistent OpenClaw agent with a particular ID. The parent calls `rein_task` with `{"action":"create_agent","agentId":"cmo"}`. Review the generated workspace and state paths in the approval prompt. After a one-time approval, Nori creates an unbound agent with the gateway defaults and verifies its ID and paths in the native inventory. A repeated request reports an existing ID. A directory collision blocks creation. Installing skills or binding a channel requires a separate operation.

## Self-status (#380)

In a development channel the parent may not use `exec`, `read` or other host tools; it delegates execution
to the `nori-development` sandbox. That sandbox runs as a separate Unix user and cannot read Nori's own
receipts or runtime state. A request like "how many tokens did you use yesterday" was therefore
unanswerable: on 2026-12-01 one such request sent a subagent searching the host until the run budget
stopped it at 4M tokens. `rein_self_status` answers these questions from fixed sources inside the gateway.

| Action | Returns | Source |
| --- | --- | --- |
| `usage_summary` | Per local day: calls, failed calls, input, cache read, cache write, output and prompt tokens, plus the top models. No dates means yesterday; one date means that day; at most 31 days. | The Magpie usage ledger, counted the way the daily receipt counts gateway rows (reported, log and rejected rows excluded; `auto` labelled by the served model). Only aggregates: no session, caller-key or response identifiers. The newest 32 MiB is read; an older range is marked `coverage: partial`. The daily receipt also adds direct-provider and ACP usage. |
| `receipt_status` | Whether the daily usage receipt for a date (default yesterday) was recorded and sent, and whether its image exists. An unreadable state directory is reported as unknown, never as "no receipt". For a gateway owner, also the receipt job's latest run and latest failure reasons. To allow an owner to request the original image in a specific private development channel, set the optional `selfStatus.receiptReplyChannelId` to that channel. The delivery hook checks the current owner, membership, account, request and thread before attaching the recorded PNG. The tool result carries no local image path. A Slack file ID identifies the original upload. A timestamp identifies a message. Neither confirms a new delivery. Never regenerates a receipt. | Receipt state files; the native cron run ledger, read-only, as `rein_task cron_diagnosis` reads it. |
| `self_overview` | Top-level workspace entries, installed skill names with their one-line descriptions, and the agent's operator jobs with schedule and last/next run. `skillsTruncated: true` marks an incomplete inventory, including an unavailable root. | The workspace and skill roots; the native cron store, read-only. |
| `skill_page` (opt-in) | Skill names and brief descriptions in configured root order, then by relative name. The zero-based `source` distinguishes identical names. The corresponding `sources` entry is `available`, `empty` or `unavailable`. | Configured skill roots only. |

Configure it in `plugins.entries.rein-acp.config.selfStatus`, and allow the optional tool for the channel
agent with `agents.entries.main.tools.alsoAllow: ["rein_self_status"]`:

```json
"selfStatus": {
  "usageLedger": "/home/ubuntu/rein-agent/runtime/magpie/config/magpie/usage.jsonl",
  "receiptStateDir": "/home/ubuntu/rein-agent/runtime/daily-agent-receipt/state",
  "receiptMediaDir": "/home/ubuntu/rein-agent/runtime/openclaw/media/daily-agent-receipt",
  "receiptJob": "nori-daily-agent-receipt",
  "workspaceDir": "/home/ubuntu/rein-agent/workspace",
  "skillsDirs": ["/home/ubuntu/rein-agent/workspace/skills", "/home/ubuntu/rein-agent/runtime/openclaw/skills"],
  "timeZone": "America/Los_Angeles"
}
```

Set `selfStatus.skillPaging` to `true` to enable browsing. Start with `{"action":"skill_page"}`, including
after a partial overview. Pass each `nextCursor` as `cursor` until it is null. Optional `limit` (1–60)
and `maxChars` (1,024–12,000) bound rows and serialized JSON. If the first description cannot fit,
the name is returned with a null description. An unavailable source may still need a fresh read.
The owner bit is required in the main session. In Slack each page rechecks the admitted requester,
delivery channel, live configuration and private membership before reading and before returning.
A cursor belongs to one requester and session and expires after ten minutes. Restart from page one
after a changed inventory, eviction (256 handles per instance), restart or configuration change.
Removing the switch or setting it to false restores the three-action schema. No cursor is persisted.

**Security boundary.**
- **Who can use it.** The tool exists only for the channel agent, and only in a development channel's sessions (the channel and its threads) or the agent's owner main session (`agent:main:main`). It is invisible elsewhere, including look-alike channel IDs and subagents. Each call asserts, through the host, that its invocation is still current before and after reading.
- **No paths.** Every source is a configured absolute path. The tool takes no path argument and never reads credential files, `openclaw.json`, session databases or transcripts.
- **What it lists.** Workspace listings skip dotfiles and credential-like names (`.env*`, `SECRETs.md`, `*.key`, `*.pem`, `openclaw*.json*`, `*.sqlite*` and similar). Skill files contribute only their frontmatter description, capped at 200 characters.
- **Cron.** Only the agent's operator jobs, never thread- or user-owned ones. Name, schedule and run state only; never the payload, command, delivery target or error text.
- **Receipt image.** Reported only when it lies under `receiptMediaDir` after resolving symlinks.
- **Failure reasons.** The receipt job's run details go only to a requester the host marks as owner (`senderIsOwner`) who is also listed individually in `commands.ownerAllowFrom` as `slack:<user ID>`; other members of the configured diagnostics channel are directed to `rein_task cron_diagnosis`, which verifies private membership. Elsewhere the summary returns `owner_only`.
- **Bounded reads.** The ledger, receipt state files and `SKILL.md` heads are read with size limits, and a symlink at the final path is not followed. A skill directory linked from outside the skill roots is listed by name only.
- **Output.** Capped at 12,000 characters by shortening lists. Each call is audited natively and logged with its action and size only.

**Development-channel permission principle (owner, 2026-12-01).** The development channel's goal is for
Nori to iterate on its own harness (RSI), so its agent gets the access it needs. When a permission question
comes up there, the default is to allow. Since December 21, 2026, a current private-channel
member can ask main to use credentials locally. This does not extend to unattended work,
credential disclosure, protected deletions or other agents. Keep job payload secrets private.

Following that principle, the development-session tool policy admits, besides task control:
- **Self-status and catalogs:** `rein_self_status`, `tool_search` and `skills_search`.
- **`skills_read`:** whole skills. Host-guard read protection is exempt in this channel, so this policy is the credential boundary for companion files (`relativePath`): a path is refused if any segment starts with a dot, or mentions a credential anywhere in its name. That covers `secret`, `credential`, `token`, `api_key`, `service_account`, `client_secret`, `oauth`, `auth.json`, `netrc`, `npmrc`, `htpasswd`, `*.pem`/`*.key`/`*.env` and their backup copies. A few harmless names are refused too (for example `tokenizer-notes.md`). OpenClaw itself keeps the read inside the skill directory and rejects symlinks and hardlinks.
- **Native `automations`/`cron` with `list` or `status`:** both run before the scheduling ingress.
  - **Parameters:** only their native parameters (`includeDisabled`, `limit`, `offset`, `agentId`). Gateway overrides would change the caller's identity, or, against an old gateway, fall back to the full listing.
  - **What the list contains:** Gateway-wide jobs, including other owners' jobs, in OpenClaw's compact form. Name, owner (its session key includes channel and thread IDs), schedule and run state.
  - **Never included:** a payload, command, message, environment or delivery target. Event-triggered jobs omit even their schedule.
  - **Free text that does appear:** a job's last recorded result summary (`lastMeaningfulResult`, up to 2,000 characters written by that job's agent), its last run error, and delivery error text. For a command job the run error is a fixed phrase (`command exited with code N`, or a spawn failure such as `spawn <program> ENOENT`), never command output or arguments.
  - **`status`** returns the scheduler state, job count and next wake, including the scheduler store path.
  - **Both cron ingresses admit them.** rein-slack-scheduling runs its own cron ingress (`packages/slack-trust/cron-ingress.mjs`). In the live setup, `main` in the development channel matches only the `*` workspace entry, and the channel has the `nori-development` worker. So that ingress used to keep even `list`/`status` to the thread's own jobs. It now admits them, with native parameters only, for a current member of a channel that has a development worker. For this read the channel must be private, even where public scheduling is enabled: if the channel became public, the read would stop. The ingress only lifts the thread restriction; OpenClaw decides the list's scope. `get`, `runs` and every control still require a job owned by the thread.
- **Operator jobs.** Any current member of the configured private diagnostics channel can use `rein_task cron_inspect` with exact job names for the live implementation and ten recent completed runs. See [operator diagnosis](slack-scheduler-compatibility.md#read-only-diagnosis-of-operator-jobs).
- **Native `get`/`runs` keep the cron ingress thread rule,** because they return the full job, including its payload.

`exec`, `read` and every other host tool stay with the sandbox. Removing `selfStatus` unregisters the tool.

## Configuration

In Magpie → Dynamic Router, the development access policy applies to complex-development model
selection from current Slack members. Advanced settings list channels as
`accountId/workspaceId/channelId/agentId`. Legacy `admin-complex-coding` alone retains its Foundation
administrator check. Native channel, tools, agent collaboration and Cron settings remain in the
OpenClaw Dashboard/configuration.

Since #264 the configuration has two owners. rein-router keeps `developmentChannels` (the
development route, written by the Console) and `nativeAgentRoutes`; the `rein-slack-scheduling` plugin
owns `trustedSlackChannels` and `scheduleInPublicChannels` and reads `developmentChannels` through
`@rein-protocol/slack-trust/host-config`. Both plugins parse the lists with the same
`@rein-protocol/slack-trust/trusted-channels` parser and run the same host checks. rein-router refuses to
start on its own unsafe development channels; a failure that comes only from the scheduling
configuration stops rein-slack-scheduling, while rein-router stays up and its fail-closed fallbacks refuse
schedule creation and unverified wildcard turns. `trustedSlackChannels` and `scheduleInPublicChannels` live only
in the rein-slack-scheduling entry; the router rejects them since #354, and its fallbacks read the scheduling
entry.

Example rein-router fragment (synthetic identifiers):

```json
{
  "developmentChannels": [{
    "accountId": "default", "workspaceId": "TWORK001", "channelId": "CDEVEL01",
    "agentId": "nori-development", "botTokenEnvVar": "SLACK_BOT_TOKEN"
  }],
  "nativeAgentRoutes": { "nori-development": ["openai-general"] }
}
```

Example rein-slack-scheduling entry config:

```json
{
  "enabled": true,
  "trustedSlackChannels": [{
    "accountId": "default", "workspaceId": "TWORK001", "channelId": "CDEVEL01",
    "agentId": "nori-development", "botTokenEnvVar": "SLACK_BOT_TOKEN"
  }]
}
```

`trustedSlackChannels` defaults to `developmentChannels` when omitted. An explicit empty list
permits no Rein automation creation. It can name an approved ordinary agent, including `main`,
without enabling the sandboxed-development model policy. The approved agent must not also own
public Community Discord ingress. Native public-to-internal spawn/send policy must stay closed;
allowed internal collaboration remains available. Indirect public-to-worker-to-internal paths
and native-normalized target IDs are checked too. Other channels retain their native admission and
routing: they do not acquire this Slack creation permission.

### Console refresh and host policy ownership

Keep `nativeAgentRoutes` in the host's `plugins.entries.rein-router.config` and
`trustedSlackChannels` in `plugins.entries.rein-slack-scheduling.config`, managed through native
Dashboard/configuration. Console settings do not duplicate either policy. Polling, other UI saves and a fresh Console init preserve
explicit host values and validate them against the new compiled routes before publication.

Omitting `trustedSlackChannels` continues to inherit the current `developmentChannels`; saving a
changed/empty development list updates that inheritance. Explicit `trustedSlackChannels: []`
revokes creation and cannot be repopulated from compiler defaults. Explicit `nativeAgentRoutes: {}`
removes explicit route grants, including development-subscription qualification; it does not mean
a blanket denial of otherwise unrestricted default routes. An Agent entry `"main": []` denies that
Agent every native route. Empty containers remain explicit; omission remains omitted.

If a catalog/funding change invalidates a host route qualification, publication returns
`router_host_policy_invalid`, preserves the host/Console configuration and disables the owned
keys. Restore the route or deliberately update the host policy, then retry. Console does not
silently remove the restriction or repair it into another Provider. Automatic UI recommendation
repairs are saved only after successful policy validation/publication. Once validation succeeds,
Console intent is persisted before key/config publication so later activation failures keep the
same intended settings and leave keys disabled. Concurrent host edits retain the existing
compare-before-replace guard.

Automation creation/expansion needs **both** current trusted Slack ingress and native creation
permission. Configure native `commands.ownerAllowFrom`, for example
`["slack:UALICE01", "slack:UBOB0001"]`, only for actual approved creators, plus the native Slack
channel allowlist and exact agent binding. A channel member missing native creation permission is
still refused by OpenClaw. Do not infer ownership from model arguments or set synthetic owner flags.
No Foundation workspace, account binding or role lookup is needed for ordinary development or Cron.
Business tools still require their separately configured backend authority.

The hook covers `automations`, `cron` and compact `tool_call` envelopes, including trimmed actions.
It checks the current host requester for add/update, refuses executor retargeting, and writes a
searchable `[Nori creation v1 workspace=… account=… channel=… user=…]` description line. Native owner
fields are retained. The line supports Dashboard display/search and management; it is not a signed
credential. Description edits preserve an existing line only from the same native owner
agent/account/session. Old ownerless or mismatched records cannot be description-edited through
this adapter; manage them without changing description, or use the native administrator Dashboard.
Declaration convergence retains the original description. Native read/control, exact disable and
self-removal retain native scope. Announce destination and message-tool permission remain distinct.

A development agent still explicitly requires `sandbox.mode: "all"`, a supported sandbox backend,
and `tools.elevated.enabled: false`. Keep production resources outside that environment. See the
[pinned native SSH sandbox documentation](https://github.com/openclaw/openclaw/blob/4a11f89e840b2bb3eedcad2820ab25b8520905b6/docs/gateway/sandboxing/ssh-backend.md).

## Validation

With the repository toolchain on PATH, run:

```sh
node --test tests/router-development.test.mjs tests/sa-ops-cron-ingress.test.mjs
node scripts/probe-sa-ops-authority.mjs
node scripts/verify-sa-ops-cron.mjs
node scripts/verify-director-acp.mjs
node scripts/check.mjs
```

See [#66 evidence and limits](sa-ops-native-authority.md). Local Cron uses the actual pinned
scheduler/store/tools with synthetic transport and loopback inference. It is not real-user Slack,
production, paid Provider or complete memory or broad child-continuation acceptance. The bounded native child spawn,
senderless execution and parent-result path is verified separately in run11. Enabling/disabling the plugin
changes only its extension hooks/provider; native admission and management stay native.

### Scoped task follow-ups

After restart or compaction, use `rein_continuation active` to find work by a
160-code-point goal preview, then `status` with the matching flow. Ask when two
tasks look alike. A preview is stored state, never evidence of a completed action.
Unscoped status retains the full authorized history for explicit requests.
The index includes pending changes, unsettled stops and delivery waits. Terminal
records remain available without injecting their reports into subsequent prompts.
The first native prompt can precede membership admission and gets lookup guidance
only. No changes to compaction settings or retention are needed.

Debug lines starting with `Continuation context` report previous recorded prompt
tokens (null when unavailable), active count and serialized index bytes. Bytes
are not tokens. These figures do not measure the upcoming model request. Verify
in Slack with two concurrent tasks, a changed goal and a restart, then compare
the next prompt and original-thread receipts. Revert the controller and prompt
change together to restore the previous inventory. No data migration.
