// Refuse a human Slack message before OpenClaw stores it (#330).
//
// On OpenClaw 2026.11.13 a human message is saved to the session transcript at reply admission
// (reply-input-admission.ts), before before_agent_run can refuse its turn. A refused non-member's or
// revoked member's text therefore stayed in history and reached later turns (a prompt-injection path).
// reply_dispatch runs before that admission (dispatch-from-config.choose-route.ts): a claim there ends
// the dispatch with no user-turn persistence, and only the reply is mirrored to the transcript. So the
// same membership refusal is made here, for the controller's task channels (task loop) or its one
// channel (Director). before_agent_run keeps refusing as the backstop (membership revoked between
// dispatch and run, queued follow-ups).
//
// Order (claiming hooks run by descending priority and stop at the first claim): Slack participation
// (200) and rein-router's participation fallback (199) decide passive room traffic first, so a message
// participation keeps silent is never refused with a visible notice; then this guard (-999); then the
// acknowledgements observer (-1000) and #361's steered-request observer (-1001), which never claim.
// rein-run-stop's before_dispatch claim (1000) ends a dispatch before reply_dispatch runs at all. Slash and
// control commands are left to the host, as before: they never reached before_agent_run either.
//
// Fail closed: a membership check that fails, throws or times out refuses. Identity comes only from host
// fields of the dispatched message; message text is never used except through the host's own command
// classification, to leave commands alone.
//
// Membership cache (#330 Q1): this refusal only, 30 s, keyed by (account, channel, user). Only a confirmed
// membership is cached; a refusal, error or timeout never is. before_agent_run (the backstop) and every
// tool-time check stay uncached. Within 30 seconds of revocation, at most one message enters history, and
// that turn does not run:
// - a cached membership is used once: the next message checks again unless the uncached backstop admitted
//   the sender's turn in between (confirm()), and a backstop refusal drops it (forget());
// - while the session has an active run the cache is bypassed, because a message may then be steered into
//   that run, which has no before_agent_run backstop.
// Set cacheMs to 0 to switch the cache off.
import { DEVELOPMENT_AUTH_TIMEOUT_MS, developmentChannelFor } from '@rein-protocol/slack-trust/slack-development';
import { taskChannels, normalizeQueuedSlackTurn, AUTHORIZATION_REFUSAL_RULE } from './runtime.mjs';
export { AUTHORIZATION_REFUSAL_RULE };

export const DISPATCH_GUARD_PRIORITY = -999;
export const DISPATCH_MEMBERSHIP_CACHE_MS = 30_000;
const nativeId = value => typeof value === 'string' && /^[A-Z][A-Z0-9]{5,31}$/.test(value);
const commandTurn = (ctx, hasControlCommand) => {
  const declared = ctx?.CommandTurn?.kind ?? (ctx?.CommandSource === 'native' ? 'native' : ctx?.CommandSource === 'text' ? 'text-slash' : undefined);
  if (declared === 'native' || declared === 'text-slash') return true;
  const body = typeof ctx?.CommandBody === 'string' ? ctx.CommandBody : typeof ctx?.BodyForCommands === 'string' ? ctx.BodyForCommands : undefined;
  try { return hasControlCommand?.(body) === true; } catch { return false; }
};

/**
 * @param channels   'task' (task loop: primary plus additional channels) or 'director' (the one channel)
 * @param message    the refusal text the user sees (the same text before_agent_run uses)
 * @param checkMembership optional replacement for the authorizer call
 * @param cacheMs  how long a confirmed membership may be reused once at dispatch (0 disables the cache)
 * @param hasActiveRun (sessionKey) => true while the session has an active run: the cache is bypassed then
 */
export function createDispatchGuard({ config, authorize, channels = 'task', message, hasControlCommand,
  timeoutMs = DEVELOPMENT_AUTH_TIMEOUT_MS, checkMembership, cacheMs = DISPATCH_MEMBERSHIP_CACHE_MS, clock = Date.now,
  hasActiveRun = () => true } = {}) {
  const channelEntries = channels === 'director' ? [config.channel] : taskChannels(config);
  const channelIds = channelEntries.map(entry => entry.channelId);
  // The one authorizer call; the cache below wraps it and nothing else.
  const check = checkMembership ?? (async source => {
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => authorize(source)).then(value => value === true).catch(() => false),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
      ]);
    } finally { clearTimeout(timer); }
  });
  const confirmed = new Map();
  const keyOf = (accountId, chatId, senderId) => JSON.stringify([accountId, chatId, senderId]);
  const arm = key => {
    if (cacheMs <= 0) return;
    const now = clock();
    if (confirmed.size >= 1024) for (const [entry, expiry] of confirmed) if (expiry <= now) confirmed.delete(entry);
    if (confirmed.size < 1024) confirmed.set(key, now + cacheMs);
  };
  const membership = async (source, sessionKey) => {
    const key = keyOf(source.accountId, source.chatId, source.senderId), until = confirmed.get(key);
    // Used once: the entry is gone until the backstop admits this sender's turn again.
    confirmed.delete(key);
    let running = true;
    try { running = hasActiveRun(sessionKey) !== false; } catch { running = true; }
    if (!running && until !== undefined && clock() < until) return true;
    const member = await check(source) === true;
    if (member && !running) arm(key);
    return member;
  };
  // The backstop's context, with a queued follow-up's session-key peer mapped back to its channel.
  const backstopKey = hostContext => {
    const ctx = normalizeQueuedSlackTurn(config, hostContext ?? {}, channelIds);
    return ctx?.channel === 'slack' && ctx.agentId === config.channel.agentId && ctx.trigger === 'user' &&
      (!ctx.inputProvenance || ctx.inputProvenance.kind === 'external_user') && channelIds.includes(ctx.chatId) && nativeId(ctx.senderId)
      ? keyOf(ctx.accountId, ctx.chatId, ctx.senderId) : undefined;
  };
  /** The refusal text for a dispatched human message, or undefined when it may proceed (or is not ours). */
  async function refusal(event) {
    const ctx = event?.ctx, sessionKey = event?.sessionKey ?? ctx?.SessionKey;
    if (ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || ctx.AccountId !== config.channel.accountId ||
        (ctx.AgentId !== undefined && ctx.AgentId !== config.channel.agentId) || typeof sessionKey !== 'string' ||
        ctx.SenderIsBot || ctx.SenderIsSelf || (ctx.InboundEventKind !== undefined && ctx.InboundEventKind !== 'user_request') ||
        (ctx.InputProvenance && ctx.InputProvenance.kind !== 'external_user') || !channelIds.includes(ctx.NativeChannelId) ||
        commandTurn(ctx, hasControlCommand)) return undefined;
    // The same source shape before_agent_run checks, from host fields only.
    const source = { runId: `dispatch:${ctx.MessageSid ?? ctx.MessageSidFull ?? 'unknown'}`, agentId: config.channel.agentId, sessionKey,
      channel: 'slack', accountId: ctx.AccountId, senderId: ctx.SenderId, chatId: ctx.NativeChannelId, trigger: 'user', messageProvider: 'slack',
      channelContext: { chat: { id: ctx.NativeChannelId }, sender: { id: ctx.SenderId } } };
    if (!nativeId(ctx.SenderId) || !developmentChannelFor({ developmentChannels: channelEntries }, source) || !await membership(source, sessionKey)) return message;
    return undefined;
  }
  return {
    refusal,
    /** The uncached backstop refused this sender's turn: drop any cached membership. */
    forget(hostContext) { const key = backstopKey(hostContext); if (key) confirmed.delete(key); },
    /** The uncached backstop admitted this sender's human turn: their next message may reuse that once. */
    confirm(hostContext) { const key = backstopKey(hostContext); if (key) arm(key); },
    /** reply_dispatch handler: claim a refused message with the refusal reply; otherwise decline. */
    async replyDispatch(event, context) {
      const text = await refusal(event);
      if (!text) return undefined;
      context.dispatcher.sendFinalReply({ text });
      context.recordProcessed('completed', { reason: 'rein_acp_membership_refused' });
      context.markIdle('message_completed');
      return { handled: true, queuedFinal: true, counts: context.dispatcher.getQueuedCounts() };
    },
  };
}
