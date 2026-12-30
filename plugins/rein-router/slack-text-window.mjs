// Additional restrictions on one existing route. Never grants membership, a model
// preference, a new origin or an exception to an agent's existing scoped policy.
import { ASSIGNMENT_REVIEW_AGENT, PARTICIPATION_REVIEW_AGENT, PARTICIPATION_REVIEW_MODEL,
  matchingSlackWindow, pinnedParticipationModel, routerAllowsPaidJev } from '@rein-protocol/router-config/host-config';
import { offerSlackReservation } from '@rein-protocol/router-config/split-presence';
import { normalizeQueuedSlackChat } from '@rein-protocol/slack-trust/slack-queued-turn';
import { validateScopedPolicies } from './scoped-policy.mjs';

const fail = () => { throw new Error('rein_router_slack_window_invalid'); };
const positive = (v, max) => Number.isSafeInteger(v) && v > 0 && v <= max;
export const windowOpen = (w, now) => now >= w.startsAt && now < w.expiresAt;

export function validateSlackTextWindow(w, { routes, defaultRoute, gateway, fallbackRoutes, scopedPolicies, developmentChannels }, assignment = false) {
  if (w === undefined) return;
  if (!w || Object.getPrototypeOf(w) !== Object.prototype || Object.keys(w).some(k =>
    !['model', 'reviewAgentId', 'workspaceId', 'channelId', 'senderIds', 'startsAt', 'expiresAt', 'maxDecisions', 'maxGatewayRequestsPerDay'].includes(k)) ||
    (assignment && w.reviewAgentId !== undefined && w.reviewAgentId !== ASSIGNMENT_REVIEW_AGENT) ||
    (assignment && !['typesafe/jev-1.13.0', 'typesafe/jev-1.16.0'].includes(w.model)) ||
    (!assignment && (Object.hasOwn(w, 'reviewAgentId') || Object.hasOwn(w, 'model')) &&
      (w.reviewAgentId !== PARTICIPATION_REVIEW_AGENT || w.model !== PARTICIPATION_REVIEW_MODEL)) ||
    typeof w.workspaceId !== 'string' || !/^T[A-Z0-9]{5,31}$/.test(w.workspaceId) ||
    typeof w.channelId !== 'string' || !/^[CG][A-Z0-9]{5,31}$/.test(w.channelId) ||
    !Array.isArray(w.senderIds) || !positive(w.senderIds.length, assignment ? 64 : 5) || new Set(w.senderIds).size !== w.senderIds.length ||
    ![...w.senderIds].every(id => typeof id === 'string' && /^[UW][A-Z0-9]{5,31}$/.test(id)) ||
    !Number.isSafeInteger(w.startsAt) || w.startsAt <= 0 || !Number.isSafeInteger(w.expiresAt) ||
    !positive(w.expiresAt - w.startsAt, 15 * 60_000) || !positive(w.maxDecisions, 12) ||
    Math.floor(w.startsAt / 86400000) !== Math.floor((w.expiresAt - 1) / 86400000) ||
    !positive(w.maxGatewayRequestsPerDay, 32)) fail();
  const route = routes.find(r => r.id === defaultRoute);
  if (scopedPolicies?.main || fallbackRoutes.length || developmentChannels.some(c => c.channelId === w.channelId) ||
      !route?.gatewayKeyEnvVar || route.gatewayKeyEnvVar === gateway?.apiKeyEnvVar || route.id === 'marketing' ||
      !route.billingVerified || route.billingMode !== 'subscription' || !['medium', 'high'].includes(route.effort) ||
      (route.access && route.access !== 'all')) fail();
  return { ...w, senderIds: [...w.senderIds] };
}

export function windowPolicy(config) {
  const w = config.slackTextWindow ?? config.slackAssignmentWindow;
  if (!w) return;
  return validateScopedPolicies({ main: {
    origins: [{ platform: 'slack', accountId: 'default', workspaceId: w.workspaceId, channelIds: [w.channelId] }],
    allowedRoutes: [config.defaultRoute], default: { primary: config.defaultRoute, fallbacks: [] },
    allowPaidUsage: false, maxOutputTokens: 2048, requestTimeoutMs: 60000,
    usageLimits: { perUserPerMinute: 12, perConversationPerMinute: 12, perUserConcurrent: 1,
      perConversationConcurrent: 1, maxConcurrent: 1, maxGatewayRequestsPerDay: w.maxGatewayRequestsPerDay },
  } }, config.routes, false).main;
}

export function windowSession(w, key) {
  const root = 'agent:main:slack:channel:' + w.channelId.toLowerCase();
  const thread = root + ':thread:';
  return typeof key === 'string' && (key === root ||
    (key.startsWith(thread) && /^\d+\.\d+$/.test(key.slice(thread.length))));
}

// Match a malformed turn conservatively, then require all native facts for admission.
// Identifiable unrelated people, agents and rooms keep their normal route.
export function windowTarget(w, ctx) {
  return !!w && ctx.agentId === 'main' && (!ctx.senderId || w.senderIds.includes(ctx.senderId)) &&
    (windowSession(w, ctx.sessionKey) || (ctx.channel === 'slack' &&
      [ctx.chatId, ctx.channelContext?.chat?.id].includes(w.channelId)));
}

export function windowSource(w, ctx, now) {
  const source = normalizeQueuedSlackChat(ctx, [w.channelId]);
  const chat = source.channelContext?.chat;
  if (!windowOpen(w, now) || typeof source.sessionId !== 'string' || !source.sessionId || !windowSession(w, source.sessionKey) || source.channel !== 'slack' ||
      source.agentId !== 'main' || source.accountId !== 'default' || source.trigger !== 'user' ||
      (source.inputProvenance !== undefined && source.inputProvenance?.kind !== 'external_user') ||
      !w.senderIds.includes(source.senderId) || (chat?.id ?? source.chatId) !== w.channelId ||
      [chat?.workspaceId, chat?.teamId].some(id => id !== undefined && id !== w.workspaceId)) return;
  return source;
}

// Offer only. The participation owner can decline without using a slot.
export function offerBoundedSlackDecision(window, usage, current) {
  return (event, context) => {
    if (event.ctx?.NativeChannelId !== window.channelId) return;
    offerSlackReservation(context, event, () => reserveSlackDecision(window, event, context, usage, current));
  };
}

// Reserve durably *before* the participation hook can start its
// single native decisions.evaluate. No pass on timeout, cancellation or DB error.
export function reserveSlackDecision(w, event, context, usage, current, clock = Date.now) {
  const now = clock();
  const c = event.ctx, id = c?.MessageSidFull ?? c?.MessageSid;
  if (!w || !windowOpen(w, now) || event.isTailDispatch || context.abortSignal?.aborted ||
      c?.Provider !== 'slack' || c.Surface !== 'slack' || c.AccountId !== 'default' || c.AgentId !== 'main' ||
      c.GroupSpace !== w.workspaceId || c.NativeChannelId !== w.channelId || c.ChatId !== w.channelId ||
      !windowSession(w, c.SessionKey) || !w.senderIds.includes(c.SenderId) || c.InboundAccessAuthorized !== true ||
      c.SenderIsBot || c.SenderIsSelf || c.WasMentioned !== false || c.ExplicitlyMentionedBot ||
      (c.InputProvenance && c.InputProvenance.kind !== 'external_user') ||
      (c.InboundEventKind && c.InboundEventKind !== 'user_request') ||
      c.MediaPath || c.MediaUrl || c.MediaPaths?.length || c.MediaUrls?.length ||
      (c.MessageSid !== undefined && c.MessageSid !== id) ||
      typeof id !== 'string' || !/^\d{10}\.\d{6}$/.test(id) ||
      Number(id) * 1000 < w.startsAt || Number(id) * 1000 > now || now - Number(id) * 1000 > 120000) return;
  const host = current();
  const model = pinnedParticipationModel(host, w);
  if (!model || !routerAllowsPaidJev(host) || !matchingSlackWindow(host, w)) return;
  usage.reserveDecision(w, id);
  // SDK assertCurrent is called at least once for every physical dispatch,
  // including retries. Count *all* checks conservatively (preparation too).
  let checks = 0;
  const validate = () => {
    const host = current();
    if (checks > 32 || context.abortSignal?.aborted || !windowOpen(w, clock()) ||
        model !== pinnedParticipationModel(host, w) || !routerAllowsPaidJev(host) || !matchingSlackWindow(host, w)) fail();
  };
  if (w.reviewAgentId === undefined) return () => { checks++; validate(); };
  // A legacy consumer accepts only a function, so cannot route a new grant to main.
  let active = true;
  const check = () => {
    if (!active) fail();
    try { validate(); } catch { active = false; fail(); }
  };
  return Object.freeze({ agentId: w.reviewAgentId, check,
    assertCurrent() { checks++; check(); },
    finish() { check(); if (!checks) fail(); },
    retire() { active = false; },
  });
}
