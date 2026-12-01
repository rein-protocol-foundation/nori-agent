import { createCronIngress } from '@rein-protocol/slack-trust/cron-ingress';

// Fail-closed fallback for when rein-slack-scheduling is not active (#264). Before the split an
// enabled router always ran these gates; without the scheduling plugin no configuration may be more
// open than that. The router registers them only while `slackSchedulingActive(host)` is false, so they
// never run beside the scheduling plugin's own gates.

export const MEMBERSHIP_REQUIRED = { outcome: 'block', reason: 'rein_scheduler_membership_required',
  message: 'Nori could not verify current membership in this Slack workspace channel.' };

/**
 * Cron/automation creation gate (before_tool_call, priority 110): the pre-split ingress with no trusted
 * channel and no authorizer, so every `add` or `update` (except a disable-only update) is refused, for
 * every agent and also through the Tool Search dispatcher. Reads and other actions pass, as before.
 */
export function createCronCreationFallback() {
  const ingress = createCronIngress({ channels: [], authorize: async () => false, readJobs: async () => [] });
  return (event, ctx) => ingress.beforeToolCall(event, ctx);
}

/**
 * Wildcard Slack admission gate (before_agent_run, priority 110). Applies only to accounts that the
 * deprecated router `trustedSlackChannels` still gives a workspace (`*`) scope, where the pre-split router
 * required a live membership check. Without the scheduling plugin that check is unavailable, so the turn
 * is refused rather than admitted unchecked. `null` when no account has such a scope.
 */
export function createWildcardAdmissionFallback(deprecatedTrustedSlackChannels, hostConfig) {
  const accounts = new Set((Array.isArray(deprecatedTrustedSlackChannels) ? deprecatedTrustedSlackChannels : [])
    .filter(entry => entry?.channelId === '*' && typeof entry.accountId === 'string').map(entry => entry.accountId));
  if (!accounts.size) return null;
  return (_event, ctx) => {
    const channelId = ctx?.channelContext?.chat?.id ?? ctx?.chatId;
    const slack = hostConfig()?.channels?.slack;
    if (ctx?.channel === 'slack' && ctx.trigger === 'user' && typeof channelId === 'string' && /^[CG][A-Z0-9]+$/.test(channelId) &&
        slack?.channels?.['*'] && !Object.hasOwn(slack.channels, channelId) && accounts.has(ctx.accountId))
      return MEMBERSHIP_REQUIRED;
    return undefined;
  };
}
