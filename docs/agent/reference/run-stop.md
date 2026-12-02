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

The plugin registers a `before_dispatch` hook (priority 1000) and a `message_sent` hook. It acts on a
group or channel message on a configured channel whose text, after removing Slack mention markup, is a
native stop word. DMs are left to native authorization: with the default `session.dmScope` a DM shares
the main session with other people's runs.

1. Where the runtime still exposes `api.runtime.tasks` (2026.9.5), it cancels open child agent tasks
   (`subagent` and `acp` runtimes) owned by the message's session, as native stop does for the
   requester's subagents. Cron and CLI tasks are left alone. Production runs v2026.11.13 since
   December 1, 2026, which removed that API; see [OpenClaw upgrade](#openclaw-upgrade-v20261113).
2. It answers "⚙️ Stopping the current run." (or "⚙️ Nothing is running in this thread.") without a
   model turn.
3. If the session has an active run (`resolveActiveEmbeddedRunSessionId`), it aborts it with
   `abortAgentHarnessRun` once that acknowledgement is sent (`message_sent` for the same session), or
   after 1 second if no send is observed. While a run is active, native dispatch ties this message's
   acknowledgement to that run's abort signal, so aborting first would cancel the acknowledgement. The
   abort is armed only after the hook's own task reads finish. It re-resolves the session's active run
   when it fires and skips a run that has already ended.

The scope is the session of the thread that received the message. Other threads and channels are
untouched. Senders authorized by `commands.allowFrom` never reach the hook: native fast abort handles
them first. Every stop is logged as `rein_run_stop {"phase":"request"|"run",…}` with session key,
sender, trigger and outcome.

Limits compared with native stop:
- The plugin cannot clear followups already queued for the session or write an abort cutoff; the public
  SDK does not expose them. In task-loop channels, rein-acp cancels the stopper's own queued human
  turns itself by default (#330, [stop cutoff](slack-task-loop.md#stop-cutoff-330)).
  Such a turn gets no tools, and its reply becomes 「已被 stop 取消，如仍需要请重发」. Unlike
  native fast abort, other members' queued turns still run unless `scope: "session"` is set.
  **Owner stops and member stops therefore differ, by design.** A stop from a sender in
  `commands.allowFrom` (in production, only the owner) is handled by native fast abort in
  `prepareDispatchOperation`, before any plugin `before_dispatch` hook, so rein-acp never sees it. Its
  native abort cutoff skips every input queued in the session before the stop, from anyone. The
  owner's `requester` decision for #330 applies only to stops from other members, which reach rein-run-stop.
  A stop from a bot admitted through `allowBots` (for example the Slack test harness) still aborts the
  run here, but records no rein-acp cutoff, because the cutoff ignores bot senders.
  Elsewhere, a message queued before the stop
  can still start a new run afterwards. A run that starts within the abort window is the one stopped.
  Send stop again if needed.
- It reports "Stopping", not "aborted": a run that is compacting or finalizing may refuse the abort.
  The `phase: "run"` log line records the result.
- Conversations bound to a plugin-owned session and restricted-runtime sessions skip
  `before_dispatch`, so stops there keep native behavior. A non-owner `/stop` is still rejected by the
  native control-command gate before dispatch; plain stop words work.
- Bots admitted through `allowBots` and any admitted participant can stop the thread's run. That is
  the intent: anyone who may talk to Nori in the thread can apply the brake.
- Task cancellation also runs when nothing is active, so a participant can cancel a detached
  `subagent`/`acp` task that someone else started earlier in the same thread.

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

Production moved to v2026.11.13 with #317 (deployed December 1, 2026, 01:59 PST). It keeps the same
authorization gate, so the gap remains. Checked on a local v2026.11.13 build on December 1, 2026, and
the branch was rebased onto that pin:
- The real loader loads the plugin with both hooks registered.
- The native fixture passes unchanged apart from the moved reply-operation factory. The fixture
  imports whichever exists, so it runs on both pins.
- The bug reproduces, the owner still uses native fast abort, and participant stop words abort the
  run in about 1 s with the acknowledgement delivered.

`abortAgentHarnessRun` and `resolveActiveEmbeddedRunSessionId` are still exported from
`openclaw/plugin-sdk/agent-harness-runtime`, now backed by the session controller.

One capability is lost: v2026.11.13 removes `api.runtime.tasks` with no replacement that can cancel
another owner's child agents. Its native subagent API only lists children the calling plugin spawned.
The plugin then skips task cancellation and still aborts the thread's run. Child agents started from
that thread keep running until they finish or an owner sends stop. Native abort-only authorization
(openclaw/openclaw#209882) would close this.

## Verification

`tests/run-stop.test.mjs` covers the hook logic, including the acknowledgement trigger, the fallback,
slow task reads and DM rejection. Its native fixture, `tests/fixtures/run-stop-native.ts`, runs
OpenClaw's real `dispatchReplyFromConfig` with production-shaped `commands.allowFrom` and an active reply
operation. It reproduces #309 without the plugin, confirms the owner still uses native fast abort, shows a
participant's `stop`, `停止`, `Stop!` and `please stop` each aborting the active run with no model call and
the acknowledgement delivered, and shows a DM stop declined. The fixture's active run is a reply
operation without an embedded model loop, so the embedded-run abort during a real model turn is covered
by live acceptance, not by this test.
