import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { createRouter, assertRuntimeConfig, bindRouterLifecycle, PROVIDER_ID } from './runtime.mjs';
import { createUsageLedger } from './usage-limits.mjs';
import { validateRouterConfig } from './policy.mjs';
import { createManagedGateway } from './managed-gateway.mjs';
import { bindManagedService, managedServiceScope, managedServiceRegistry } from './service-bridge.mjs';
import { createProfileAdminAuthorizer, FOUNDATION_ADMIN_TIMEOUT_MS } from './foundation-admin.ts';
import { createCronIngress, assertTrustedSlackBoundaries } from './cron-ingress.mjs';
import { loadCronStore, resolveCronStorePath } from 'openclaw/plugin-sdk/cron-store-runtime';
import { createSlackDevelopmentAuthorizer, DEVELOPMENT_AUTH_TIMEOUT_MS } from './slack-development.mjs';
import { createSlackParticipation } from './slack-participation.mjs';

export default definePluginEntry({
  id: 'rein-router', name: 'Nori-Agent Subscription Router',
  description: 'Opt-in Magpie subscription routes and bounded Jev decisions.',
  register(api) {
    const config = validateRouterConfig(api.pluginConfig);
    const gateway = config.enabled && config.gateway.managed && config.gateway.managed.mode !== 'console' ? bindManagedService({
      registry: managedServiceRegistry(),
      scope: managedServiceScope({ source: api.runtimeSource ?? api.source,
        stateDir: api.runtime.state.resolveStateDir(), config }),
      manager: createManagedGateway({ gateway: config.gateway, routes: config.routes,
        allowPaidUsage: config.allowPaidUsage }),
    }) : undefined;
    const operations = api.config.plugins?.entries?.['rein-operations'];
    const authorizeAdmin = createProfileAdminAuthorizer({
      operationsConfig: operations?.enabled === true ? operations.config : undefined,
    });
    const authorizeDevelopment = createSlackDevelopmentAuthorizer({ config });
    const authorizeCreator = createSlackDevelopmentAuthorizer({ config: { developmentChannels: config.trustedSlackChannels } });
    if (config.enabled) { assertRuntimeConfig(config, api.config); assertTrustedSlackBoundaries(config.trustedSlackChannels, api.config); }
    const usage = config.enabled && Object.values(config.scopedPolicies ?? {}).some(policy => policy.usageLimits)
      ? createUsageLedger({ stateDir: api.runtime.state.resolveStateDir() }) : undefined;
    const router = createRouter({ config, decisions: api.runtime.decisions, gatewayReady: gateway?.isReady,
      authorizeAdmin, authorizeDevelopment, usage });
    if (!router.config.enabled) return;
    if (config.participation?.enabled) {
      const participation = createSlackParticipation({ policy: config.participation,
        decisions: api.runtime.decisions, allowPaidJev: config.decision.allowPaidJev,
        observe: observation => api.logger.info(`rein_router_participation ${JSON.stringify(observation)}`) });
      api.on('reply_dispatch', participation.replyDispatch,
        { priority: 200, timeoutMs: config.participation.timeoutMs + 1000, eligibleDispatchKinds: ['agent', 'acp'] });
      if (api.lifecycle.onDispose) api.lifecycle.onDispose(() => participation.close());
      else api.lifecycle.registerRuntimeLifecycle({ id: 'rein-router-participation', dispose: () => participation.close() });
    }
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
    const cronIngress = createCronIngress({ channels: config.trustedSlackChannels, authorize: authorizeCreator,
      readJobs: async source => (await loadCronStore(resolveCronStorePath(api.config.cron?.store))).jobs.filter(job =>
        job.owner?.agentId === source.agentId && job.owner?.accountId === source.accountId &&
        job.owner?.sessionKey === source.sessionKey) });
    api.on('before_agent_run', cronIngress.observe, { priority: 110 });
    api.on('agent_end', cronIngress.end);
    api.on('before_tool_call', cronIngress.beforeToolCall, { priority: 110, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('before_agent_run', router.beforeAgentRun, { priority: 100 });
    api.on('before_tool_call', router.beforeToolCall, { priority: 100, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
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
