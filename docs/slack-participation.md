# Optional Slack participation policy (staged)

Status: local implementation; full target-channel compatibility is **not verified**. Do not apply
the no-mention production configuration until the plugin-owned binding gate below is resolved.
This work belongs to the independent Super Agent v2 effort and advances no earlier acceptance gate.

The Router has an optional `participation` policy. Omission or `enabled: false` preserves existing
behavior. Native Slack channel configuration owns `requireMention`; the Router does not change it.
Scope uses the host's account, workspace, channel and agent identifiers, never a channel name or
identity asserted in chat. Public and private channels can be configured; participation creates no
organization role, development permission, tool grant, billing grant or private-memory access.

The classifier receives only bounded current `RawBody` and operator-configured duties. It never
loads history or private memory and never receives attachment paths, quotes, sender profiles,
credentials, tools or agent execution capability. It separately asks whether the message concerns
the agent's duties and whether an unsolicited reply adds useful value now. Duty relevance is
diagnostic: useful out-of-duty clarification may participate. Helpfulness must confidently be true;
uncertain helpfulness, invalid results, outages, timeout and separate Jev billing opt-out stay silent.
Silence is a normal handled dispatch, with no rejection message and no expensive worker run.

Explicit mentions, DMs and commands keep native behavior. Self/bot messages are excluded inside the
selected channel. Attachments remain on the native path after a positive decision; the existing
Router's attachment fallback, manual model choice, current authority, restricted-route and billing
checks remain in force. A positive decision adds one bounded Jev call before existing eligible
model routing, which may make its own second Jev call. The worker's native `NO_REPLY` handling is
unchanged; actual worker/model silence acceptance remains pending. Participation does not force a
visible response.

The module caps concurrent classifier calls at four, tracks up to 1,024 recent passive message
identities for five minutes, and reserves duplicates before awaiting classification. This cache is
process-local and does not promise restart deduplication. Native ingress deduplication remains
native; restart/replay delivery acceptance is still pending. No message body is persisted here.

Structured observations contain only `version`, `rule`, `duty`, `helpfulness`, `route`, `reason` and
`failure`. The module retains at most 128 observations and the plugin logs these fixed fields.
`route: "existing-router"` means permission to continue to the existing Router, not a model grant or
proof of execution. The existing `rein_route_status` tool supplies actual route/provider evidence.
Synthetic labeled replay cases test duty/helpfulness separation; they do not measure hosted Jev
accuracy or real-user usefulness. Message-only classification cannot establish whether earlier
discussion already answered a question or supply missing thread context; contextual helpfulness
requires separate audience-safe context acceptance. Feedback collection and automatic policy promotion remain staged:
the current module does not have authenticated, audience-bound feedback correlation and evaluation
evidence. Reactions must never automatically change duties, access, authority or billing policy.

## Native extension evidence and remaining gap

The public `reply_dispatch` hook supports both native dispatch kinds, `agent` and `acp`. Native
integration tests use the actual registry, dispatcher and context builder with synthetic transport
facts and no network/model inference. They prove silent handling before worker/reply-lifecycle
execution for both kinds. `before_agent_run` is unsuitable because its `block` result becomes a
user-facing “Your message could not be sent” error. Ordinary ingress never broadcasts
`inbound_claim`; it is targeted to a conversation's owning plugin.

The real Slack producer in `extensions/slack/src/monitor/message-handler/prepare.ts` calls the public
context builder with `route.agentId`, `route.accountId`, `message.channel` as conversation/native
channel identity, `eventScope.teamId || ctx.teamId` as workspace, and `effectiveWasMentioned`. The
post-admission builder maps these to `AgentId`, `AccountId`, `ChatId`, `NativeChannelId`, `GroupSpace`
and `WasMentioned`, and sets `InboundAccessAuthorized: true`. The integration fixture exercises this
builder and checks the resulting fields; real target IDs and live ingress remain unverified.

**Blocking compatibility gap:** plugin-owned bindings claim the turn during native preparation,
before `before_dispatch` or `reply_dispatch`. The integration fixture reproduces the owner's claim
executing while the participation hook is never called. The Router preserves this native capability;
it cannot guarantee passive silence for every state of the selected channel. Production activation
therefore remains blocked until an appropriate public hook exists or target-channel compatibility
can be proved without removing native capabilities.

The native Slack producer supplies no `admittedSessionSettings`. A separate fixture demonstrates
the out-of-scope gateway path: `permissionMode` other than `full`, or nonempty `toolOverrides`,
suppresses runtime takeover hooks; agent dispatch can then call its worker without this policy.
Heartbeats also skip inbound handlers. This feature is a Slack participation aid, not a universal
admission or authorization security boundary. Gateway injections and background/child runs retain
their native paths. Restrictive gateway ACP dispatch can be refused by core before takeover hooks.

The narrow upstream proposal is an optional public **pre-binding inbound disposition hook** at
authenticated channel ingress, before any owning-plugin claim or worker selection. It should
expose closure-bound channel/account/workspace/agent, sender/event identity, explicit-intent and
command facts; admit only `continue` or normal `silent` disposition; recheck cancellation/current
route before acceptance; and leave native channel, attachments, permitted history/memory, commands
and bound runtime capabilities intact. It must not manufacture new organizational/tool authority.

## Review-only configuration

The following uses synthetic identifiers. Keep disabled until the compatibility gate is satisfied.
An operator must verify exact identifiers, native agent binding and eligible route configuration.
Host configuration owns this field; Console refresh/save/restart preserves explicit policy and
preserves omission. The feature does not depend on the private development-channel authorizer.

```json
{
  "plugins": { "entries": { "rein-router": { "config": {
    "participation": {
      "enabled": false,
      "version": "slack-participation-v1",
      "duties": "Help with organization deployment and operational reliability.",
      "channels": [{ "accountId": "default", "workspaceId": "[redacted-channel-or-user]",
        "channelId": "[redacted-channel-or-user]", "agentId": "main" }],
      "timeoutMs": 3000,
      "minProbability": 0.8,
      "maxMessageChars": 4000
    }
  } } } }
}
```

After compatibility acceptance, no-mention admission requires native Slack
`channels.slack.channels.<verified-channel-id>.requireMention: false` (or the corresponding
account-specific setting). Do not change other channels or replace the Slack adapter.

## Local checks

```sh
.toolchain/node_modules/node/bin/node --test tests/slack-participation.test.mjs tests/slack-participation-native.test.mjs tests/router-console.test.mjs tests/subscription-router.test.mjs
.toolchain/node_modules/node/bin/node scripts/check.mjs
git diff --check
```

Live Slack, hosted Jev, real-user usefulness, actual worker/model `NO_REPLY`, restart replay, and plugin-owned full-channel gating
remain pending. No deployment, external message or production configuration change is part of this
implementation.
