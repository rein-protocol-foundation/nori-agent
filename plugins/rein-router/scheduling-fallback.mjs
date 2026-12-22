import { schedulingTurn } from '@rein-protocol/slack-trust/slack-queued-turn';
import { createCronIngress } from '@rein-protocol/slack-trust/cron-ingress';
import { gateKeys, takeGatePass } from '@rein-protocol/router-config/split-presence';

// Fail-closed fallbacks for the gates that moved out of rein-router in #264. Before the split an
// enabled router always ran them; no configuration may now be more open than that. The router always
// registers these hooks one step below the moved gate (110 -> 109, 200 -> 199), so they run right after
// it in the same dispatch. Each stands down only when the owning gate recorded a pass for this very
// dispatch (`@rein-protocol/router-config/split-presence`); otherwise the owner is not in the active
// registry and the fallback does the refusing. Nothing else registers in between, so with the owner
// absent the fallback takes its place in the order.

export const SCHEDULING_PLUGIN_ID = 'rein-slack-scheduling';
export const PARTICIPATION_PLUGIN_ID = 'rein-slack-participation';

export const MEMBERSHIP_REQUIRED = Object.freeze({ outcome: 'block', reason: 'rein_scheduler_membership_required',
  message: 'Nori could not verify current membership in this Slack workspace channel.' });

const once = log => { let done = false; return () => { if (!done) { done = true; log(); } }; };

/**
 * Cron/automation creation (before_tool_call, priority 109). Unless the scheduling cron gate decided this call, it
 * is the pre-split ingress with no trusted channel and no authorizer: every `add` or `update` (except a
 * disable-only update) is refused, for every agent and through the Tool Search dispatcher too. Reads and
 * other actions pass, as before.
 */
export function createCronCreationFallback({ warn = () => {} } = {}) {
  const ingress = createCronIngress({ channels: [], authorize: async () => false, readJobs: async () => [] });
  const report = once(() => warn('rein_router_scheduling_absent rein-slack-scheduling has not registered its cron gate; rein-router refuses Slack schedule creation until it does.'));
  return async (event, ctx) => {
    if (takeGatePass('cron', ctx, gateKeys.cron(event))) return undefined;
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
 * Wildcard Slack admission (before_agent_run, priority 109) for accounts with a configured workspace
 * scope (rein-slack-scheduling's own list, enabled or not; the router keeps no copy since #354). The
 * pre-split gate verified live membership there; while the scheduling plugin has not checked a
 * wildcard gate for this turn, that check is unavailable, so the turn is refused. `accountsFor(host)` is
 * evaluated on every turn against the current host config, because a hot reload re-registers only the
 * plugins whose own entry changed.
 */
export function createWildcardAdmissionFallback(accountsFor, hostConfig, { warn = () => {} } = {}) {
  const report = once(() => warn('rein_router_scheduling_absent rein-slack-scheduling did not check this wildcard Slack turn; rein-router refuses unverified wildcard Slack turns until it does.'));
  return (_event, ctx) => {
    const host = hostConfig();
    if (!accountsFor(host).has(ctx?.accountId)) return undefined;
    const slack = host?.channels?.slack;
    const source = schedulingTurn(ctx, slack);
    const channelId = source.channelContext?.chat?.id ?? source.chatId;
    if (ctx.channel !== 'slack' || ctx.trigger !== 'user' || typeof channelId !== 'string' || !/^[CG][A-Z0-9]+$/.test(channelId) ||
        !slack?.channels?.['*'] || Object.hasOwn(slack.channels, channelId)) return undefined;
    if (takeGatePass('wildcard', ctx, gateKeys.wildcard(ctx))) return undefined;
    report();
    return MEMBERSHIP_REQUIRED;
  };
}

/** Well-formed scopes from raw participation policies (rein-slack-participation's own entry). */
export function participationScopes(...policies) {
  return policies.flatMap(raw => raw && typeof raw === 'object' && raw.enabled === true && Array.isArray(raw.channels) ? raw.channels : [])
    .filter(scope => scope && ['accountId', 'workspaceId', 'channelId', 'agentId'].every(key => typeof scope[key] === 'string'));
}

const sameScope = (a, b) => a.accountId === b.accountId && a.workspaceId === b.workspaceId && a.channelId === b.channelId && a.agentId === b.agentId;

/**
 * Slack participation (reply_dispatch, priority 199, agent and ACP dispatch). Before the split the
 * router's participation policy governed unmentioned messages in its channels, which run with native
 * `requireMention: false`. Unless rein-slack-participation decided this message itself, an unmentioned
 * ordinary message there is silenced exactly as the policy does when its Jev decision is unavailable;
 * explicit mentions, replies to the bot and commands keep native handling. `scopesFor()` is read on every
 * message: rein-slack-participation's own policy, enabled or not (the router keeps no copy since #354).
 */
export function createParticipationFallback(scopesFor, { isNativeCommand = () => false, warn = () => {} } = {}) {
  const report = once(() => warn('rein_router_participation_absent rein-slack-participation did not decide this message; rein-router keeps unmentioned messages silent in the configured participation channels until it does.'));
  return async (event, context) => {
    const ctx = event?.ctx;
    if (event?.isTailDispatch || ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || !['channel', 'group'].includes(ctx.ChatType)) return undefined;
    const target = { accountId: ctx.AccountId, workspaceId: ctx.GroupSpace, channelId: ctx.NativeChannelId, agentId: ctx.AgentId };
    if (!scopesFor().some(scope => sameScope(scope, target))) return undefined;
    if (takeGatePass('participation', context, gateKeys.participation(event))) return undefined;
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
