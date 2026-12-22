// A Slack message queued behind an active turn in the same session runs as a follow-up whose host
// template omits NativeChannelId (OpenClaw 2026.11.13: behind an ACP progress relay turn, after
// steering is refused with model-fallback-changed, or when it arrives while the previous run is
// finishing its plan-completion check: `reply-owner-ended`, #339). Its hook context keeps trigger
// "user", no input provenance and the sender, but reports the lowercased session-key peer, with any
// ":thread:<ts>" suffix, as chatId, and channelContext without chat (#324).
//
// Accept only that exact SDK representation for one of the given configured channel IDs: the
// session key must be exactly that channel's Slack session for the turn's agent. This only names
// the channel; every caller still runs its own membership or identity check on the result.
const human = ctx => ctx.trigger === 'user' && (!ctx.inputProvenance || ctx.inputProvenance.kind === 'external_user');

/** The configured channel ID a queued Slack follow-up belongs to, or undefined. */
export function canonicalQueuedSlackChannel(ctx, channelIds = []) {
  if (!ctx || !human(ctx) || ctx.channel !== 'slack' || ctx.messageProvider !== 'slack' ||
      typeof ctx.agentId !== 'string' || typeof ctx.chatId !== 'string') return undefined;
  const match = /^([cg][a-z0-9]{5,31})(?::thread:\d+\.\d+)?$/.exec(ctx.chatId);
  const channelId = match && channelIds?.find(id => typeof id === 'string' && id !== '*' && id.toLowerCase() === match[1]);
  if (!channelId || ctx.sessionKey !== `agent:${ctx.agentId}:slack:channel:${ctx.chatId}` ||
      (ctx.channelContext?.chat?.id !== undefined && ctx.channelContext.chat.id !== channelId)) return undefined;
  return channelId;
}

/** `ctx` with chatId set to the configured channel ID when it is a queued Slack follow-up. */
export function normalizeQueuedSlackChat(ctx, channelIds = []) {
  const channelId = canonicalQueuedSlackChannel(ctx, channelIds);
  return channelId ? { ...ctx, chatId: channelId } : ctx;
}

// For the scheduler's workspace wildcard only. Reconstruct the native ID from
// the exact host pair, never from an argument supplied by the user or model.
// This is a candidate for live workspace and membership checks, not a grant.
export function schedulingTurn(ctx, slack) {
  if (!ctx || typeof ctx.chatId !== 'string') return ctx;
  const candidate = ctx.chatId.split(':', 1)[0].toUpperCase();
  if (!slack?.channels?.['*'] && !Object.hasOwn(slack?.channels ?? {}, candidate)) return ctx;
  return normalizeQueuedSlackChat(ctx, [candidate]);
}
