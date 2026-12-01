// Cancel human turns queued before "@Nori stop" (#330 item 2).
//
// rein-run-stop aborts a session's active run when an admitted participant sends a native stop word, but
// a plugin cannot clear that session's queued follow-ups or write the native abort cutoff (both are
// host-internal on OpenClaw 2026.11.13). With queued follow-ups admitted as human turns (#324), a
// "change task X" queued before the stop still ran after it. rein-acp now keeps its own per-session cutoff
// and cancels those turns itself. It shares no state with rein-run-stop: it detects the stop with the same
// native isAbortRequestText check (#330 Q5).
//
// Stop: a before_dispatch observer at priority 1001 (just ahead of rein-run-stop's 1000; it never claims)
// sees a group Slack message whose mention-stripped text is a native stop word, in a task-channel session
// with an active run. It records a cutoff and starts the stopper's membership check without delaying the
// stop. If the same message then reaches reply_dispatch (observer at 10000, the highest), no plugin
// claimed it as a stop and the cutoff is discarded. Native fast abort (command-authorized senders) never
// reaches before_dispatch and keeps its own native cutoff.
//
// Which turns were queued before the stop: every human message that reached agent dispatch in a task
// channel is recorded (index.ts's lowest-priority reply_dispatch observer). On 11.13 a queued message is
// stored only when its own turn is adopted, and before_agent_run's history excludes the current turn, so
// at a turn's start the candidates are the records from before the cutoff whose Slack message ID
// (__openclaw.transport.messageId) is not yet in that history: messages that already ran, or were steered
// into the aborted run, are already stored and drop out. A human turn takes its sender's oldest candidate
// (follow-ups drain in order). A collected turn without a sender (queue/drain.ts) takes them all and is
// cancelled if any of them is in scope: it fails closed.
//
// Options (plugin config `stopCutoff`, validated in runtime.mjs; defaults are the owner's #330 Q2/Q3 decision):
// - scope "requester" (default): only the stopper's own queued turns are cancelled; other members' queued
//   turns run as normal. This differs from native fast abort, which clears the whole session's queue.
//   "session": every member's queued turns, like native fast abort.
// - cancelledTurn "notice" (default): the turn runs with no tools and replies the owner's one line; "silent":
//   no tools and no reply. A before_agent_run block would post "Your message could not be sent" on 11.13,
//   so the turn still runs, narrowed like #350's stale review wake.
//
// Fail closed: the cutoff applies only when the stopper is a current member (a failed, thrown or timed-out
// check means no cutoff, so nobody can cancel others' work unverified); an ambiguous turn is cancelled.
// Identity comes only from host fields. Records are memory-only: a restart drops them.
import { DEVELOPMENT_AUTH_TIMEOUT_MS, developmentChannelFor } from '@rein-protocol/slack-trust/slack-development';
import { taskChannels, STOP_CUTOFF_DEFAULTS } from './runtime.mjs';

export const STOP_CUTOFF_PRIORITY = 1001;
export const STOP_SEEN_PRIORITY = 10_000;
export const STOP_CUTOFF_IDLE_MS = 30_000;
export const STOP_CUTOFF_MAX_MS = 30 * 60_000;
export const STOP_CUTOFF_NOTICE = '已被 stop 取消，如仍需要请重发';
const KEEP_MS = 3_600_000;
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
  const records = new Map(), cutoffs = new Map(), cancelled = new Map(), active = new Map(), idleSince = new Map();
  let seq = 0;
  const prune = now => {
    for (const [sessionKey, list] of records) {
      const live = list.filter(item => now - item.at < KEEP_MS);
      if (live.length) records.set(sessionKey, live); else records.delete(sessionKey);
    }
    for (const [runId, run] of cancelled) if (now - run.at >= KEEP_MS) cancelled.delete(runId);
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
  const liveCutoff = (sessionKey, now) => {
    const cutoff = cutoffs.get(sessionKey);
    if (!cutoff) return;
    const idle = idleSince.get(sessionKey);
    if (now - cutoff.at >= STOP_CUTOFF_MAX_MS || (idle !== undefined && idle >= cutoff.at && now - idle >= STOP_CUTOFF_IDLE_MS)) {
      cutoffs.delete(sessionKey);
      return;
    }
    return cutoff;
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
      const cutoff = { seq: ++seq, at: now, senderId, messageId: ctx?.messageId ?? event?.messageId, channelId };
      cutoff.member = member({ runId: `stop:${cutoff.messageId ?? cutoff.seq}`, agentId: config.channel.agentId, sessionKey, channel: 'slack',
        accountId: config.channel.accountId, senderId, chatId: channelId, trigger: 'user', messageProvider: 'slack',
        channelContext: { chat: { id: channelId }, sender: { id: senderId } } });
      cutoffs.set(sessionKey, cutoff);
      logger?.info?.(`rein_acp_stop_cutoff ${JSON.stringify({ phase: 'recorded', sessionKey, senderId, messageId: cutoff.messageId })}`);
    },
    /** reply_dispatch (priority 10000, never claims): the stop message was not claimed as a stop, so no stop happened. */
    stopReachedDispatch(event) {
      const ctx = event?.ctx, sessionKey = event?.sessionKey ?? ctx?.SessionKey, cutoff = cutoffs.get(sessionKey);
      if (cutoff?.messageId !== undefined && [ctx?.MessageSid, ctx?.MessageSidFull].includes(cutoff.messageId)) {
        cutoffs.delete(sessionKey);
        logger?.info?.(`rein_acp_stop_cutoff ${JSON.stringify({ phase: 'discarded', sessionKey, messageId: cutoff.messageId })}`);
      }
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
    /**
     * before_agent_run of the controller agent, before admission: decide whether this turn was queued before a
     * stop. Returns true when it is cancelled. Every human turn consumes its own record, admitted or not.
     */
    async beforeAgentRun(event, ctx) {
      const sessionKey = ctx?.sessionKey, now = clock();
      if (typeof sessionKey !== 'string' || typeof ctx.runId !== 'string') return false;
      const cutoff = liveCutoff(sessionKey, now);
      const human = humanShaped(ctx), collected = collectedTurn(ctx);
      if (!cutoff || (!human && !collected)) return false;
      const stored = storedMessageIds(event?.messages);
      const pending = (records.get(sessionKey) ?? []).filter(item => item.seq < cutoff.seq && !item.consumed && !item.ids.some(id => stored.has(id)));
      const taken = human ? pending.filter(item => item.senderId === ctx.senderId).slice(0, 1) : pending;
      for (const item of taken) item.consumed = true;
      if (!taken.some(item => options.scope === 'session' || (options.scope === 'requester' && item.senderId === cutoff.senderId))) return false;
      if (!await cutoff.member) {
        if (cutoffs.get(sessionKey) === cutoff) cutoffs.delete(sessionKey);
        logger?.info?.(`rein_acp_stop_cutoff ${JSON.stringify({ phase: 'ignored', reason: 'stopper_membership', sessionKey })}`);
        return false;
      }
      cancelled.set(ctx.runId, { sessionKey, at: now, mode: options.cancelledTurn, replied: false });
      logger?.info?.(`rein_acp_stop_cutoff ${JSON.stringify({ phase: 'cancelled', sessionKey, runId: ctx.runId,
        senderId: ctx.senderId ?? null, collected, mode: options.cancelledTurn })}`);
      return true;
    },
    cancelledRun: runId => cancelled.has(runId),
    /** before_prompt_build: a cancelled turn gets no tools and only the cancellation instruction. */
    beforePromptBuild(ctx) {
      const run = cancelled.get(ctx?.runId);
      return run ? { toolsAllow: [], prependContext: PROMPTS[run.mode] } : undefined;
    },
    /** before_tool_call: every tool is blocked in a cancelled turn. */
    beforeToolCall(ctx) {
      return cancelled.has(ctx?.runId) ? { block: true,
        blockReason: 'This request was cancelled by a stop in this thread. Do not call tools and do not retry; end the turn.' } : undefined;
    },
    /** reply_payload_sending: where the host passes the run ID, the reply is made exact (notice) or dropped (silent). */
    replyPayloadSending(event) {
      const run = cancelled.get(event?.runId);
      if (!run) return;
      if (run.mode === 'silent') return { cancel: true, reason: 'Turn cancelled by a stop (silent).' };
      if (event.kind !== 'final' || run.replied || !textOnly(event.payload)) return { cancel: true, reason: 'Turn cancelled by a stop; one notice only.' };
      run.replied = true;
      return { payload: { ...event.payload, text: STOP_CUTOFF_NOTICE } };
    },
    runStarted(ctx) {
      if (typeof ctx?.runId !== 'string' || typeof ctx.sessionKey !== 'string') return;
      if (!active.has(ctx.sessionKey)) active.set(ctx.sessionKey, new Set());
      active.get(ctx.sessionKey).add(ctx.runId);
      idleSince.delete(ctx.sessionKey);
    },
    runEnded(ctx) {
      const set = active.get(ctx?.sessionKey);
      if (!set?.delete(ctx.runId)) return;
      if (!set.size) { active.delete(ctx.sessionKey); idleSince.set(ctx.sessionKey, clock()); }
    },
    /** Test and diagnostics view. */
    cutoffFor: sessionKey => cutoffs.get(sessionKey),
  };
}
