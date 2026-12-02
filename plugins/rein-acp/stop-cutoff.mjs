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
// with an active session operation (any runner). It adds a cutoff for that stopper and starts the stopper's membership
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
// - every human turn consumes its own record, cutoff or not: the exact record when before_message_write saw
//   the turn's Slack ID (a direct turn; 11.13 writes a queued follow-up under the host's source-turn hash
//   instead), otherwise the sender's oldest (follow-ups drain in order). A same-sender collected prompt takes
//   all of that sender's records; a collected turn without a sender (queue/drain.ts) takes everyone's;
// - only records dispatched in the stopped run's busy period (since the session was last idle for 30 min,
//   allowing the first message's dispatch-to-run latency) count, so older records lost to history
//   truncation, or refused by the host after reply_dispatch, cannot match;
// - a turn is cancelled if a record it took is covered by a verified cutoff in scope (fail closed for a
//   collected turn). A cutoff ends once every record it covers is consumed, or at a 6 h memory cap.
//
// When: on 11.13 before_prompt_build runs before before_agent_run (embedded attempt-prompt-phase.ts and the
// CLI runner alike), so the verdict is made in before_prompt_build, once per runId (an attempt retry gets the
// same verdict), with before_agent_run as the fallback. A cancelled turn gets toolsAllow [] and every tool
// call blocked, plus the cancellation prompt. Its reply is enforced in reply_payload_sending without relying
// on a runId: by runId when the host passes one, otherwise by the cancelled message's ID (inbound dispatcher
// context) or, on routeReply (sessionKey and requester, no message ID), by the session's cancelled turn and
// requester while it runs and for 30 s after. A reply without a sender, or from a run decided not cancelled,
// is never touched.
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
// Fail-open limits: a restart drops every record and cutoff (memory only); the 6 h cap ends a cutoff whose
// queued turns have not started by then; each session keeps its last 64 records and 16 cutoffs; a queued turn
// reaching prompt build more than 30 min after the session went idle starts a new busy period; slow preparation of
// the first turn after idle (over BUSY_START_SLACK_MS) drops records dispatched meanwhile below the floor; a stalled
// cancelled turn's guidance handed to the sender's next real request is countered only in the prompt (upstream
// openclaw/openclaw#210257); a cancelled direct turn that stalls between its user-turn write and prompt build has no
// verdict and is recovered with tools (queued turns never arm a recovery on 11.13: only a direct turn's own dispatch
// does, agent-runner-run.ts); under queue mode "interrupt" or a reset, any run that starts between the stall and the
// front-queued recovery unmatches it, unless the stalled turn's own Slack ID is its sender's newest message.
import { DEVELOPMENT_AUTH_TIMEOUT_MS, developmentChannelFor } from '@rein-protocol/slack-trust/slack-development';
import { taskChannels, STOP_CUTOFF_DEFAULTS } from './runtime.mjs';

export const STOP_CUTOFF_PRIORITY = 1001;
export const STOP_SEEN_PRIORITY = 10_000;
// A busy period ends after this much idle. Long enough that a queued turn slow to reach prompt build stays in
// the stopped period (fail closed): 11.13's preflight compaction runs before a queued turn's prompt build and may
// take up to 30 min (compaction-safety-timeout.ts). Only turns without an exact Slack ID pay for it, and at
// most with one extra cancel notice.
export const STOP_CUTOFF_IDLE_MS = 30 * 60_000;
// 11.13's stalled-turn recovery (stalled-turn-recovery.ts): a dedicated rerun of a stalled turn (queued at the
// front, keeping the source's sender), or guidance attached to the sender's next queued request. A cancelled turn
// that delivered no notice is the source of at most one recovery or one neutralised handoff, within this window after
// it ended (a stall abort takes 5 min or more, and the recovery's own preflight compaction up to 30 min), when its own
// Slack ID is its sender's newest message in the recovery's history, or else when it is the session's most recently
// started run (counted from its cancel verdict).
export const STALLED_RECOVERY_SOURCE = 'stalled-turn-recovery';
export const STOP_CUTOFF_RECOVERY_MS = 60 * 60_000;
// Hard cap for memory only: a cutoff otherwise ends once every record it covers has been consumed.
export const STOP_CUTOFF_MAX_MS = 6 * 3_600_000;
export const STOP_CUTOFF_REPLY_GRACE_MS = 30_000;
// The routeReply fallback never outlives this, even when agent_end is missed.
export const STOP_CUTOFF_REPLY_MAX_MS = 10 * 60_000;
// A cancelled verdict whose run never started is reused this long (defense in depth: on 11.13 re-adoption under a
// new runId happens only before prompt build, followup-runner.ts executionEntered / drain.ts retries).
export const STOP_CUTOFF_PENDING_MS = 5 * 60_000;
export const COLLECTED_PROMPT_TITLE = '[Queued messages while agent was busy]';
export const STOP_CUTOFF_NOTICE = '已被 stop 取消，如仍需要请重发';
const KEEP_MS = STOP_CUTOFF_MAX_MS;
const BUSY_START_SLACK_MS = DEVELOPMENT_AUTH_TIMEOUT_MS + 5_000;
const CANCELLED = 'This message was sent before a stop in this thread, so it is cancelled and must not be acted on. Do not call any tool.';
const PROMPTS = {
  notice: `${CANCELLED} Reply with exactly this one line and nothing else: "${STOP_CUTOFF_NOTICE}"`,
  silent: `${CANCELLED} Reply with exactly NO_REPLY.`,
};
const NEUTRALISE_RECOVERY = 'An earlier request in this thread was cancelled by a stop and was interrupted before it answered. ' +
  'If you are told to continue an interrupted turn or the user\'s request from the transcript, that refers to the cancelled ' +
  'request: do not continue, retry or investigate it. Answer only this newest message. If this newest message asks for it ' +
  'again, handle it as a new request.';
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
/**
 * The Slack message ID of the newest user message in this turn's history from `senderId` (any sender when
 * undefined), if it carries one (a direct turn; 11.13 records the sender as __openclaw.senderId).
 */
const newestUserMessageId = (messages, senderId) => {
  const list = Array.isArray(messages) ? messages : [];
  for (let index = list.length - 1; index >= 0; index--) {
    const message = list[index];
    if (message?.role !== 'user' || (senderId !== undefined && message.__openclaw?.senderId !== senderId)) continue;
    const id = message.__openclaw?.transport?.messageId;
    return typeof id === 'string' && id ? id : undefined;
  }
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
  const active = new Map(), idle = new Map(), floors = new Map(), lastWrite = new Map(), pendingCancel = new Map(), neutralise = new Map();
  // sessionKey -> { runId, at }: the session's most recently started (or cancelled) run.
  const lastStarted = new Map();
  const senderKey = (sessionKey, senderId) => JSON.stringify([sessionKey, senderId ?? null]);
  // A new busy period starts at the first turn after 30 min idle: records dispatched before it (allowing the
  // trigger message's dispatch-to-run latency) are never candidates, even if history no longer shows them.
  // Advanced at the verdict, which runs before the turn starts, and again at runStarted.
  const advanceFloor = (sessionKey, now) => {
    if (active.get(sessionKey)?.size) return;
    const was = idle.get(sessionKey);
    if (was && now - was.at < STOP_CUTOFF_IDLE_MS) return;
    const before = (records.get(sessionKey) ?? []).filter(item => item.at < now - BUSY_START_SLACK_MS).map(item => item.seq);
    floors.set(sessionKey, Math.max(floors.get(sessionKey) ?? 0, was?.seq ?? 0, ...before));
  };
  // A cancelled verdict stays pending for its (session, sender) until that run starts, is refused at admission,
  // ends, or STOP_CUTOFF_PENDING_MS passes.
  const settle = ctx => {
    for (const [key, run] of pendingCancel) if (run.runId === ctx?.runId) pendingCancel.delete(key);
  };
  let seq = 0;
  const log = (phase, fields) => logger?.info?.(`rein_acp_stop_cutoff ${JSON.stringify({ phase, ...fields })}`);
  const prune = now => {
    for (const [sessionKey, list] of records) {
      const live = list.filter(item => now - item.at < KEEP_MS);
      if (live.length) records.set(sessionKey, live); else records.delete(sessionKey);
    }
    for (const map of [verdicts, cancelled, byMessage, lastStarted, neutralise]) for (const [key, value] of map) if (now - value.at >= KEEP_MS) map.delete(key);
    for (const [key, value] of awaitingReply) if (now - value.at >= KEEP_MS || (value.until !== undefined && now >= value.until)) awaitingReply.delete(key);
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
  const covered = (item, cutoff) => item.seq < cutoff.seq && item.seq > cutoff.floor;
  // A cutoff ends once every record it covers has been consumed (each queued turn has started), or at the
  // memory cap. No idle or 30-minute expiry: a slow drain must not let a pre-stop turn run.
  const liveCutoffs = (sessionKey, now) => {
    const list = records.get(sessionKey) ?? [], floor = floors.get(sessionKey) ?? 0;
    for (const cutoff of [...(cutoffs.get(sessionKey) ?? [])]) {
      if (now - cutoff.at >= STOP_CUTOFF_MAX_MS) removeCutoff(sessionKey, cutoff, 'memory_cap');
      // Records below the current busy-period floor (dropped or never run) no longer keep a cutoff alive.
      else if (!list.some(item => !item.consumed && item.seq > floor && covered(item, cutoff))) removeCutoff(sessionKey, cutoff, 'drained');
    }
    return cutoffs.get(sessionKey) ?? [];
  };
  async function verdict(event, ctx) {
    const sessionKey = ctx.sessionKey, now = clock();
    prune(now);
    // Every controller turn start: records whose Slack ID is in history ran or were steered; they never match again.
    // (11.13 stores a queued follow-up under the host's source-turn hash instead, so those are consumed below.)
    const stored = storedMessageIds(event?.messages), list = records.get(sessionKey) ?? [];
    const newlyStored = [];
    for (const item of list) if (!item.consumed && item.ids.some(id => stored.has(id))) { item.consumed = true; newlyStored.push(item); }
    // The user turn 11.13 wrote just before this prompt build, when it carries the Slack ID (a direct turn).
    const written = lastWrite.get(sessionKey);
    lastWrite.delete(sessionKey);
    // A new turn in the session: an earlier cancelled turn's reply (routeReply, no runId) is no longer awaited.
    if (awaitingReply.get(sessionKey)?.runId !== ctx.runId) awaitingReply.delete(sessionKey);
    // The stalled cancelled turn a recovery (or handoff) can come from: the session's most recently started run,
    // cancelled, with no notice delivered and not yet used. 11.13 keeps the source's sender on the recovery; a
    // recovery without a sender matches any such source (fail closed).
    const usable = (run, senderId) => run && run.runId !== ctx.runId && !run.delivered && !run.recovered && !run.recovery &&
      (senderId === undefined || run.senderIds.has(senderId)) && now - (run.endedAt ?? run.at) < STOP_CUTOFF_RECOVERY_MS;
    const recoverable = senderId => {
      const run = cancelled.get(lastStarted.get(sessionKey)?.runId);
      return usable(run, senderId) ? run : undefined;
    };
    if (ctx.inputProvenance?.kind === 'internal_system' && ctx.inputProvenance?.sourceTool === STALLED_RECOVERY_SOURCE) {
      const recoveryKey = JSON.stringify([sessionKey, ctx.senderId ?? null, 'recovery']);
      // A recovery re-adopted under a new runId before it started reuses its cancelled verdict (defense in depth).
      for (const [key, run] of pendingCancel) if (now - run.at >= STOP_CUTOFF_PENDING_MS) pendingCancel.delete(key);
      const reused = pendingCancel.get(recoveryKey);
      // 11.13 arms a recovery only after the stalled turn's user message was persisted, so that message is the
      // newest one from the recovery's sender in its history (a later message of that sender would be newer).
      // When it is a direct turn's Slack ID that belongs to an undelivered cancelled run, that run is the source,
      // whatever ran in between: any run that starts between the stall and the recovery (under queue mode
      // "interrupt" or after a reset) moves lastStarted.
      const newest = newestUserMessageId(event?.messages, ctx.senderId), byId = newest ? byMessage.get(newest) : undefined;
      let source = usable(byId, ctx.senderId) ? byId : undefined;
      if (!source && !reused) {
        source = recoverable(ctx.senderId);
        if (!source) return false;
        // A same-sender record dispatched after the source ended, and first stored now, is a later request of that
        // sender that stalled before its prompt build (its recovery is its answer). A record dispatched before
        // the source ended may have been steered into the source itself, so it does not exempt the recovery; with
        // no known end, the recovery is cancelled (fail closed).
        if (ctx.senderId !== undefined && source.endedAt !== undefined &&
            newlyStored.some(item => item.senderId === ctx.senderId && item.at > source.endedAt)) return false;
      }
      if (source) source.recovered = true;
      const run = { runId: ctx.runId, sessionKey, at: now, mode: source?.mode ?? reused.mode, replied: false, recovery: true,
        senderIds: new Set(ctx.senderId === undefined ? (source ?? reused).senderIds : [ctx.senderId]), messageIds: [], taken: [] };
      cancelled.set(ctx.runId, run);
      if (reused) pendingCancel.delete(recoveryKey);
      pendingCancel.set(recoveryKey, run);
      // Its routeReply (session and requester, no message ID) is enforced like the cancelled turn's.
      awaitingReply.set(sessionKey, run);
      log('recovery_cancelled', { sessionKey, runId: ctx.runId, source: source?.runId ?? 'reused' });
      return true;
    }
    const human = humanShaped(ctx), collected = collectedTurn(ctx);
    if (!human && !collected) return false;
    // 11.13 may hand the recovery guidance to the sender's next queued request instead (into its inbound
    // context, which hooks do not see): that turn is a real request and keeps its tools, but is told once not
    // to continue the cancelled one.
    // Turns in a session are serialized, so the source is not running while this turn builds its prompt.
    const handoff = human ? recoverable(ctx.senderId) : undefined;
    if (handoff) { handoff.recovered = true; neutralise.set(ctx.runId, { at: now }); }
    advanceFloor(sessionKey, now);
    // Every human turn consumes its own record, cutoff or not: the exact one when the host wrote its Slack ID,
    // otherwise the sender's oldest (follow-ups drain in order). A same-sender collected prompt
    // (queue/drain.ts) carries all of that sender's queued messages; a mixed collected turn carries everyone's.
    const floor = floors.get(sessionKey) ?? 0, open = list.filter(item => !item.consumed && item.seq > floor);
    const exact = human && written?.id ? open.find(item => item.senderId === ctx.senderId && item.ids.includes(written.id)) : undefined;
    const sameSenderCollected = human && typeof event?.prompt === 'string' && event.prompt.trimStart().startsWith(COLLECTED_PROMPT_TITLE);
    const own = open.filter(item => item.senderId === ctx.senderId);
    // Fail closed: the same queued turn re-run under a new runId (queue/drain.ts retries, source-turn-id.ts)
    // must not consume another record. A cancelled verdict that never started is reused instead.
    for (const [key, run] of pendingCancel) if (now - run.at >= STOP_CUTOFF_PENDING_MS) pendingCancel.delete(key);
    // A collected turn reuses only a collected (no-sender) pending verdict, never another sender's.
    const pending = exact ? undefined : pendingCancel.get(senderKey(sessionKey, collected ? undefined : ctx.senderId));
    if (pending) {
      pendingCancel.delete(senderKey(sessionKey, pending.pendingSender));
      // A collected prompt also carries the other queued messages it drained: consume them with it.
      const drained = collected ? open : sameSenderCollected ? own : [];
      for (const item of drained) item.consumed = true;
      return markCancelled(ctx, [...new Set([...pending.taken, ...drained])], now, collected, 'reused');
    }
    const taken = collected ? open : exact ? [exact] : sameSenderCollected ? own : own.slice(0, 1);
    for (const item of taken) item.consumed = true;
    const live = cutoffs.get(sessionKey) ?? [];
    if (!live.length || !taken.length) { liveCutoffs(sessionKey, now); return false; }
    const valid = [];
    for (const [index, ok] of (await Promise.all(live.map(cutoff => cutoff.member))).entries()) if (ok) valid.push(live[index]);
    const inScope = item => valid.some(cutoff => covered(item, cutoff) &&
      (options.scope === 'session' || (options.scope === 'requester' && item.senderId === cutoff.stopper)));
    const cancel = taken.some(inScope);
    liveCutoffs(sessionKey, now);
    if (!cancel) return false;
    return markCancelled(ctx, taken, now, collected, 'cancelled');
  }
  function markCancelled(ctx, taken, now, collected, phase) {
    const sessionKey = ctx.sessionKey;
    const run = { runId: ctx.runId, sessionKey, at: now, mode: options.cancelledTurn, replied: false, taken, pendingSender: ctx.senderId,
      senderIds: new Set(taken.map(item => item.senderId)), messageIds: taken.flatMap(item => item.ids) };
    cancelled.set(ctx.runId, run);
    for (const id of run.messageIds) byMessage.set(id, run);
    awaitingReply.set(sessionKey, run);
    pendingCancel.set(senderKey(sessionKey, ctx.senderId), run);
    // Turns in a session are serialized: the cancelled turn is the session's current run from its verdict on, even
    // if it stalls before before_agent_run (runStarted), so its recovery can still find it.
    lastStarted.set(sessionKey, { runId: ctx.runId, at: now });
    log(phase, { sessionKey, runId: ctx.runId, senderId: ctx.senderId ?? null, collected, mode: options.cancelledTurn });
    return true;
  }
  /**
   * The verdict for this runId, decided once: an attempt retry under the same runId and the before_agent_run
   * fallback reuse it. A re-run under a new runId reuses a pending cancelled verdict (see pendingCancel).
   */
  const decide = (event, ctx) => {
    if (typeof ctx?.sessionKey !== 'string' || typeof ctx.runId !== 'string') return Promise.resolve(false);
    let entry = verdicts.get(ctx.runId);
    if (!entry) {
      entry = { at: clock() };
      entry.result = verdict(event, ctx).catch(() => false).then(value => { entry.value = value; return value; });
      verdicts.set(ctx.runId, entry);
    }
    return entry.result;
  };
  const enforce = (run, event) => {
    if (run.mode === 'silent') return { cancel: true, reason: 'Turn cancelled by a stop (silent).' };
    if (event?.kind !== 'final' || run.replied || !textOnly(event.payload)) return { cancel: true, reason: 'Turn cancelled by a stop; one notice only.' };
    run.replied = true;
    run.delivered = true;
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
      if (await decide(event, ctx)) return { toolsAllow: [], prependContext: PROMPTS[cancelled.get(ctx.runId).mode] };
      // Not cancelled, but handed a cancelled turn's recovery guidance: a counter-instruction (prompt-level only).
      if (neutralise.has(ctx?.runId)) return { prependContext: NEUTRALISE_RECOVERY };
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
      const runId = event?.runId ?? ctx?.runId, messageId = ctx?.messageId;
      // A run this plugin decided not to cancel is never touched.
      if (runId && verdicts.get(runId)?.value === false) return;
      let run = runId ? cancelled.get(runId) : undefined;
      if (run && messageId) byMessage.set(messageId, run);
      run ??= messageId ? byMessage.get(messageId) : undefined;
      // routeReply carries the session and requester but no message ID: only a reply with a sender, while the
      // cancelled turn runs or within a short delivery grace after it ends.
      if (!run && !runId && !messageId && ctx?.senderId) {
        const waiting = awaitingReply.get(event?.sessionKey ?? ctx?.sessionKey);
        const now = clock();
        if (waiting && waiting.senderIds.has(ctx.senderId) && now - waiting.at < STOP_CUTOFF_REPLY_MAX_MS &&
            (waiting.until === undefined || now < waiting.until)) run = waiting;
      }
      return run ? enforce(run, event) : undefined;
    },
    /** before_message_write (sync, never changes the write): the user turn 11.13 is about to run in this session. */
    messageWritten(event, ctx) {
      const message = event?.message, sessionKey = ctx?.sessionKey ?? event?.sessionKey;
      if (message?.role !== 'user' || typeof sessionKey !== 'string' || !records.has(sessionKey)) return;
      const id = message.__openclaw?.transport?.messageId;
      lastWrite.set(sessionKey, { id: typeof id === 'string' && id ? id : undefined });
    },
    runStarted(ctx) {
      if (typeof ctx?.runId !== 'string' || typeof ctx.sessionKey !== 'string') return;
      advanceFloor(ctx.sessionKey, clock());
      settle(ctx);
      lastStarted.set(ctx.sessionKey, { runId: ctx.runId, at: clock() });
      const set = active.get(ctx.sessionKey) ?? new Set();
      set.add(ctx.runId);
      active.set(ctx.sessionKey, set);
      idle.delete(ctx.sessionKey);
    },
    /** The run was refused at admission (before_agent_run block): it will not start. */
    runRefused: ctx => settle(ctx),
    runEnded(ctx) {
      settle(ctx);
      neutralise.delete(ctx?.runId);
      const ended = cancelled.get(ctx?.runId);
      if (ended) { ended.ended = true; ended.endedAt = clock(); }
      // The cancelled turn's routeReply may still be delivered briefly after it ends; then it is no longer awaited.
      const waiting = awaitingReply.get(ctx?.sessionKey);
      if (waiting?.runId === ctx?.runId) waiting.until = clock() + STOP_CUTOFF_REPLY_GRACE_MS;
      const set = active.get(ctx?.sessionKey);
      if (!set?.delete(ctx.runId)) return;
      if (!set.size) { active.delete(ctx.sessionKey); idle.set(ctx.sessionKey, { at: clock(), seq }); }
    },
    /** Test and diagnostics view. */
    cutoffsFor: sessionKey => [...(cutoffs.get(sessionKey) ?? [])],
    cutoffFor: sessionKey => cutoffs.get(sessionKey)?.at(-1),
  };
}
