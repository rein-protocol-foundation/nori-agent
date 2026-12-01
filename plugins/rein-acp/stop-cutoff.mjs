// Cancel human turns queued before "@Nori stop" (#330 item 2).
//
// rein-run-stop aborts a session's active run when an admitted participant sends a native stop word, but
// a plugin cannot clear that session's queued follow-ups or write the native abort cutoff (both are
// host-internal on OpenClaw 2026.11.13). With queued follow-ups admitted as human turns (#324), a
// "change task X" queued before the stop still ran after it. rein-acp now keeps its own cutoffs and
// cancels those turns itself. It shares no state with rein-run-stop: it detects the stop with the same
// native isAbortRequestText check (#330 Q5).
//
// Stop: a before_dispatch observer at priority 1001 (just ahead of rein-run-stop's 1000; it never claims)
// sees a group Slack message whose mention-stripped text is a native stop word, in a task-channel session
// with an active embedded run. It adds a cutoff for that stopper and starts the stopper's membership
// check without delaying the stop. Cutoffs are kept per session and per stop: a later stop word never
// replaces or removes an earlier one. A cutoff is removed only when its own membership check fails or its
// own message reaches reply_dispatch (observer at 10000, the highest: no plugin claimed it as a stop).
// Native fast abort (command-authorized senders) never reaches before_dispatch and keeps its own cutoff.
//
// Which turns were queued before the stop: every human message that reached agent dispatch in a task
// channel is recorded (index.ts's lowest-priority reply_dispatch observer). On 11.13 a queued message is
// stored only when its own turn is adopted, and turn history excludes the current turn, so:
// - at every controller turn start, records whose Slack message ID (__openclaw.transport.messageId) is in
//   that turn's history are consumed: they already ran, or were steered into a run;
// - candidates are unconsumed records dispatched in the stopped run's busy period (since the session was
//   last idle for 30 s, allowing the first message's dispatch-to-run latency) and before a cutoff, so older
//   records lost to history truncation, or refused by the host after reply_dispatch, cannot match;
// - a human turn takes its sender's oldest candidate (follow-ups drain in order); a collected turn without
//   a sender (queue/drain.ts) takes them all and is cancelled if any of them is in scope (fail closed).
//
// When: on 11.13 before_prompt_build runs before before_agent_run (embedded attempt-prompt-phase.ts and the
// CLI runner alike), so the verdict is made in before_prompt_build, once per runId (an attempt retry gets the
// same verdict), with before_agent_run as the fallback. A cancelled turn gets toolsAllow [] and every tool
// call blocked, plus the cancellation prompt. Its reply is enforced in reply_payload_sending without relying
// on a runId: by runId when the host passes one, otherwise by the cancelled message's ID (inbound dispatcher
// context) or, on routeReply (sessionKey and requester, no message ID), by the session's cancelled turn.
// A before_agent_run block would post "Your message could not be sent" on 11.13, so the turn is not blocked.
//
// Options (plugin config `stopCutoff`, validated in runtime.mjs; defaults are the owner's #330 Q2/Q3 decision):
// - scope "requester" (default): only the stopper's own queued turns are cancelled; other members' queued
//   turns run as normal. This differs from native fast abort, which clears the whole session's queue.
//   "session": every member's queued turns, like native fast abort.
// - cancelledTurn "notice" (default): no tools, and the reply is exactly the owner's line; "silent": no tools
//   and no reply.
//
// Fail closed: a cutoff applies only when its stopper is a current member (a failed, thrown or timed-out
// check removes that cutoff alone); an ambiguous turn is cancelled. Identity comes only from host fields.
// Only embedded runs are visible to hasActiveRun, so a CLI controller records no cutoff. Records are
// memory-only: a restart drops them.
import { DEVELOPMENT_AUTH_TIMEOUT_MS, developmentChannelFor } from '@rein-protocol/slack-trust/slack-development';
import { taskChannels, STOP_CUTOFF_DEFAULTS } from './runtime.mjs';

export const STOP_CUTOFF_PRIORITY = 1001;
export const STOP_SEEN_PRIORITY = 10_000;
export const STOP_CUTOFF_IDLE_MS = 30_000;
export const STOP_CUTOFF_MAX_MS = 30 * 60_000;
export const STOP_CUTOFF_NOTICE = '已被 stop 取消，如仍需要请重发';
const KEEP_MS = 3_600_000;
const BUSY_START_SLACK_MS = DEVELOPMENT_AUTH_TIMEOUT_MS + 5_000;
const CANCELLED = 'This message was sent before a stop in this thread, so it is cancelled and must not be acted on. Do not call any tool.';
const PROMPTS = {
  notice: `${CANCELLED} Reply with exactly this one line and nothing else: "${STOP_CUTOFF_NOTICE}"`,
  silent: `${CANCELLED} Reply with exactly NO_REPLY.`,
};
const SLACK_MENTION = /<[@!][^>]*>/g;
const nativeId = value => typeof value === 'string' && /^[A-Z][A-Z0-9]{5,31}$/.test(value);
const stopText = content => typeof content === 'string' ? content.replace(SLACK_MENTION, ' ').replace(/\s+/g, ' ').trim() : '';
const humanShaped = ctx => ctx?.trigger === 'user' && (!ctx.inputProvenance || ctx.inputProvenance.kind === 'external_user') && nativeId(ctx.senderId);
const collectedTurn = ctx => ctx?.trigger === 'user' && !ctx.inputProvenance && ctx.senderId === undefined;
const textOnly = payload => payload && typeof payload.text === 'string' && !payload.mediaUrl && !(payload.mediaUrls?.length);
const commandTurn = (ctx, hasControlCommand) => {
  const declared = ctx?.CommandTurn?.kind ?? (ctx?.CommandSource === 'native' ? 'native' : ctx?.CommandSource === 'text' ? 'text-slash' : undefined);
  if (declared === 'native' || declared === 'text-slash') return true;
  const body = typeof ctx?.CommandBody === 'string' ? ctx.CommandBody : typeof ctx?.BodyForCommands === 'string' ? ctx.BodyForCommands : undefined;
  try { return hasControlCommand?.(body) === true; } catch { return false; }
};
/** Slack message IDs already stored in this turn's history (11.13: excludes the current turn). */
const storedMessageIds = messages => {
  const ids = new Set();
  for (const message of Array.isArray(messages) ? messages : []) {
    const id = message?.role === 'user' ? message.__openclaw?.transport?.messageId : undefined;
    if (typeof id === 'string' && id) ids.add(id);
  }
  return ids;
};

export function createStopCutoff({ config, options = STOP_CUTOFF_DEFAULTS, authorize, isAbortRequestText, hasActiveRun,
  hasControlCommand, clock = Date.now, timeoutMs = DEVELOPMENT_AUTH_TIMEOUT_MS, logger } = {}) {
  const channels = taskChannels(config), channelIds = channels.map(channel => channel.channelId);
  // records: sessionKey -> dispatched human messages; cutoffs: sessionKey -> every live stop (never replaced).
  const records = new Map(), cutoffs = new Map(), verdicts = new Map(), cancelled = new Map(), byMessage = new Map(), awaitingReply = new Map();
  const active = new Map(), idle = new Map(), floors = new Map();
  let seq = 0;
  const log = (phase, fields) => logger?.info?.(`rein_acp_stop_cutoff ${JSON.stringify({ phase, ...fields })}`);
  const prune = now => {
    for (const [sessionKey, list] of records) {
      const live = list.filter(item => now - item.at < KEEP_MS);
      if (live.length) records.set(sessionKey, live); else records.delete(sessionKey);
    }
    for (const map of [verdicts, cancelled, byMessage]) for (const [key, value] of map) if (now - value.at >= KEEP_MS) map.delete(key);
    for (const [key, value] of awaitingReply) if (now - value.at >= KEEP_MS) awaitingReply.delete(key);
  };
  const removeCutoff = (sessionKey, cutoff, reason) => {
    const list = cutoffs.get(sessionKey);
    if (!list?.includes(cutoff)) return;
    const rest = list.filter(item => item !== cutoff);
    if (rest.length) cutoffs.set(sessionKey, rest); else cutoffs.delete(sessionKey);
    log('removed', { reason, sessionKey, stopper: cutoff.stopper, messageId: cutoff.messageId });
  };
  // The stopper's current membership, checked once per stop and never cached across stops.
  const member = async source => {
    let timer;
    try {
      if (!nativeId(source.senderId) || !developmentChannelFor({ developmentChannels: channels }, source)) return false;
      return await Promise.race([
        Promise.resolve().then(() => authorize(source)).then(value => value === true).catch(() => false),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
      ]);
    } catch { return false; } finally { clearTimeout(timer); }
  };
  const liveCutoffs = (sessionKey, now) => {
    const idleAt = idle.get(sessionKey)?.at;
    for (const cutoff of [...(cutoffs.get(sessionKey) ?? [])])
      if (now - cutoff.at >= STOP_CUTOFF_MAX_MS || (idleAt !== undefined && idleAt >= cutoff.at && now - idleAt >= STOP_CUTOFF_IDLE_MS))
        removeCutoff(sessionKey, cutoff, 'expired');
    return cutoffs.get(sessionKey) ?? [];
  };
  async function verdict(event, ctx) {
    const sessionKey = ctx.sessionKey, now = clock();
    prune(now);
    // Every controller turn start: records already in history ran or were steered; they never match again.
    const stored = storedMessageIds(event?.messages), list = records.get(sessionKey) ?? [];
    for (const item of list) if (!item.consumed && item.ids.some(id => stored.has(id))) item.consumed = true;
    // A new turn in the session: an earlier cancelled turn's reply (routeReply, no runId) is no longer awaited.
    if (awaitingReply.get(sessionKey)?.runId !== ctx.runId) awaitingReply.delete(sessionKey);
    const human = humanShaped(ctx), collected = collectedTurn(ctx);
    const live = liveCutoffs(sessionKey, now);
    if ((!human && !collected) || !live.length) return false;
    const valid = [];
    for (const [index, ok] of (await Promise.all(live.map(cutoff => cutoff.member))).entries()) if (ok) valid.push(live[index]);
    if (!valid.length) return false;
    const covers = item => valid.some(cutoff => item.seq < cutoff.seq && item.seq > cutoff.floor);
    const pending = list.filter(item => !item.consumed && covers(item));
    const taken = human ? pending.filter(item => item.senderId === ctx.senderId).slice(0, 1) : pending;
    for (const item of taken) item.consumed = true;
    const inScope = item => valid.some(cutoff => item.seq < cutoff.seq && item.seq > cutoff.floor &&
      (options.scope === 'session' || (options.scope === 'requester' && item.senderId === cutoff.stopper)));
    if (!taken.some(inScope)) return false;
    const run = { runId: ctx.runId, sessionKey, at: now, mode: options.cancelledTurn, replied: false,
      senderIds: new Set(taken.map(item => item.senderId)), messageIds: taken.flatMap(item => item.ids) };
    cancelled.set(ctx.runId, run);
    for (const id of run.messageIds) byMessage.set(id, run);
    awaitingReply.set(sessionKey, run);
    log('cancelled', { sessionKey, runId: ctx.runId, senderId: ctx.senderId ?? null, collected, mode: options.cancelledTurn });
    return true;
  }
  /** The verdict for this run, decided once (attempt retries and the before_agent_run fallback reuse it). */
  const decide = (event, ctx) => {
    if (typeof ctx?.sessionKey !== 'string' || typeof ctx.runId !== 'string') return Promise.resolve(false);
    let entry = verdicts.get(ctx.runId);
    if (!entry) { entry = { at: clock(), result: verdict(event, ctx).catch(() => false) }; verdicts.set(ctx.runId, entry); }
    return entry.result;
  };
  const enforce = (run, event) => {
    if (run.mode === 'silent') return { cancel: true, reason: 'Turn cancelled by a stop (silent).' };
    if (event?.kind !== 'final' || run.replied || !textOnly(event.payload)) return { cancel: true, reason: 'Turn cancelled by a stop; one notice only.' };
    run.replied = true;
    return { payload: { ...event.payload, text: STOP_CUTOFF_NOTICE } };
  };
  return {
    options,
    /** before_dispatch (priority 1001, never claims): a stop word in a task-channel session with an active run. */
    beforeDispatch(event, ctx) {
      const sessionKey = ctx?.sessionKey ?? event?.sessionKey, senderId = ctx?.senderId ?? event?.senderId;
      if ((ctx?.channelId ?? event?.channel) !== 'slack' || event?.isGroup !== true || typeof sessionKey !== 'string' || !senderId ||
          (ctx?.accountId !== undefined && ctx.accountId !== config.channel.accountId)) return;
      let stop = false;
      try { stop = isAbortRequestText(stopText(event?.content)) === true; } catch { stop = false; }
      if (!stop) return;
      const list = records.get(sessionKey);
      let running = false;
      try { running = Boolean(hasActiveRun(sessionKey)); } catch { running = false; }
      if (!list?.length || !running) return;
      const now = clock(), channelId = list.at(-1).channelId;
      const cutoff = { seq: ++seq, at: now, stopper: senderId, messageId: ctx?.messageId ?? event?.messageId, floor: floors.get(sessionKey) ?? 0 };
      cutoff.member = member({ runId: `stop:${cutoff.messageId ?? cutoff.seq}`, agentId: config.channel.agentId, sessionKey, channel: 'slack',
        accountId: config.channel.accountId, senderId, chatId: channelId, trigger: 'user', messageProvider: 'slack',
        channelContext: { chat: { id: channelId }, sender: { id: senderId } } });
      // Only this cutoff is removed when its own stopper is not a current member.
      void cutoff.member.then(ok => { if (!ok) removeCutoff(sessionKey, cutoff, 'stopper_membership'); });
      cutoffs.set(sessionKey, [...(cutoffs.get(sessionKey) ?? []), cutoff].slice(-16));
      log('recorded', { sessionKey, stopper: senderId, messageId: cutoff.messageId });
    },
    /** reply_dispatch (priority 10000, agent dispatch, never claims): this stop message was not claimed, so it stopped nothing. */
    stopReachedDispatch(event) {
      const ctx = event?.ctx, sessionKey = event?.sessionKey ?? ctx?.SessionKey;
      for (const cutoff of [...(cutoffs.get(sessionKey) ?? [])])
        if (cutoff.messageId !== undefined && [ctx?.MessageSid, ctx?.MessageSidFull].includes(cutoff.messageId)) removeCutoff(sessionKey, cutoff, 'not_claimed');
    },
    /** reply_dispatch (lowest priority, with #361): a human task-channel message reached agent dispatch. */
    reachedDispatch(event) {
      const ctx = event?.ctx, sessionKey = event?.sessionKey ?? ctx?.SessionKey;
      if (ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || ctx.AccountId !== config.channel.accountId ||
          typeof sessionKey !== 'string' || !nativeId(ctx.SenderId) || ctx.SenderIsBot || ctx.SenderIsSelf ||
          (ctx.InboundEventKind !== undefined && ctx.InboundEventKind !== 'user_request') ||
          (ctx.InputProvenance && ctx.InputProvenance.kind !== 'external_user') || !channelIds.includes(ctx.NativeChannelId) ||
          commandTurn(ctx, hasControlCommand)) return;
      const now = clock();
      prune(now);
      const list = records.get(sessionKey) ?? [];
      list.push({ seq: ++seq, at: now, senderId: ctx.SenderId, channelId: ctx.NativeChannelId,
        ids: [ctx.MessageSid, ctx.MessageSidFull].filter(id => typeof id === 'string' && id) });
      records.set(sessionKey, list.slice(-64));
    },
    /** before_prompt_build of the controller agent (runs first on 11.13): no tools and only the cancellation prompt. */
    async beforePromptBuild(event, ctx) {
      return await decide(event, ctx) ? { toolsAllow: [], prependContext: PROMPTS[cancelled.get(ctx.runId).mode] } : undefined;
    },
    /** before_agent_run of the controller agent: the fallback when no prompt build decided this run. */
    beforeAgentRun: (event, ctx) => decide(event, ctx),
    cancelledRun: runId => cancelled.has(runId),
    /** before_tool_call: every tool is blocked in a cancelled turn. */
    beforeToolCall(ctx) {
      return cancelled.has(ctx?.runId) ? { block: true,
        blockReason: 'This request was cancelled by a stop in this thread. Do not call tools and do not retry; end the turn.' } : undefined;
    },
    /** reply_payload_sending: the cancelled turn's reply is exactly the notice (or dropped), with or without a runId. */
    replyPayloadSending(event, ctx) {
      const runId = event?.runId ?? ctx?.runId;
      let run;
      if (runId) run = cancelled.get(runId);
      else if (ctx?.messageId) run = byMessage.get(ctx.messageId);
      else {
        const waiting = awaitingReply.get(event?.sessionKey ?? ctx?.sessionKey);
        if (waiting && (!ctx?.senderId || waiting.senderIds.has(ctx.senderId))) run = waiting;
      }
      return run ? enforce(run, event) : undefined;
    },
    runStarted(ctx) {
      if (typeof ctx?.runId !== 'string' || typeof ctx.sessionKey !== 'string') return;
      const set = active.get(ctx.sessionKey) ?? new Set(), was = idle.get(ctx.sessionKey), now = clock();
      // A new busy period starts after 30 s idle: records dispatched before it (allowing the trigger message's
      // dispatch-to-run latency) are never candidates, even if history no longer shows them.
      if (!set.size && (!was || now - was.at >= STOP_CUTOFF_IDLE_MS)) {
        const before = (records.get(ctx.sessionKey) ?? []).filter(item => item.at < now - BUSY_START_SLACK_MS).map(item => item.seq);
        floors.set(ctx.sessionKey, Math.max(was?.seq ?? 0, ...before));
      }
      set.add(ctx.runId);
      active.set(ctx.sessionKey, set);
      idle.delete(ctx.sessionKey);
    },
    runEnded(ctx) {
      const set = active.get(ctx?.sessionKey);
      if (!set?.delete(ctx.runId)) return;
      if (!set.size) { active.delete(ctx.sessionKey); idle.set(ctx.sessionKey, { at: clock(), seq }); }
    },
    /** Test and diagnostics view. */
    cutoffsFor: sessionKey => [...(cutoffs.get(sessionKey) ?? [])],
    cutoffFor: sessionKey => cutoffs.get(sessionKey)?.at(-1),
  };
}
