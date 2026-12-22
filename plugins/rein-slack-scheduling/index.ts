import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { loadCronStore, resolveCronStorePath } from 'openclaw/plugin-sdk/cron-store-runtime';
import { schedulingTurn } from '@rein-protocol/slack-trust/slack-queued-turn';
import { ownerThread } from '@rein-protocol/slack-trust/scheduled-development';
import { createCronIngress } from '@rein-protocol/slack-trust/cron-ingress';
import { scheduleChannelFor, createPrivateScheduleAuthorizer, createSlackScheduleAuthorizer, DEVELOPMENT_AUTH_TIMEOUT_MS } from '@rein-protocol/slack-trust/slack-development';
import { enabledDevelopmentChannels } from '@rein-protocol/slack-trust/host-config';
import { assertTrustedSlackRuntime } from '@rein-protocol/slack-trust/trusted-channels';
import { gateKeys, recordGatePass } from '@rein-protocol/router-config/split-presence';
import { validateSchedulingConfig } from './config.mjs';

// Split from rein-router in #264 with unchanged hooks: the wildcard membership gate and cron
// observation on before_agent_run, and cron creation checks on before_tool_call, both at priority 110
// (after rein-router's restart-resume hold at 300, before its routing at 100).
export default definePluginEntry({
  id: 'rein-slack-scheduling', name: 'Nori Slack scheduling',
  description: 'Trusted Slack schedule creation and the live membership gate for channels admitted by the Slack wildcard.',
  register(api) {
    // Development channels belong to rein-router and are read through the shared resolver. A hot reload
    // re-registers only plugins whose own entry changed, so they are re-read from the current host
    // config on every call: revoking one in rein-router takes effect here without a restart (#264).
    const config = validateSchedulingConfig(api.pluginConfig, enabledDevelopmentChannels(api.config));
    if (!config.enabled) return;
    assertTrustedSlackRuntime(config, api.config, 'rein_slack_scheduling_runtime_invalid');
    const host = () => api.runtime?.config?.current?.() ?? api.config;
    let cached: { host: unknown; config: typeof config } = { host: api.config, config };
    // The last configuration that passed, and whether the current one is fully refused (#264 review C3).
    let lastGood = config;
    let refused = false;
    const current = () => {
      const now = host();
      if (cached.host !== now) {
        let next: typeof config;
        // A configuration that no longer validates or fails the same host safety checks as at registration
        // grants nothing it cannot prove: first drop the development channels, then, if this plugin's own
        // trusted channels fail too, trust no channel at all (fail closed).
        try {
          next = validateSchedulingConfig(api.pluginConfig, enabledDevelopmentChannels(now));
          assertTrustedSlackRuntime(next, now, 'rein_slack_scheduling_runtime_invalid');
          lastGood = next; refused = false;
        } catch (error) {
          const reason = (failure: unknown) => failure instanceof Error ? failure.message : 'rein_slack_scheduling_runtime_invalid';
          try {
            next = validateSchedulingConfig(api.pluginConfig, []);
            assertTrustedSlackRuntime(next, now, 'rein_slack_scheduling_runtime_invalid');
            lastGood = next; refused = false;
            api.logger.warn(`rein_slack_scheduling_channels_refused ${reason(error)}; scheduling stops using rein-router's development channels.`);
          } catch (ownError) {
            api.logger.warn(`rein_slack_scheduling_channels_refused ${reason(ownError)}; scheduling trusts no channel until the configuration passes again.`);
            next = Object.freeze({ ...config, developmentChannels: [], trustedSlackChannels: [], scheduleInPublicChannels: false });
            refused = true;
          }
        }
        cached = { host: now, config: next };
      }
      return cached.config;
    };
    const authorizeCreator = createSlackScheduleAuthorizer({ config: {
      get developmentChannels() { return current().trustedSlackChannels; },
      scheduleInPublicChannels: config.scheduleInPublicChannels } });
    // While the configuration is fully refused, runs are still classified with the last channels that
    // passed, so a run admitted before the refusal keeps its per-thread restriction, and every scoped
    // action reaches the authorizer, which then refuses. New wildcard turns record no pass (`current()`
    // trusts nothing), so rein-router's 109 fallback refuses them.
    const classificationChannels = () => { const now = current(); return refused ? lastGood.trustedSlackChannels : now.trustedSlackChannels; };
    const authorize = (source: Parameters<typeof authorizeCreator>[0]) => { current(); return refused ? Promise.resolve(false) : authorizeCreator(source); };
    // #380: the development-channel scheduler read requires a private channel even where public scheduling is on.
    const authorizePrivate = createPrivateScheduleAuthorizer({ config: {
      get developmentChannels() { return current().trustedSlackChannels; } } });
    const authorizeDevelopmentRead = (source: Parameters<typeof authorizeCreator>[0]) => { current(); return refused ? Promise.resolve(false) : authorizePrivate(source); };
    const cronIngress = createCronIngress({ channels: classificationChannels,
      developmentChannels: () => current().developmentChannels, authorize, authorizeDevelopmentRead,
      hasExistingNativeControls: source => Object.hasOwn(host().channels?.slack?.channels ?? {}, source.chatId),
      readJobs: async source => (await loadCronStore(resolveCronStorePath(host().cron?.store))).jobs.filter(job =>
        job.owner?.agentId === source.agentId && job.owner?.accountId === source.accountId &&
        job.owner?.sessionKey === source.sessionKey) });
    const workspaceScoped = (accountId: unknown) => current().trustedSlackChannels.some(entry => entry.channelId === '*' && entry.accountId === accountId);
    // An explicit channel keeps its existing native admission. For a new channel
    // selected by the Slack wildcard, verify workspace membership before inference.
    // Each gate records a pass for its dispatch only after it finished, so rein-router's fallback one step
    // below stands down for exactly the decisions this plugin made (@rein-protocol/router-config/split-presence).
    api.on('before_agent_run', async (event, ctx) => {
      const slack = host().channels?.slack;
      const source = schedulingTurn(ctx, slack);
      const channelId = source.channelContext?.chat?.id ?? source.chatId;
      if (ctx.channel === 'slack' && ctx.trigger === 'user' && /^[CG][A-Z0-9]+$/.test(channelId) &&
          slack?.channels?.['*'] && !Object.hasOwn(slack.channels, channelId) && workspaceScoped(ctx.accountId)) {
        if (!await authorizeCreator(source)) return { outcome: 'block', reason: 'rein_scheduler_membership_required',
          message: 'Nori could not verify current membership in this Slack workspace channel.' };
      }
      const result = cronIngress.observe(event, source);
      // Only an account with this plugin's own workspace scope had its membership checked here.
      if (workspaceScoped(ctx.accountId)) recordGatePass('wildcard', ctx, gateKeys.wildcard(ctx));
      return result;
    }, { priority: 110, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('before_prompt_build', (_event, ctx) => {
      const source = schedulingTurn(ctx, host().channels?.slack);
      if (!scheduleChannelFor(current().trustedSlackChannels, source)?.workspaceSchedule || !ownerThread(source)) return;
      return { prependContext: 'For reminders requested in this Slack thread use automations add with sessionTarget="isolated", ' +
        'a time-based schedule and payload.kind="agentTurn" with a self-contained message. Omit delivery: the host binds the original thread. ' +
        'Do not select another session or claim success without a creation receipt. A rejected request is not evidence of a membership change.' };
    });
    api.on('agent_end', cronIngress.end);
    api.on('before_tool_call', async (event, ctx) => {
      const result = await cronIngress.beforeToolCall(event, ctx);
      recordGatePass('cron', ctx, gateKeys.cron(event));
      return result;
    }, { priority: 110, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    if (api.config.plugins?.entries?.['rein-slack-scheduling']?.hooks?.allowConversationAccess !== true)
      api.logger.warn('rein_slack_scheduling_conversation_access_missing set plugins.entries.rein-slack-scheduling.hooks.allowConversationAccess: true; until then schedule creation is refused and rein-router refuses unverified wildcard Slack turns.');
  },
});
