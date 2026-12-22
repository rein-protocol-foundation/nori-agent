# Plugin inventory

The Dec 13 OCI Slack profile had all 15 current entries enabled. An enabled entry can still have disabled subfeatures. Essential means the outcome must survive cutover. Optional means product scope could be reduced only by an explicit decision. Complexity reflects state, side effects and authority boundaries. The registration appendix below is part of each record. Test names are stems under `tests/*.test.mjs`, indicative coverage, not claims that every suite ran. A hazard is a test obligation unless linked to an incident in [failure analysis](failure-analysis.md).

|Plugin (rein- prefix)|Priority / complexity|What it does, collaborators and durable state|Test examples and principal hazard|
|---|---|---|---|
|acp|Essential / very high|Director or task loop. Owner-bound spawn/status/control, continuation revisions, deadline, review, bounded supplements, summaries, deletion tombstones, cron inspection, optional roster creation. Slack trust, router, presentation, CMO. SQLite flows/spawns, retained copies, files, thread receipts. Subscribes to onAgentEvent, starts rein-task-return-investigations, wakes owners through runtime.system.|slack-task-loop, task-continuation, codex-failure-handling, artifact-handoff. Lost settlement, duplicate post, stale authority or clean exit without work.|
|cmo|Essential / very high|Editorial research, drafts, delegate/supervise, scheduled jobs and contributor attribution. Uses sandbox workspace authority, native children, web search, Slack APIs, ACP investigation registry and model events. SQLite plus cron bindings. rein-cmo-thread-returns service and onAgentEvent settlement.|cmo-runtime, cmo-store, cmo-return-investigation. Credit loss, sandbox search refusal, missing returned drafts.|
|cron-alert-format|Optional / low|Changes native automation incident text only for designated Slack destination. Host owns incident state and delivery.|cron-alert-format. Wording drift bypasses formatting.|
|host-guard|Essential / medium|Blocks accidental deletion and scoped protected reads, including indirect commands. Configured paths plus host logs consumed by deploy/nori-cron-monitor.py. No business DB.|host-guard, host-guard-read. Nested dispatch or cwd mismatch. This guard cannot constrain an external UID.|
|lark-workspace|Essential for Lark / medium|Internal group and sender check, tenant-token API requests to Base, Sheets, calendar and tasks. Also gates native feishu_doc/chat/wiki/drive and eight bitable operations, including compact dispatch. Remote documents and grants.|lark-workspace, lark-development. Wrong group, expired token or widened native access.|
|member-introductions|Essential for community / medium|Self-only Discord and linked identity reads, Discord account API, onboarding store via scripts/discord-onboarding-store.mjs, operations Foundation config. No separate profile copy.|member-introductions, linked-member-introductions. Stale link or other person's profile.|
|operations|Essential / very high|Profile-specific community, membership, binding, governance, proposal and poll tools. Foundation adapter and current role checks, per-run proof, reply guards for collection, vote and poll, localized chat notices. Remote records plus rehearsal JSON ledger with locks and receipts. Simulations optional.|governance-write-tools, backend-runtime, vote-reply-guard. Replay, wrong audience, unverified claims or duplicate write.|
|partnership|Optional pilot / high|Slack interactive handler, /partnership and tool, current membership, test mail, Lobster run/resume. JSON drafts and digest-checked templates under plugin state. Slack controls and send receipts.|partnership-workflow, partnership-mail. Double send or altered template after approval.|
|querit-search|Essential for current research route / medium|Registers Querit web search provider. SDK trusted HTTP, content wrapping, key lookup and TTL cache. No application ledger. Used through native web search by CMO.|querit-search. Provider or sandbox mismatch, unsafe results.|
|reply-presentation|Essential delivery quality / medium|Shared Markdown and serialized text repairs, completion check answers, channel-specific Slack/Discord/Feishu rendering. Run-scoped answer state. ACP also uses shared code.|reply-markdown, native-reply-markdown. Mangled literal text, incorrect final status or double transform.|
|router|Essential / very high|rein-magpie provider, managed service and stream wrapper, model resolution, scoped cost/eligibility, usage SQLite, process ownership, route status and restart holds. Consults Foundation, Slack trust and both split plugins. Includes console code.|subscription-router, scoped-router, router-split, router-internal-turns. Unauthorized fallback, duplicate charges or rejected internal wakes.|
|run-stop|Essential / high|Participant stop in own conversation via abort matcher, active embedded session, harness abort and conditional task list/cancel. Host run and message state, no private DB.|run-stop, stop-cutoff. Wrong sibling cancelled or late reply after stop.|
|slack-acknowledgements|Essential telemetry / high|Service of same name, required reactions and confirmed Slack reactions.add via Node Undici diagnostics, SQLite events.sqlite, independent systemd monitor. No model call.|No direct plugin-name match in archived tests. Missed wire receipt or false alert.|
|slack-participation|Essential / high|Claims reply dispatch, routes scoped participation, acknowledgement/evidence and review signals. Shared router gates, paid-route eligibility, Slack trust, private review.sqlite.|slack-participation, slack-participation-review. Silent turn, duplicate participation or wrong audience.|
|slack-scheduling|Essential / high|Pre-run and tool-time cron admission for verified channels, router gate markers and cleanup. Host job store and run-local authorization. Shares slack-trust with ACP.|sa-ops-cron-ingress, scheduled-development, router-split. Background authority leakage or valid job refused.|

## Removed implementations

History across 18 worktrees and local refs yielded three more manifests. At `bd0ff96^`, rein-discord already throws on registration despite its declared memory tools. rein-slack still registers a channel, gateway and scoped memory tools using isolation-core. Both are high-complexity historical adapters removed in bd0ff96. Their owner/session and memory isolation risks remain regression requirements (discord-user-isolation and slack-user-isolation). At `5246f27^`, rein-lark-acknowledgements used a disposable lifecycle callback, token cache and reaction receipts, with lark-acknowledgements tests. Native typing replaced this small adapter in 5246f27. None belongs in the deployed count.

## Registration and size appendix

The following scan uses deployed Nori 98368fa except for the three snapshots above. Physical JS, MJS and TS lines include comments, blank lines and nested console files. Excludes shared packages, dependency trees, non-code assets and external tests. Manifest declarations are conditional, including legacy modes. Hook names are distinct literal api.on sites. Services, command, channels, runtime listeners and providers are described above. No other plugin registers a slash command in the inspected entries. Imports list literal SDK and Rein package paths, not dynamic runtime calls. A plugin without SDK imports can still depend on exact event order.
### rein-acp

`plugins/rein-acp/index.ts` · 27 files · 5,168 lines

- Manifest tools — `rein_task`, `rein_continuation`, `rein_self_status`
- Hooks — `after_tool_call`, `agent_end`, `before_agent_finalize`, `before_agent_run`, `before_dispatch`, `before_message_write`, `before_prompt_build`, `before_tool_call`, `gateway_start`, `gateway_stop`, `message_received`, `message_sending`, `reply_dispatch`, `reply_payload_sending`
- Imports — `@rein-protocol/reply-presentation/markdown`, `@rein-protocol/reply-presentation/serialized-reply`, `@rein-protocol/slack-trust/cron-ingress`, `@rein-protocol/slack-trust/host-config`, `@rein-protocol/slack-trust/scheduled-development`, `@rein-protocol/slack-trust/slack-development`, `@rein-protocol/slack-trust/slack-queued-turn`, `@rein-protocol/slack-trust/status-question`, `openclaw/plugin-sdk/agent-harness-runtime`, `openclaw/plugin-sdk/command-detection`, `openclaw/plugin-sdk/command-primitives-runtime`, `openclaw/plugin-sdk/cron-store-runtime`, `openclaw/plugin-sdk/file-access-runtime`, `openclaw/plugin-sdk/plugin-entry`, `openclaw/plugin-sdk/routing`, `openclaw/plugin-sdk/sqlite-runtime`, `openclaw/plugin-sdk/text-chunking`

### rein-cmo

`plugins/rein-cmo/index.mjs` · 19 files · 3,189 lines

- Manifest tools — `rein_cmo_editorial`, `rein_cmo_web_search`, `rein_cmo_delegate`, `rein_cmo_supervise`
- Hooks — `after_tool_call`, `before_agent_run`, `before_prompt_build`, `before_tool_call`, `llm_output`, `message_sending`, `message_sent`, `model_call_started`, `reply_dispatch`, `reply_payload_sending`, `subagent_spawned`
- Imports — `@rein-protocol/slack-trust/channel-scope`, `@rein-protocol/slack-trust/slack-development`, `@rein-protocol/slack-trust/slack-queued-turn`, `openclaw/plugin-sdk/diagnostic-runtime`, `openclaw/plugin-sdk/secret-ref-runtime`

### rein-cron-alert-format

`plugins/rein-cron-alert-format/index.mjs` · 1 file · 45 lines

- Hooks — `message_sending`

### rein-discord

`plugins/rein-discord/index.ts` · 8 files · 279 lines

- Manifest tools — `rein_memory_read`, `rein_memory_remember`, `rein_memory_forget`
- Imports — `@rein-protocol/isolation-core/inbound`, `@rein-protocol/isolation-core/memory`, `@rein-protocol/isolation-core/memory-tools`, `@rein-protocol/isolation-core/reply-chunks`, `@rein-protocol/isolation-core/runtime-guard`, `@rein-protocol/isolation-core/scope`, `@rein-protocol/isolation-core/turn-control`, `openclaw/plugin-sdk/plugin-entry`

### rein-host-guard

`plugins/rein-host-guard/index.ts` · 2 files · 504 lines

- Hooks — `before_tool_call`
- Imports — `openclaw/plugin-sdk/plugin-entry`

### rein-lark-acknowledgements

`plugins/rein-lark-acknowledgements/index.mjs` · 1 file · 88 lines

- Hooks — `reply_dispatch`

### rein-lark-workspace

`plugins/rein-lark-workspace/index.mjs` · 1 file · 277 lines

- Manifest tools — `nori_lark_sheets`, `nori_lark_calendar`, `nori_lark_tasks`, `nori_lark_base`
- Hooks — `before_tool_call`

### rein-member-introductions

`plugins/rein-member-introductions/index.ts` · 4 files · 323 lines

- Manifest tools — `rein_my_introduction`
- Imports — `@openclaw/discord/api.js`, `@rein-protocol/foundation-backend/backend-config`, `@rein-protocol/foundation-backend/backend-runtime`, `@rein-protocol/foundation-backend/host-config`, `openclaw/plugin-sdk/plugin-entry`

### rein-operations

`plugins/rein-operations/index.ts` · 26 files · 11,865 lines

- Manifest tools — `rein_status`, `rein_simulate_vote`, `rein_simulate_proposal`, `rein_proposal_create`, `rein_proposal_revise`, `rein_proposal_confirm`, `rein_proposal_submit`, `rein_member_status`, `rein_funds`, `rein_poll_candidates`, `rein_vote_type_resolve`, `rein_governance_proposal_submit`, `rein_poll_open`, `rein_poll_vote`, `rein_poll_result`, `rein_proposal_collect`, `rein_proposal_comment_suggest`, `rein_revision_approve`, `rein_revision_apply`, `rein_identity_bind_start`, `rein_identity_bind_status`, `rein_identity_bind_complete`, `rein_resources_search`, `rein_resource_get`, `rein_events_search`, `rein_event_get`
- Hooks — `after_tool_call`, `reply_payload_sending`
- Imports — `@rein-protocol/foundation-backend/backend-config`, `@rein-protocol/foundation-backend/backend-db-adapter`, `@rein-protocol/foundation-backend/backend-runtime`, `@rein-protocol/foundation-backend/backend-transport`, `@rein-protocol/foundation-backend/foundation-db-reader`, `@rein-protocol/foundation-backend/foundation-db-writer`, `@rein-protocol/openclaw-rein-operations.governance-collect-reply-guard.v1`, `@rein-protocol/openclaw-rein-operations.governance-poll-reply-guard.v1`, `@rein-protocol/openclaw-rein-operations.governance-vote-reply-guard.v1`, `openclaw/plugin-sdk/plugin-entry`

### rein-partnership

`plugins/rein-partnership/index.ts` · 6 files · 537 lines

- Manifest tools — `rein_partnership`
- Hooks — `agent_end`, `before_agent_run`, `before_prompt_build`, `before_tool_call`
- Imports — `@rein-protocol/slack-trust/slack-development`, `openclaw/plugin-sdk/plugin-entry`

### rein-querit-search

`plugins/rein-querit-search/index.ts` · 2 files · 388 lines

- Imports — `openclaw/plugin-sdk/plugin-entry`, `openclaw/plugin-sdk/provider-http`, `openclaw/plugin-sdk/provider-web-search`, `openclaw/plugin-sdk/provider-web-search-contract`, `openclaw/plugin-sdk/security-runtime`

### rein-reply-presentation

`plugins/rein-reply-presentation/index.mjs` · 2 files · 149 lines

- Hooks — `before_agent_finalize`, `message_sending`, `reply_payload_sending`
- Imports — `@rein-protocol/reply-presentation/markdown`

### rein-router

`plugins/rein-router/index.ts` · 24 files · 3,826 lines

- Manifest tools — `rein_route_status`
- Hooks — `after_tool_call`, `before_agent_run`, `before_model_resolve`, `before_tool_call`, `llm_output`, `reply_dispatch`
- Imports — `@rein-protocol/foundation-backend/backend-config`, `@rein-protocol/foundation-backend/backend-transport`, `@rein-protocol/foundation-backend/host-config`, `@rein-protocol/router-config/host-config`, `@rein-protocol/router-config/split-presence`, `@rein-protocol/slack-trust/cron-ingress`, `@rein-protocol/slack-trust/host-config`, `@rein-protocol/slack-trust/slack-development`, `@rein-protocol/slack-trust/slack-queued-turn`, `@rein-protocol/slack-trust/trusted-channels`, `openclaw/plugin-sdk/command-detection`, `openclaw/plugin-sdk/command-primitives-runtime`, `openclaw/plugin-sdk/llm`, `openclaw/plugin-sdk/plugin-entry`

### rein-run-stop

`plugins/rein-run-stop/index.ts` · 2 files · 132 lines

- Hooks — `before_dispatch`, `message_sent`
- Imports — `openclaw/plugin-sdk/agent-harness-runtime`, `openclaw/plugin-sdk/command-primitives-runtime`, `openclaw/plugin-sdk/plugin-entry`

### rein-slack

`plugins/rein-slack/index.ts` · 5 files · 234 lines

- Manifest tools — `rein_memory_read`, `rein_memory_remember`, `rein_memory_forget`
- Imports — `@rein-protocol/isolation-core/inbound`, `@rein-protocol/isolation-core/memory`, `@rein-protocol/isolation-core/memory-tools`, `@rein-protocol/isolation-core/reply-chunks`, `@rein-protocol/isolation-core/runtime-guard`, `@rein-protocol/isolation-core/scope`, `@rein-protocol/isolation-core/turn-control`, `openclaw/plugin-sdk/channel-config-schema`, `openclaw/plugin-sdk/plugin-entry`

### rein-slack-acknowledgements

`plugins/rein-slack-acknowledgements/index.mjs` · 4 files · 215 lines

- Hooks — `message_received`, `reply_dispatch`

### rein-slack-participation

`plugins/rein-slack-participation/index.ts` · 6 files · 808 lines

- Hooks — `llm_output`, `message_sent`, `reply_dispatch`, `reply_payload_sending`
- Imports — `@openclaw/slack/api.js`, `@rein-protocol/router-config/host-config`, `@rein-protocol/router-config/split-presence`, `@rein-protocol/slack-trust/host-config`, `@rein-protocol/slack-trust/status-question`, `openclaw/plugin-sdk/channel-feedback`, `openclaw/plugin-sdk/command-detection`, `openclaw/plugin-sdk/command-primitives-runtime`, `openclaw/plugin-sdk/config-contracts`, `openclaw/plugin-sdk/plugin-entry`

### rein-slack-scheduling

`plugins/rein-slack-scheduling/index.ts` · 2 files · 127 lines

- Hooks — `agent_end`, `before_agent_run`, `before_tool_call`
- Imports — `@rein-protocol/router-config/split-presence`, `@rein-protocol/slack-trust/cron-ingress`, `@rein-protocol/slack-trust/host-config`, `@rein-protocol/slack-trust/slack-development`, `@rein-protocol/slack-trust/trusted-channels`, `openclaw/plugin-sdk/cron-store-runtime`, `openclaw/plugin-sdk/plugin-entry`
