import { slackBroadcast, larkBroadcast } from './group-broadcasts.mjs';
import { communityDiscordIngress, filterDiscordRouterBlock } from './discord-policy.mjs';
import { createRestartResumeHolds, RESTART_HOLD_MESSAGE } from './restart-resume-holds.mjs';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { createRouter, assertRuntimeConfig, bindRouterLifecycle, PROVIDER_ID } from './runtime.mjs';
import { createUsageLedger } from './usage-limits.mjs';
import { cronSessionOf } from './run-budget.mjs';
import { validateRouterConfig } from './policy.mjs';
import { createManagedGateway } from './managed-gateway.mjs';
import { bindManagedService, managedServiceScope, managedServiceRegistry } from './service-bridge.mjs';
import { createProfileAdminAuthorizer, FOUNDATION_ADMIN_TIMEOUT_MS } from './foundation-admin.ts';
import { enabledFoundationBackendConfig } from '@rein-protocol/foundation-backend/host-config';
import { createSlackDevelopmentAuthorizer, DEVELOPMENT_AUTH_TIMEOUT_MS } from '@rein-protocol/slack-trust/slack-development';
import { configuredSchedulingChannels, enabledSlackScheduling } from '@rein-protocol/slack-trust/host-config';
import { hasControlCommand } from 'openclaw/plugin-sdk/command-detection';
import { isAbortRequestText } from 'openclaw/plugin-sdk/command-primitives-runtime';
import { createCronCreationFallback, createParticipationFallback, createWildcardAdmissionFallback,
  participationScopes, workspaceScopeAccounts } from './scheduling-fallback.mjs';
import { offerBoundedSlackDecision } from './slack-text-window.mjs';
import { configuredParticipationScopes } from '@rein-protocol/router-config/host-config';

export default definePluginEntry({
  id: 'rein-router', name: 'Nori Router',
  description: 'Opt-in Magpie subscription routes and bounded Jev decisions.',
  // Slack participation and Slack scheduling are separate plugins since #264:
  // rein-slack-participation (reply_dispatch 200) and rein-slack-scheduling (before_agent_run and
  // before_tool_call 110). This plugin keeps routing at 100 and the restart-resume hold at 300.
  register(api) {
    const config = validateRouterConfig(api.pluginConfig);
    const gateway = config.enabled && config.gateway.managed && config.gateway.managed.mode !== 'console' ? bindManagedService({
      registry: managedServiceRegistry(),
      scope: managedServiceScope({ source: api.runtimeSource ?? api.source,
        stateDir: api.runtime.state.resolveStateDir(), config }),
      manager: createManagedGateway({ gateway: config.gateway, routes: config.routes,
        allowPaidUsage: config.allowPaidUsage }),
    }) : undefined;
    const authorizeAdmin = createProfileAdminAuthorizer({
      operationsConfig: enabledFoundationBackendConfig(api.config),
    });
    const authorizeDevelopment = createSlackDevelopmentAuthorizer({ config });
    if (config.enabled) {
      // Also refuses an unsafe trusted Slack configuration, read from rein-slack-scheduling since #264.
      const { schedulingRefused } = assertRuntimeConfig(config, api.config);
      if (schedulingRefused) api.logger.warn(`rein_router_scheduling_refused ${schedulingRefused}; rein-slack-scheduling refuses this configuration when it registers (an instance carried over from an earlier reload stops using the channels that fail), and rein-router refuses Slack schedule creation and unverified wildcard Slack turns that scheduling does not decide.`);
    }
    const usage = config.enabled && (config.slackTextWindow || config.slackAssignmentWindow || Object.values(config.scopedPolicies ?? {}).some(policy => policy.usageLimits))
      ? createUsageLedger({ stateDir: api.runtime.state.resolveStateDir() }) : undefined;
    // #326: OpenClaw 2026.11 restart-resume must not revive sessions stopped by the run budget
    // or braked by an operator (scripts/restart-resume-hold.mjs) before an emergency restart.
    const restartHolds = createRestartResumeHolds({ stateDir: api.runtime.state.resolveStateDir(), logger: api.logger });
    const router = createRouter({ config, decisions: api.runtime.decisions, gatewayReady: gateway?.isReady,
      authorizeAdmin, authorizeDevelopment, usage, hostConfig: () => api.runtime.config.current(),
      observe: (observation: Record<string, unknown>) => {
        const tag = observation.event === 'discord-route-blocked' ? 'rein_router_discord_block' : 'rein_router_run_budget';
        api.logger.warn(`${tag} ${JSON.stringify(observation)}`);
      },
      onBudgetExhausted: ({ sessionKey, reason }: { sessionKey?: string; reason?: string }) => {
        restartHolds.hold(sessionKey, 'run-budget');
        // deploy/nori-cron-monitor.py turns this line into a #nori-alerts notice.
        const cron = cronSessionOf(sessionKey);
        if (cron) api.logger.warn(`rein_cron_blocked ${JSON.stringify({ source: 'run-budget', ...cron, rule: reason })}`);
      } });
    if (!router.config.enabled) return;
    if (api.config.channels?.slack)
      api.on('before_dispatch', slackBroadcast, { priority: 1100 });
    if (api.config.channels?.feishu)
      api.on('reply_dispatch', larkBroadcast, { priority: 1100, eligibleDispatchKinds: ['agent', 'acp'] });
    const origins = config.scopedPolicies?.['nori-community']?.origins ?? [];
    if (origins.some(origin => origin.platform === 'discord')) {
      if (!api.runtime.capabilities?.includes('channel-ingress-transform-v1'))
        throw new Error('rein_router_discord_ingress_unsupported');
      api.on('before_channel_ingress', communityDiscordIngress(origins), { priority: 1000 });
    }
    if (api.config.channels?.discord) {
      api.on('reply_payload_sending', ({ payload }, ctx) => {
        const result = filterDiscordRouterBlock(payload.text, ctx.channelId);
        if (result?.content) return { payload: { ...payload, text: result.content } };
        if (result?.cancel) return { cancel: true };
      }, { priority: 1000 });
      api.on('message_sending', ({ content }, ctx) =>
        filterDiscordRouterBlock(content, ctx.channelId), { priority: 1000 });
    }
    // #264 fail closed. The router keeps a fallback one step below each gate that moved out (110 -> 109,
    // 200 -> 199); each stands down only when the owning gate ran for this same dispatch.
    const warn = (message: string) => api.logger.warn(message);
    if (!enabledSlackScheduling(api.config))
      warn('rein_router_scheduling_absent rein-slack-scheduling is not enabled; rein-router refuses Slack schedule creation and unverified wildcard Slack turns (scripts/router-split-config.mjs).');
    api.on('before_tool_call', createCronCreationFallback({ warn }), { priority: 109, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    // Workspace scopes are re-read from the current host config on every turn: a hot reload re-registers
    // only the plugins whose own entry changed, so rein-slack-scheduling's list can change under the router.
    api.on('before_agent_run', createWildcardAdmissionFallback(
      host => workspaceScopeAccounts(configuredSchedulingChannels(host)),
      () => api.runtime?.config?.current?.() ?? api.config, { warn }), { priority: 109, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    // Scopes are re-read on every message from the participation entry's own policy (#354: the router keeps no copy).
    // Registered only on a host that can have Slack participation (Slack configured, or a participation scope
    // configured): any reply_dispatch hook moves every agent dispatch onto OpenClaw's claiming-hook path,
    // which a pre-split router without participation never did.
    const participationScopesNow = () => participationScopes(
      { enabled: true, channels: configuredParticipationScopes(api.runtime?.config?.current?.() ?? api.config) });
    if (router.assignmentSources) {
      api.on('reply_dispatch', router.assignmentSources.dispatched, { priority: -1000, eligibleDispatchKinds: ['agent'] });
      api.on('before_message_write', router.assignmentSources.written);
    }
    if (config.slackTextWindow) {
      api.on('reply_dispatch', offerBoundedSlackDecision(config.slackTextWindow, usage, () => api.runtime.config.current()),
        { priority: 201, eligibleDispatchKinds: ['agent'] });
    }
    if (api.config.channels?.slack || participationScopesNow().length)
      api.on('reply_dispatch', createParticipationFallback(participationScopesNow, { warn,
        isNativeCommand: (text: string | undefined, cfg: unknown) => isAbortRequestText(text) || hasControlCommand(text ?? '', cfg as never) }),
      { priority: 199, eligibleDispatchKinds: ['agent', 'acp'] });
    bindRouterLifecycle(router, { events: api.runtime.events, lifecycle: api.lifecycle });
    if (usage) {
      if (api.lifecycle.onDispose) api.lifecycle.onDispose(() => usage.close());
      else api.lifecycle.registerRuntimeLifecycle({ id: 'rein-router-usage', dispose: () => usage.close() });
    }
    if (gateway) {
      api.registerService({ id: 'rein-magpie', start: gateway.start, stop: gateway.stop });
      if (api.lifecycle.onDispose) api.lifecycle.onDispose(gateway.stop);
      else api.lifecycle.registerRuntimeLifecycle({ id: 'rein-magpie-owner', dispose: gateway.stop });
    }
    api.registerProvider({ id: PROVIDER_ID, label: 'Magpie subscriptions', auth: [],
      envVars: [router.config.gateway.apiKeyEnvVar], wrapStreamFn: router.wrapStreamFn,
      wrapSimpleCompletionStreamFn: ctx => router.wrapStreamFn({ ...ctx, simpleCompletion: true }) });
    api.on('before_model_resolve', router.beforeModelResolve,
      { priority: 100, timeoutMs: router.config.decision.timeoutMs + FOUNDATION_ADMIN_TIMEOUT_MS + DEVELOPMENT_AUTH_TIMEOUT_MS + (config.gateway.managed?.mode === 'console' ? 2000 : 1000) });
    api.on('before_agent_run', (_event: unknown, ctx: Record<string, unknown>) => {
      const hold = restartHolds.take(ctx);
      if (!hold) return undefined;
      api.logger.warn(`rein_router_restart_resume_held reason=${hold.reason}`);
      return { outcome: 'block', reason: 'rein_router_restart_resume_held', message: RESTART_HOLD_MESSAGE };
    }, { priority: 300 });
    api.on('before_agent_run', router.beforeAgentRun, { priority: 100 });
    api.on('before_tool_call', router.beforeToolCall, { priority: 100, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('after_tool_call', router.afterToolCall);
    api.on('llm_output', router.llmOutput);
    api.registerTool({ contextVersion: 2, create(ctx) {
      return { name: 'rein_route_status', label: 'Subscription route status',
        description: 'Read this session’s declared route and observed provider, model and effort. Billing labels require gateway/provider evidence.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        async execute() {
          ctx.assertInvocationCurrent();
          const details = router.status(ctx, { sessionOnly: true });
          return { content: [{ type: 'text', text: JSON.stringify(details) }], details };
        } };
    } }, { names: ['rein_route_status'], optional: true });
  },
});
