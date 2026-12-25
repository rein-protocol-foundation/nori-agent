# Nori product branding

Task: NORI-BRANDING; owner: Codex; reviewed November 14, 2026 (America/Los_Angeles).
Status: project-owned Router and host-guard copy implemented locally; native runtime branding blocked on an upstream extension. No product milestone advancement.

## Product naming boundary

Use **Nori** for user-facing product names, notices, navigation, loading states, buttons,
and runtime protection messages. Use **Nori Router** for the model-routing page.
Keep third-party provider names accurate. Preserve OpenClaw source attribution,
SDK imports, package names, executable/configuration paths, environment variables and
protocol identifiers: these are compatibility contracts, not display copy.
Do not replace strings in user messages, model responses, stored history, or upstream bundles.

Project-owned copy updated: `scripts/router-console.mjs`,
`plugins/rein-router/console/router.js`, `plugins/rein-host-guard/guard.mjs`.
Existing UI and lifecycle verification selectors follow the new names.
These source changes have not been published or deployed; the separately installed
host-guard runtime copy also needs its normal controlled installation.

## Native notice blocker and narrow upstream proposal

The pinned runtime's `extensions/slack/src/monitor/message-handler/prepare.ts`
constructs the allowlist denial directly at lines 330–347 on `4325eea` and calls
`client.chat.postEphemeral`. This happens before normal dispatch. The configured
bot display name only changes the subject; the body still hardcodes OpenClaw and
an upstream documentation URL. Normal `message_sending` hooks do not cover this call.
A persona prompt or a normal reply rewrite therefore cannot fix this notice.

Propose a public, optional runtime presentation configuration, centrally resolved:
`productName`, `administratorLabel`, and `channelAccessHelpUrl` (proposed names,
not currently supported settings). Defaults preserve upstream behavior. Native
system-notice renderers and the native control UI should consume this configuration;
the first integration must cover the early Slack denial, including identity lookup
failure. Nori sets its product name and administrator label without replacing the
native channel, changing authorization, or mutating vendored code.

Intended English denial:

> Nori can’t reply here because this channel isn’t enabled for Nori. Ask a Nori administrator to enable replies in this channel.

A Nori help link can be added once a published support page exists. Do not invent a
live URL or conceal a native error by dropping the notice. Follow-up scope includes
native pairing, approval, permission/error notices, command/status output and native
control UI titles/help. A repository-wide text replacement is not an implementation.

Acceptance: default upstream behavior unchanged; configured Nori identity survives
lookup failure, reload and restart; names are escaped for Slack/HTML; invalid help
URLs are rejected; allowlist and recipient decisions are unchanged; ephemeral,
streaming, normal messages, attachments and actions retain native behavior. Verify
actual notice delivery in an explicitly authorized test channel before declaring
end-to-end branding complete. No upstream submission is made by this task.

## Current Slack reply coverage

Both authenticated user inventory and Nori's bot inventory returned the same 17
non-archived public/private channels, with no pagination remaining; Nori is a member
of all 17. This does not establish visibility into undisclosed private channels.
The existing reply allowlist had 16 entries. The authorized live change adds only
`nori-deployment`, with `enabled: true`, `requireMention: true`, `allowBots: false`.
Existing per-channel user restrictions and settings are preserved. No wildcard
admission of future channels is introduced. Private backup was made alongside the
runtime configuration; no private configuration or credentials are checked in.
Gateway logs confirmed hot reload and Slack Socket Mode reconnection on November 14
at 21:07 PST. This is configuration/transport verification, not a real-user reply test.

## Why documentation PR #84 deployed

`deploy/nori-webhook.py` accepts every merged PR targeting the configured `main`;
it has no changed-path filter. CI's path-based selection does not filter deployment.
Ordinary README/docs changes generally do not require restarting services, but
runtime-loaded workspace policies and skills may be Markdown and do need delivery.
A future deployment optimization should compare the complete deployed-to-target
revision range and skip only positively classified non-runtime documentation;
unknown paths fail toward deployment. No deployment policy change is made here.

## Heartbeats and task updates, November 19, 2026

The first-alert administrator tip is appended by `src/infra/heartbeat-dispatch.ts`
only on an implicit delivery route. Nori's local initializer and community gateway
configuration builders explicitly select the same default owner route. For an
existing installation with an unset target, the corresponding configuration delta
is `agents.defaults.heartbeat.target = "owner"`. Preserve explicit channel and agent
overrides. Reverting this delta restores the implicit first-alert behavior.

_Update 2026-12-01 (OpenClaw 2026.11.13):_ heartbeat configuration is retired. An unset or
`"owner"` target is the default owner delivery route for the migrated automation
(`vendor/openclaw/src/commands/doctor-heartbeat-session-target.ts`), so the builders no longer
write `agents.defaults.heartbeat`; `openclaw doctor --fix` migrates any existing block.

The November 19 task registry formatted a parent-review event in
`src/tasks/task-executor-policy.ts`. In `src/tasks/task-registry-delivery.ts` a
threaded ACP success could go straight to sendMessage, independently of a model turn.
The public message_sending hook receives text, target and transport context. It
does not receive the task notification's idempotency key or a trusted notice kind.
Matching English text would also rewrite a member's verbatim quotation.

Extend the public presentation proposal above with a typed direct-task notice
renderer at the registry's direct-send boundary. Supply the event kind, display
title, detail and locale. Keep parent-session events, task records, routing,
deduplication and delivery receipts native. For a Chinese thread, an ACP success
awaiting review should read “任务结果已返回，Nori 将核对是否符合你的要求。”
Render blocked, timeout, cancellation and failure as distinct states and preserve
actionable details. Until this interface is available, the direct notice remains
upstream English. Model-authored progress and review replies use Nori's workspace
and task instructions.

## Direct notices on OpenClaw 2026.11.13, December 25, 2026

The task registry described above [was removed](task-continuation.md#native-runcontrol-without-native-tasks).
On the [current direct completion path](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/subagents/announce/subagent-announce-completion-delivery.ts#L281-L289),
`failed_notice` uses the [unbranded missing-reply notice](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/src/agents/reply-completion.ts#L44)
and can call `sendMessage` directly. The [early Slack refusal](https://github.com/openclaw/openclaw/blob/4325eea797d92cc7782964e0c4a6f1c48a9b0ab0/extensions/slack/src/monitor/message-handler/prepare.ts#L330-L347)
still names OpenClaw in its body. Neither upstream path is changed here.

Nori now identifies itself in the task and Director membership refusals at dispatch
and admission, capacity and long-conversation notices, missed-message prompts and
interrupted development reports. The operations plugin also names Nori in all five
recognized compaction refusals in both languages. These changes affect fixed copy
only. Keep the owner-specified stop response, tool denials and backend details intact.
Real-channel acceptance still needs redacted recipient-side evidence of a fresh
refusal and a direct task notice, including the displayed name, body and delivery.

## Additional chat surfaces, November 20, 2026

With `rein-operations` active, the public `reply_payload_sending` hook renders
recognized host status and error payloads using Nori copy. Coverage includes new
and reset conversations, task-session reset, five compaction refusals, failed
original-channel delivery, storage exhaustion, unavailable credentials, missing
OpenAI key, generic processing failure and the seven ACP error/recovery envelopes
in the pinned runtime. The task backend's detail is preserved. An ordinary reply
can still quote the original wording. Unknown messages pass through, including
errors with a new recovery hint. The formatter only changes the text field.

These short notices default to Chinese. Set `NORI_CHAT_NOTICE_LANGUAGE=en` on
the gateway process for English notices. This deployment setting does not infer
language from conversation history. Native direct-send paths that bypass this
hook still use their own renderers.

Community gateway builders now set Nori's voice instructions for configured
Discord realtime voice accounts that lack custom instructions. Existing voice
enablement and explicit instructions are preserved. The ACP plugin and the
Router plugin/model selector now use consistent display names.

### Native surfaces still requiring an upstream presentation interface

Paths below are relative to the pinned upstream source. These are source findings.
Actual visibility depends on the enabled channel features and the delivery path.

| Surface | Producer |
| --- | --- |
| Slack Home heading and start instructions | `extensions/slack/src/monitor/events/home.ts` calls `views.publish` |
| Slack progress card button and stream link | `extensions/slack/src/progress-blocks.ts` builds “Open in OpenClaw” in both formats |
| Slack and Discord system-change approval cards | Each channel's `src/approval-handler.runtime.ts` builds the approval label and prompt |
| Slack channel refusal and DM pairing challenge | Slack `monitor/message-handler/prepare.ts`; core `src/pairing/pairing-messages.ts` |
| Discord thread webhook identity, offline activity and runtime picker | Discord `src/monitor/thread-bindings.discord-api.ts`, `src/activities/shell.ts`, `src/monitor/native-command-model-picker-interaction.ts` |
| Status header, restart receipt and allowlist diagnostics | `src/status/status-message.ts` and `src/auto-reply/reply/commands-{session,allowlist}.ts` |
| Workspace recovery, no-visible-reply fallback and CLI timeout | `src/auto-reply/reply/get-reply.ts`, `dispatch-from-config.payloads.ts` and `src/agents/failover/user-copy.ts` |
| Direct task failure fallback (2026.11.13) | `src/agents/subagents/announce/subagent-announce-completion-delivery.ts` and `src/agents/reply-completion.ts` |
| Discord voice ingress prompt outside the configured realtime speaker | `extensions/discord/src/voice/prompt.ts` |

Extend the presentation proposal at these producers, including the native card
and plain-text representations. Keep the same recipients, permission checks,
approval action IDs, links, diagnostic references and delivery outcomes.

On November 20, a read-only OCI check found that the main agent was configured
to use the top-level workspace. Both IDENTITY.md and SOUL.md in that directory
and in workspace/main matched the deployed Git revision. This branding change
leaves all four files at their existing revision. The installed preservation
list does not cover the three persona files initially edited in this PR.
