// A human request steered into a background turn (#329).
//
// OpenClaw 2026.11.13 can steer a Slack message into the session's active run instead of queueing it.
// With `messages.queue.allowCollaborativeSteering` defaulting to true (src/config/defaults.ts), any
// member's message can be steered, not only the run's requester. Steered into a subagent completion
// announce or an ACP relay turn, a "stop" or "change" meets refused task control (fail closed). Plugins
// cannot prevent steering, cannot tell a steered message from one queued behind the run while it is
// active, and 11.13 background runs carry no sender in their hook context.
//
// A message counts only if it actually reached agent dispatch. index.ts records it from a
// lowest-priority reply_dispatch observer (reachedDispatch). reply_dispatch is a claiming hook that runs
// after before_dispatch and in priority order, stopping at the first claim, so messages consumed earlier
// never reach it: rein-run-stop (before_dispatch), Slack participation keeping a message silent
// (reply_dispatch), and native fast abort or fast approval (before both hooks). Native and text slash
// commands, which are resolved in the reply path without an agent turn, are excluded by the host's own
// command classification. Identity comes only from host fields (ctx.SenderId, provider, account,
// channel and session); message text never names anyone.
//
// Nothing here widens authority. When task control (begin/stop/change/spawn) is refused in a non-human
// run and a person's message reached dispatch in that session after the run started, Nori may later ask
// that person to resend. The decision uses session boundaries, not a fixed delay:
// - the person's own next turn in that session (admitted or refused at before_agent_run) means the
//   message was queued and reached a human turn: no notice;
// - otherwise, once the session has been idle for QUIET_MS after its last run (nothing queued is left
//   to start), Nori sends one notice through the host Slack adapter;
// - after MAX_MS without an idle window, the pending notice is dropped and logged.
// At most one notice per person per run; the notice repeats nothing from the request. All records are in
// memory only and expire after an hour (pending notices after MAX_MS): a gateway restart drops them.
import { createHash } from 'node:crypto';
import { taskChannels } from './runtime.mjs';

export const STEERED_NOTICE_QUIET_MS = 30_000;
export const STEERED_NOTICE_MAX_MS = 30 * 60_000;
const KEEP_MS = 3_600_000;
const nativeId = value => typeof value === 'string' && /^[A-Z][A-Z0-9]{5,31}$/.test(value);
const threadTs = value => typeof value === 'string' && /^\d+\.\d+$/.test(value) ? value : undefined;
const humanShaped = ctx => ctx?.trigger === 'user' && (!ctx.inputProvenance || ctx.inputProvenance.kind === 'external_user') && nativeId(ctx.senderId);

// The host's own command classification: a channel-native slash command, or a text slash command.
const commandTurn = (ctx, hasControlCommand) => {
  const declared = ctx?.CommandTurn?.kind ?? (ctx?.CommandSource === 'native' ? 'native' : ctx?.CommandSource === 'text' ? 'text-slash' : undefined);
  if (declared === 'native' || declared === 'text-slash') return true;
  const body = typeof ctx?.CommandBody === 'string' ? ctx.CommandBody : typeof ctx?.BodyForCommands === 'string' ? ctx.BodyForCommands : undefined;
  try { return hasControlCommand?.(body) === true; } catch { return false; }
};
export function createSteeredRequests({ config, send, clock = Date.now, logger, hasControlCommand,
  setTimer = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); } } = {}) {
  const channelIds = taskChannels(config).map(channel => channel.channelId);
  const messages = new Map(), runs = new Map(), active = new Map(), pending = new Map();
  const key = (sessionKey, senderId) => JSON.stringify([sessionKey, senderId]);
  const prune = now => {
    for (const [sessionKey, list] of messages) {
      const live = list.filter(item => now - item.at < KEEP_MS);
      if (live.length) messages.set(sessionKey, live); else messages.delete(sessionKey);
    }
    for (const [runId, run] of runs) if (now - run.at >= KEEP_MS) { runs.delete(runId); active.get(run.sessionKey)?.delete(runId); }
  };
  // #363 observation: one line per notice event, for counting. It carries a short hash of the run id (11.13
  // announce run ids embed a child session key), the time and a reason; never a user id, session key,
  // channel or message text. The hash still links an armed line to its outcome.
  const note = (event, item, reason) => logger?.info?.(`rein_steered_notice ${JSON.stringify({ event,
    run: createHash('sha256').update(item.runId).digest('hex').slice(0, 12), at: clock(), ...(reason ? { reason } : {}) })}`);
  // Remove a pending notice; `event` logs why (cancelled with a reason, or expired). Sending removes it silently.
  const drop = (id, event, reason) => {
    const item = pending.get(id);
    if (!item) return;
    pending.delete(id); item.cancelQuiet?.(); item.cancelMax?.();
    if (event) note(event, item, reason);
    if (event === 'expired') logger?.warn?.('Steered request: no idle window before the deadline; no notice was sent.');
  };
  const deliver = async id => {
    const item = pending.get(id);
    if (!item || active.get(item.sessionKey)?.size) return;
    drop(id);
    try {
      await send({ channelId: item.channelId, thread: item.thread, accountId: config.channel.accountId,
        text: `<@${item.senderId}> your message arrived while I was finishing a background update, so it wasn't handled. Please send it again.` });
      note('sent', item);
    } catch (error) {
      note('failed', item, 'send_error');
      logger?.warn?.(`Steered-request notice failed: ${error.message}`);
    }
  };
  // Arm each pending notice of an idle session; a new run in the session disarms it.
  const armQuiet = sessionKey => {
    if (active.get(sessionKey)?.size) return;
    for (const [id, item] of pending) if (item.sessionKey === sessionKey && item.closed && !item.cancelQuiet)
      item.cancelQuiet = setTimer(() => { item.cancelQuiet = undefined; void deliver(id); }, STEERED_NOTICE_QUIET_MS);
  };
  return {
    /**
     * reply_dispatch (lowest priority, never claims): a human Slack message reached agent dispatch. It will
     * start a turn, be queued as a follow-up, or be steered into the active run.
     */
    reachedDispatch(event) {
      const ctx = event?.ctx, sessionKey = event?.sessionKey ?? ctx?.SessionKey;
      if (ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || ctx.AccountId !== config.channel.accountId ||
          typeof sessionKey !== 'string' || !nativeId(ctx.SenderId) || ctx.SenderIsBot || ctx.SenderIsSelf ||
          (ctx.InboundEventKind !== undefined && ctx.InboundEventKind !== 'user_request') ||
          (ctx.InputProvenance && ctx.InputProvenance.kind !== 'external_user') || !channelIds.includes(ctx.NativeChannelId) ||
          commandTurn(ctx, hasControlCommand)) return;
      const now = clock();
      prune(now);
      const list = messages.get(sessionKey) ?? [];
      list.push({ senderId: ctx.SenderId, at: now, channelId: ctx.NativeChannelId,
        thread: threadTs(String(ctx.MessageThreadId ?? '')) ?? /:thread:(\d+\.\d+)$/.exec(sessionKey)?.[1] });
      messages.set(sessionKey, list.slice(-32));
    },
    /** A human-shaped turn reached before_agent_run (admitted or refused): that person's message got its own turn. */
    humanTurn(ctx) {
      if (typeof ctx?.sessionKey !== 'string') return;
      if (humanShaped(ctx)) { drop(key(ctx.sessionKey, ctx.senderId), 'cancelled', 'own_turn'); return; }
      // 11.13 drains queued follow-ups from several senders as one collected turn without a sender
      // (queue/drain.ts resolveCollectedRun). It may carry any pending person's message, so it cancels every
      // pending notice in that session: a fail-safe miss rather than a false notice.
      if (ctx.trigger === 'user' && !ctx.inputProvenance && ctx.senderId === undefined)
        for (const [id, item] of [...pending]) if (item.sessionKey === ctx.sessionKey) drop(id, 'cancelled', 'batch');
    },
    /** An admitted run of the controller agent started; `human` is a current trusted human turn. */
    runStarted(ctx, { human }) {
      if (typeof ctx?.runId !== 'string' || typeof ctx.sessionKey !== 'string') return;
      const now = clock();
      prune(now);
      runs.set(ctx.runId, { sessionKey: ctx.sessionKey, at: now, human });
      if (!active.has(ctx.sessionKey)) active.set(ctx.sessionKey, new Set());
      active.get(ctx.sessionKey).add(ctx.runId);
      for (const item of pending.values()) if (item.sessionKey === ctx.sessionKey) { item.cancelQuiet?.(); item.cancelQuiet = undefined; }
    },
    /**
     * Task control was refused in this run. `control` marks a request a person would make (begin, stop,
     * change, spawn); anything else never leads to a notice. Returns the refusal text to use, or undefined.
     */
    async refused(ctx, { control }) {
      const run = runs.get(ctx?.runId);
      if (!control || !run || run.human || run.sessionKey !== ctx.sessionKey) return;
      const recent = (messages.get(run.sessionKey) ?? []).filter(item => item.at >= run.at);
      if (!recent.length) return;
      // Every person whose message reached dispatch during the run is a candidate: with collaborative
      // steering (the 11.13 default) any of them may have been steered here. A queued one gets their own
      // turn, which cancels their notice.
      const senders = new Map();
      for (const item of recent) senders.set(item.senderId, item);
      if (!senders.size) return;
      for (const [senderId, message] of senders) {
        const id = key(run.sessionKey, senderId);
        if (pending.has(id)) { pending.get(id).runIds.add(ctx.runId); continue; }
        const item = { sessionKey: run.sessionKey, senderId, channelId: message.channelId, thread: message.thread,
          runId: ctx.runId, runIds: new Set([ctx.runId]) };
        item.cancelMax = setTimer(() => drop(id, 'expired', 'max_wait'), STEERED_NOTICE_MAX_MS);
        pending.set(id, item);
        note('armed', item);
      }
      return "A person's message arrived while this background update was running, and task control cannot " +
        'run inside a background update. Do not retry and do not report this refusal: if that message does not get its own ' +
        'turn, Nori asks the person in the thread to send it again.';
    },
    /** A run ended. Notices wait until the session has been idle long enough that nothing queued remains. */
    runEnded(ctx) {
      const run = runs.get(ctx?.runId);
      if (!run) return;
      runs.delete(ctx.runId);
      active.get(run.sessionKey)?.delete(ctx.runId);
      if (!active.get(run.sessionKey)?.size) active.delete(run.sessionKey);
      for (const item of pending.values()) if (item.runIds.has(ctx.runId)) item.closed = true;
      armQuiet(run.sessionKey);
    },
    /** gateway_stop: cancel every timer; pending notices are lost (in memory only). */
    stop() { for (const id of [...pending.keys()]) drop(id, 'cancelled', 'gateway_stop'); },
    /** Test and diagnostics view. */
    pendingCount: () => pending.size,
  };
}
