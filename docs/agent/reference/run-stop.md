# Stop words from channel participants

`plugins/rein-run-stop` lets a person who may already talk to Nori in a Slack thread stop the run in
that thread with a stop word: `stop`, `停止`, `abort`, `please stop` or another word in OpenClaw's native list,
with or without `@Nori`. It grants no other command.

## Why native stop is not enough here

OpenClaw detects stop words correctly in Slack. It strips the `<@U…>` mention before matching, and
`isAbortRequestText` accepts the result. The native fast abort then checks command authorization
(`abort-operation.ts`: `if (!auth.isAuthorizedSender) return { handled: false }`). With
`commands.allowFrom` set, only senders listed there are authorized. Production lists only the owner, so
a channel member's "stop" fell through as an ordinary message, waited behind the active run and was
answered after it finished (#309). Rein Router participation and trusted-channel handling are not
involved: fast abort runs before both.

Adding members to `commands.allowFrom` would also give them `/model`, `/export-session`, `/subagents`,
`/steer`, `/goal` and other text commands. The plugin grants only the stop.

## Behavior

The plugin registers one `before_dispatch` hook (priority 1000). For a message on a configured channel
whose text, after removing Slack mention markup, is a native stop word:

1. It looks up the active run of the message's own session (`resolveActiveEmbeddedRunSessionId`) and
   aborts it with `abortAgentHarnessRun` about 300 ms later. While a run is active, native dispatch
   ties this message's acknowledgement to that run's abort signal, so an immediate abort would cancel
   the acknowledgement. The delay lets the acknowledgement queue first.
2. It cancels open background tasks owned by the same session through `api.runtime.tasks`.
3. It answers "⚙️ Agent was aborted." (or "⚙️ Nothing is running in this thread.") without a model turn.

The scope is the session of the thread that received the message. Other threads and channels are
untouched. Senders authorized by `commands.allowFrom` never reach the hook: native fast abort handles
them first, including queue clearing and abort cutoffs. Every stop is logged as
`rein_run_stop {"phase":"request"|"run",…}` with session key, sender and outcome.

Limits compared with native stop: the plugin cannot clear followups that were already queued for the
session or write an abort cutoff, because the public SDK does not expose them. A queued message from
before the stop can therefore still start a new run afterwards. Send stop again if that happens.

## Configuration

The plugin is opt-in (`enabledByDefault: false`). `channels` defaults to `["slack"]`.

```json
{
  "plugins": {
    "allow": ["rein-run-stop"],
    "load": { "paths": ["/home/ubuntu/rein-agent/plugins/rein-run-stop"] },
    "entries": { "rein-run-stop": { "enabled": true, "config": { "channels": ["slack"] } } }
  }
}
```

Disabling the entry restores native behavior exactly.

## OpenClaw upgrade (v2026.11.13)

v2026.11.13 keeps the same authorization gate, so the gap remains after the upgrade. It still exports
`abortAgentHarnessRun` and `resolveActiveEmbeddedRunSessionId` from
`openclaw/plugin-sdk/agent-harness-runtime`, now backed by the session controller, and keeps
`before_dispatch`. `api.runtime.tasks` is no longer present; the plugin then skips task cancellation and
still aborts the run. Rerun `tests/run-stop.test.mjs` against the new pin. Its native fixture imports
dispatch internals and must be ported with the upgrade.

## Verification

`tests/run-stop.test.mjs` covers the hook logic. Its native fixture, `tests/fixtures/run-stop-native.ts`,
runs OpenClaw's real `dispatchReplyFromConfig` with production-shaped `commands.allowFrom` and an active
reply operation. It reproduces #309 without the plugin, confirms the owner still uses native fast abort,
and shows a participant's `stop`, `停止`, `Stop!` and `please stop` each aborting the active run in about
300 ms. No model call is made and the acknowledgement is delivered.
