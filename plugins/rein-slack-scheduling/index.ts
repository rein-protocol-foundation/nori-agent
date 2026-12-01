import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { loadCronStore, resolveCronStorePath } from 'openclaw/plugin-sdk/cron-store-runtime';
import { createCronIngress } from '@rein-protocol/slack-trust/cron-ingress';
import { createSlackScheduleAuthorizer, DEVELOPMENT_AUTH_TIMEOUT_MS } from '@rein-protocol/slack-trust/slack-development';
import { enabledDevelopmentChannels } from '@rein-protocol/slack-trust/host-config';
import { assertTrustedSlackRuntime } from '@rein-protocol/slack-trust/trusted-channels';
import { announceSplitGates } from '@rein-protocol/router-config/split-presence';
import { validateSchedulingConfig } from './config.mjs';

// Split from rein-router in #264 with unchanged hooks: the wildcard membership gate and cron
// observation on before_agent_run, and cron creation checks on before_tool_call, both at priority 110
// (after rein-router's restart-resume hold at 300, before its routing at 100).
export default definePluginEntry({
  id: 'rein-slack-scheduling', name: 'Nori Slack scheduling',
  description: 'Trusted Slack schedule creation and the live membership gate for channels admitted by the Slack wildcard.',
  register(api) {
    // Development channels belong to rein-router and are read through the shared resolver.
    const config = validateSchedulingConfig(api.pluginConfig, enabledDevelopmentChannels(api.config));
    if (!config.enabled) return;
    assertTrustedSlackRuntime(config, api.config, 'rein_slack_scheduling_runtime_invalid');
    const authorizeCreator = createSlackScheduleAuthorizer({ config: { developmentChannels: config.trustedSlackChannels,
      scheduleInPublicChannels: config.scheduleInPublicChannels } });
    const cronIngress = createCronIngress({ channels: config.trustedSlackChannels, developmentChannels: config.developmentChannels, authorize: authorizeCreator,
      hasExistingNativeControls: source => Object.hasOwn(api.config.channels?.slack?.channels ?? {}, source.chatId),
      readJobs: async source => (await loadCronStore(resolveCronStorePath(api.config.cron?.store))).jobs.filter(job =>
        job.owner?.agentId === source.agentId && job.owner?.accountId === source.accountId &&
        job.owner?.sessionKey === source.sessionKey) });
    // An explicit channel keeps its existing native admission. For a new channel
    // selected by the Slack wildcard, verify workspace membership before inference.
    api.on('before_agent_run', async (event, ctx) => {
      const channelId = ctx.channelContext?.chat?.id ?? ctx.chatId;
      const slack = api.config.channels?.slack;
      if (ctx.channel === 'slack' && ctx.trigger === 'user' && /^[CG][A-Z0-9]+$/.test(channelId) &&
          slack?.channels?.['*'] && !Object.hasOwn(slack.channels, channelId) &&
          config.trustedSlackChannels.some(entry => entry.channelId === '*' && entry.accountId === ctx.accountId)) {
        if (!await authorizeCreator(ctx)) return { outcome: 'block', reason: 'rein_scheduler_membership_required',
          message: 'Nori could not verify current membership in this Slack workspace channel.' };
      }
      return cronIngress.observe(event, ctx);
    }, { priority: 110, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('agent_end', cronIngress.end);
    api.on('before_tool_call', cronIngress.beforeToolCall, { priority: 110, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    // Tell rein-router which gates are really in place so its fail-closed fallbacks stand down for them.
    // The host only runs this plugin's before_agent_run (wildcard gate, cron observation) when its own
    // entry grants conversation access; without it the cron gate still refuses every creation.
    const conversationAccess = api.config.plugins?.entries?.['rein-slack-scheduling']?.hooks?.allowConversationAccess === true;
    if (!conversationAccess) api.logger.warn('rein_slack_scheduling_conversation_access_missing set plugins.entries.rein-slack-scheduling.hooks.allowConversationAccess: true; until then schedule creation is refused and rein-router keeps refusing unverified wildcard Slack turns.');
    const withdraw = announceSplitGates('rein-slack-scheduling', { cronGate: true,
      wildcardAccounts: conversationAccess ? [...new Set(config.trustedSlackChannels.filter(entry => entry.channelId === '*').map(entry => entry.accountId))] : [] });
    if (api.lifecycle?.onDispose) api.lifecycle.onDispose(withdraw);
    else api.lifecycle?.registerRuntimeLifecycle?.({ id: 'rein-slack-scheduling-presence', dispose: withdraw });
  },
});
