import { createCronIngress } from '@rein-protocol/slack-trust/cron-ingress';
import { announcedSplitGates } from '@rein-protocol/router-config/split-presence';

// Fail-closed fallbacks for the gates that moved out of rein-router in #264. Before the split an
// enabled router always ran them; no configuration may now be more open than that. The router always
// registers these hooks at the pre-split priorities. Each one stands down only while the plugin that
// owns the gate has announced, at runtime, that it registered it (`@rein-protocol/router-config/
// split-presence`). Configuration alone is never trusted: a plugin can be configured yet fail to load,
// or have its conversation hooks blocked by the host.

export const SCHEDULING_PLUGIN_ID = 'rein-slack-scheduling';
export const PARTICIPATION_PLUGIN_ID = 'rein-slack-participation';

export const MEMBERSHIP_REQUIRED = Object.freeze({ outcome: 'block', reason: 'rein_scheduler_membership_required',
  message: 'Nori could not verify current membership in this Slack workspace channel.' });

const once = log => { let done = false; return () => { if (!done) { done = true; log(); } }; };

/**
 * Cron/automation creation (before_tool_call, priority 110). Without an announced scheduling cron gate it
 * is the pre-split ingress with no trusted channel and no authorizer: every `add` or `update` (except a
 * disable-only update) is refused, for every agent and through the Tool Search dispatcher too. Reads and
 * other actions pass, as before.
 */
export function createCronCreationFallback({ warn = () => {}, announced = announcedSplitGates } = {}) {
  const ingress = createCronIngress({ channels: [], authorize: async () => false, readJobs: async () => [] });
  const report = once(() => warn('rein_router_scheduling_absent rein-slack-scheduling has not registered its cron gate; rein-router refuses Slack schedule creation until it does.'));
  return async (event, ctx) => {
    if (announced(SCHEDULING_PLUGIN_ID).some(gates => gates.cronGate === true)) return undefined;
    const result = await ingress.beforeToolCall(event, ctx);
    if (result?.block) report();
    return result;
  };
}

/** Slack accounts with a workspace (`*`) scheduling scope in a raw, unvalidated channel list. */
export function workspaceScopeAccounts(...lists) {
  const accounts = new Set();
  for (const list of lists) if (Array.isArray(list))
    for (const entry of list) if (entry?.channelId === '*' && typeof entry.accountId === 'string') accounts.add(entry.accountId);
  return accounts;
}

/**
 * Wildcard Slack admission (before_agent_run, priority 110) for accounts with a configured workspace
 * scope (rein-slack-scheduling's own list, enabled or not, and the deprecated router copy). The
 * pre-split gate verified live membership there; while the scheduling plugin has not announced a
 * wildcard gate for the account, that check is unavailable, so the turn is refused. `null` when no
 * account has such a scope.
 */
export function createWildcardAdmissionFallback(accounts, hostConfig, { warn = () => {}, announced = announcedSplitGates } = {}) {
  if (!accounts.size) return null;
  const report = once(() => warn('rein_router_scheduling_absent rein-slack-scheduling has not registered its wildcard membership gate; rein-router refuses unverified wildcard Slack turns until it does.'));
  return (_event, ctx) => {
    if (!accounts.has(ctx?.accountId)) return undefined;
    const channelId = ctx.channelContext?.chat?.id ?? ctx.chatId;
    const slack = hostConfig()?.channels?.slack;
    if (ctx.channel !== 'slack' || ctx.trigger !== 'user' || typeof channelId !== 'string' || !/^[CG][A-Z0-9]+$/.test(channelId) ||
        !slack?.channels?.['*'] || Object.hasOwn(slack.channels, channelId)) return undefined;
    if (announced(SCHEDULING_PLUGIN_ID).some(gates => gates.wildcardAccounts?.includes(ctx.accountId))) return undefined;
    report();
    return MEMBERSHIP_REQUIRED;
  };
}

/** Participation scopes from the deprecated router `participation` value, when it is enabled. */
export function deprecatedParticipationScopes(raw) {
  if (!raw || typeof raw !== 'object' || raw.enabled !== true || !Array.isArray(raw.channels)) return [];
  return raw.channels.filter(scope => scope && ['accountId', 'workspaceId', 'channelId', 'agentId'].every(key => typeof scope[key] === 'string'));
}

const sameScope = (a, b) => a.accountId === b.accountId && a.workspaceId === b.workspaceId && a.channelId === b.channelId && a.agentId === b.agentId;

/**
 * Slack participation (reply_dispatch, priority 200, agent and ACP dispatch). Before the split the
 * router's participation policy governed unmentioned messages in its channels, which run with native
 * `requireMention: false`. While rein-slack-participation has not announced a scope, an unmentioned
 * ordinary message there is silenced exactly as the policy does when its Jev decision is unavailable;
 * explicit mentions, replies to the bot and commands keep native handling. `null` without such scopes.
 */
export function createParticipationFallback(scopes, { isNativeCommand = () => false, warn = () => {}, announced = announcedSplitGates } = {}) {
  if (!scopes.length) return null;
  const report = once(() => warn('rein_router_participation_absent rein-slack-participation has not registered; rein-router keeps unmentioned messages silent in the configured participation channels until it does.'));
  return async (event, context) => {
    const ctx = event?.ctx;
    if (event?.isTailDispatch || ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || !['channel', 'group'].includes(ctx.ChatType)) return undefined;
    const target = { accountId: ctx.AccountId, workspaceId: ctx.GroupSpace, channelId: ctx.NativeChannelId, agentId: ctx.AgentId };
    if (!scopes.some(scope => sameScope(scope, target))) return undefined;
    if (announced(PARTICIPATION_PLUGIN_ID).some(gates => gates.scopes?.some(scope => sameScope(scope, target)))) return undefined;
    if (ctx.WasMentioned !== false || ctx.ExplicitlyMentionedBot === true ||
        (Array.isArray(ctx.ImplicitMentionKinds) && ctx.ImplicitMentionKinds.includes('reply_to_bot')) ||
        ctx.CommandSource === 'native' || (ctx.CommandTurn && ctx.CommandTurn.kind !== 'normal') ||
        /^\s*\//.test(ctx.CommandBody ?? '') || isNativeCommand(ctx.CommandBody, context?.cfg)) return undefined;
    report();
    context.recordProcessed('completed', { reason: 'rein_router_passive_silence' });
    context.markIdle('message_completed');
    return { handled: true, queuedFinal: false, counts: context.dispatcher.getQueuedCounts() };
  };
}
