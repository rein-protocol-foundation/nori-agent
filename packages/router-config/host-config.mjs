import { isDeepStrictEqual } from 'node:util';

// The one read-only source for rein-router configuration that another plugin needs from outside its
// own entry. Plugins never read the rein-router entry themselves; when ownership moves, only this
// module changes. Trusted Slack development channels have their own resolver in
// `@rein-protocol/slack-trust/host-config`.

/** Plugin entry that owns model routing and the router console's Jev decision setting. */
export const ROUTER_CONFIG_PLUGIN_ID = 'rein-router';

/**
 * Whether separately billed Jev decisions are allowed. The router console writes this as
 * `decision.allowPaidJev` from its "dynamic" switch, so one switch governs every paid Jev caller:
 * routing decisions and Slack participation decisions. True only while rein-router and its config are
 * enabled and the flag is exactly true.
 * @returns {boolean}
 */
export function routerAllowsPaidJev(host) {
  const entry = host?.plugins?.entries?.[ROUTER_CONFIG_PLUGIN_ID];
  return entry?.enabled === true && entry.config?.enabled === true && entry.config.decision?.allowPaidJev === true;
}

/** Plugin entry that owns the Slack participation policy (split from rein-router in #264). */
export const PARTICIPATION_CONFIG_PLUGIN_ID = 'rein-slack-participation';

/**
 * The participation owner's enabled policy scopes, whether or not its entry is enabled. rein-router keeps
 * passive turns silent in these channels while the participation gate does not run, so a policy that
 * relies on native `requireMention: false` never answers every message. Unvalidated operator input.
 * @returns {unknown[]}
 */
export function configuredParticipationScopes(host) {
  const policy = host?.plugins?.entries?.[PARTICIPATION_CONFIG_PLUGIN_ID]?.config?.policy;
  return policy?.enabled === true && Array.isArray(policy.channels) ? policy.channels : [];
}

// A marker survives a missing, stale or disabled router. Never interpret it as a grant.
export function requiresSlackDecisionReservation(host, channelId) {
  const entries = host?.plugins?.entries;
  return !!channelId && (entries?.[PARTICIPATION_CONFIG_PLUGIN_ID]?.config?.boundedChannelId === channelId ||
    entries?.[ROUTER_CONFIG_PLUGIN_ID]?.config?.slackAssignmentWindow?.channelId === channelId ||
    entries?.[ROUTER_CONFIG_PLUGIN_ID]?.config?.slackTextWindow?.channelId === channelId);
}

export const PARTICIPATION_REVIEW_AGENT = 'nori-participation-review';
export const PARTICIPATION_REVIEW_MODEL = 'typesafe/jev-1.13.0';
export const ASSIGNMENT_REVIEW_AGENT = 'nori-assignment-review';
const canonicalAgent = id => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id);

// The trial price ceiling covers only the built-in hosted transport and fixed
// published versions, never a floating alias or operator-supplied HTTP route.
export function pinnedSlackDecisionModel(host, reviewAgentId) {
  return pinnedDecisionModel(host, reviewAgentId, ASSIGNMENT_REVIEW_AGENT);
}

// The role only owns passive judgments. Never use an assignment reviewer or
// inherit a floating model when the operator requested a dedicated owner.
export function pinnedParticipationModel(host, window) {
  const id = window.reviewAgentId;
  if (id === undefined) return window.model === undefined ? pinnedSlackDecisionModel(host) : undefined;
  if (id !== PARTICIPATION_REVIEW_AGENT || window.model !== PARTICIPATION_REVIEW_MODEL) return;
  const ambient = host?.agents?.defaults?.systemAgent?.agentId;
  if (ambient !== undefined && (!canonicalAgent(ambient) || ambient === id)) return;
  const entry = host?.agents?.entries?.[id];
  if (!isDeepStrictEqual(entry, { decisionModel: window.model, skills: [], tools: { deny: ['*'] } })) return;
  return pinnedDecisionModel(host, id, PARTICIPATION_REVIEW_AGENT);
}

function pinnedDecisionModel(host, reviewAgentId, expectedOwner) {
  const plugin = host?.plugins?.entries?.typesafe;
  const agents = host?.agents?.list?.filter(a => a.id === 'main') ?? [];
  if (agents.length > 1 || (agents.length && host?.agents?.entries?.main)) return;
  const agent = host?.agents?.entries?.main ?? agents[0];
  let model = agent?.decisionModel ?? host?.agents?.defaults?.decisionModel;
  if (reviewAgentId !== undefined) {
    // Native owner lookup normalizes IDs and inherits the global decision role
    // on a miss. Require an unambiguous, unbound entry with its own selection.
    const roster = host?.agents?.entries;
    if (reviewAgentId !== expectedOwner || !roster?.main || host.agents.list ||
        host.agents.ownership !== 'explicit' || !Object.hasOwn(roster, reviewAgentId) ||
        !Object.keys(roster).every(canonicalAgent) ||
        host.bindings?.some(binding => !canonicalAgent(binding.agentId) || binding.agentId === reviewAgentId)) return;
    const reviewer = roster[reviewAgentId];
    if (!isDeepStrictEqual(reviewer?.tools?.deny, ['*']) || !isDeepStrictEqual(reviewer?.skills, [])) return;
    model = reviewer.decisionModel;
  }
  if (plugin?.enabled !== true || plugin.config?.baseUrl ||
      Object.keys(host.models?.providers ?? {}).some(k => k.trim().toLowerCase() === 'typesafe') ||
      !['typesafe/jev-1.13.0', 'typesafe/jev-1.16.0'].includes(model)) return;
  return model;
}

export function exclusiveSlackRoom(host, window) {
  const slack = host?.channels?.slack;
  const room = slack?.channels?.[window.channelId];
  return slack?.enabled === true && !slack.accounts && room?.enabled === true &&
    Array.isArray(room.users) && room.users.length === window.senderIds.length &&
    window.senderIds.every(id => room.users.includes(id));
}

export function matchingSlackWindow(host, window) {
  const entries = host?.plugins?.entries;
  const routing = entries?.[ROUTER_CONFIG_PLUGIN_ID];
  const participation = entries?.[PARTICIPATION_CONFIG_PLUGIN_ID];
  return routing?.enabled === true && routing.config?.enabled === true &&
    isDeepStrictEqual(routing.config.slackTextWindow, window) &&
    (window.reviewAgentId === undefined ? window.model === undefined :
      !routing.config.slackAssignmentWindow && !routing.config.scopedPolicies?.main &&
      !routing.config.developmentChannels?.some(scope => scope.channelId === window.channelId) &&
      !participation?.config?.reviewScope && routerAllowsPaidJev(host) &&
      pinnedParticipationModel(host, window) === PARTICIPATION_REVIEW_MODEL) &&
    participation?.enabled === true && participation.config?.boundedChannelId === window.channelId &&
    configuredParticipationScopes(host).some(scope => scope?.accountId === 'default' && scope.agentId === 'main' &&
      scope.workspaceId === window.workspaceId && scope.channelId === window.channelId) &&
    participation.config.policy.recordEvidence === true && !participation.config.policySource &&
    exclusiveSlackRoom(host, window);
}

export function assignmentProgressEnabled(host) {
  return host?.plugins?.entries?.['rein-acp']?.config?.assignmentIntake?.progressComments === true;
}

export function assignmentRoutingWindow(host, channelId) {
  const window = host?.plugins?.entries?.[ROUTER_CONFIG_PLUGIN_ID]?.config?.slackAssignmentWindow;
  return window?.channelId === channelId ? window : undefined;
}

// Assignment routing narrows an existing private task-loop grant. It never
// enrolls other members of the room or opts a room into passive classification.
export function matchingAssignmentWindow(host, w) {
  const entries = host?.plugins?.entries;
  const router = entries?.[ROUTER_CONFIG_PLUGIN_ID]?.config;
  const acp = entries?.['rein-acp'];
  const config = acp?.config, p = config?.assignmentIntake;
  const slack = host?.channels?.slack, room = slack?.channels?.[w.channelId];
  const main = host?.agents?.entries?.main ?? host?.agents?.list?.find(a => a.id === 'main');
  const { startsAt, expiresAt, model, maxDecisions, reviewAgentId } = w;
  const decision = { startsAt, expiresAt, model, maxDecisions };
  if (reviewAgentId !== undefined) decision.reviewAgentId = reviewAgentId;
  return !!main && routerAllowsPaidJev(host) && !router.slackTextWindow &&
    router.defaultRoute === 'general' && isDeepStrictEqual(router.fallbackRoutes ?? [], []) &&
    isDeepStrictEqual(router.slackAssignmentWindow, w) && pinnedSlackDecisionModel(host, reviewAgentId) === model &&
    isDeepStrictEqual(main.model?.fallbacks ?? host.agents.defaults?.model?.fallbacks, []) &&
    slack?.enabled === true && !slack.accounts && room?.enabled === true &&
    (room.requireMention ?? slack.requireMention) === true && Array.isArray(room.users) &&
    w.senderIds.every(id => room.users.includes(id)) &&
    acp?.enabled === true && config?.enabled === true && config.taskLoop === true &&
    config.channel?.agentId === 'main' && config.channel.accountId === 'default' &&
    config.channel.workspaceId === w.workspaceId && p?.channelId === w.channelId &&
    (config.channel.channelId === w.channelId || config.additionalChannelIds?.includes(w.channelId)) &&
    p.publicSyncApproved === true && isDeepStrictEqual(p.senders, w.senderIds) &&
    isDeepStrictEqual(p.decisionWindow, decision);
}
