import { randomUUID } from 'node:crypto';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { hasControlCommand } from 'openclaw/plugin-sdk/command-detection';
import { isAbortRequestText } from 'openclaw/plugin-sdk/command-primitives-runtime';
import { routerAllowsPaidJev, requiresSlackDecisionReservation } from '@rein-protocol/router-config/host-config';
import { enabledDevelopmentChannels } from '@rein-protocol/slack-trust/host-config';
import { gateKeys, recordGatePass, reserveSlackClassification } from '@rein-protocol/router-config/split-presence';
import { validateParticipationConfig } from './config.mjs';
import { readParticipationRelease } from './slack-participation-review-store.mjs';
import { acknowledgeSlackParticipation } from './slack-participation-ack.ts';
import { createSlackParticipation } from './slack-participation.mjs';
import { openParticipationEvidence, participationPolicyDigest } from './slack-participation-evidence.mjs';

// Split from rein-router in #264 with unchanged behavior. For compatibility the state directory
// (rein-router-participation/), the rein_router_participation* log lines and the decision purpose
// (rein-router.participation) keep their router names.
export default definePluginEntry({
  id: 'rein-slack-participation', name: 'Nori Slack participation',
  description: 'Optional reply to unmentioned Slack messages in configured channels after a bounded Jev decision, with 👀 receipt and evidence.',
  register(api) {
    const config = validateParticipationConfig(api.pluginConfig);
    const configuredParticipation = config.policy;
    if (!configuredParticipation?.enabled) return;
    const isDevelopmentChannel = (scope: (typeof configuredParticipation.channels)[number]) =>
      enabledDevelopmentChannels(api.runtime?.config?.current?.() ?? api.config)
        .some(entry => entry.accountId === scope.accountId && entry.workspaceId === scope.workspaceId && entry.channelId === scope.channelId);
    const multi = configuredParticipation.channels.length > 1;
    let release: ReturnType<typeof readParticipationRelease> | undefined;
    if (config.policySource === 'review-store') {
      try {
        if (multi && isDevelopmentChannel(config.reviewScope)) throw new Error('development_scope');
        release = readParticipationRelease({ stateDir: api.runtime.state.resolveStateDir(),
          baseline: configuredParticipation, reviewScope: config.reviewScope });
      } catch {
        api.logger.warn('rein_router_participation_review_store_unavailable Using configured baseline. Check status-policy, store ownership and permissions, and the configured baseline digest.');
      }
    }
    // Keep the entire configured audience for dispatch and ambiguous native receipt checks.
    const effective = release?.policy ?? configuredParticipation;
    const participationPolicy = multi ? configuredParticipation : effective;
    const reviewPolicy = multi ? release?.policy : undefined;
    // Rollback reuses the original digest. Identify the registration that actually made each decision.
    const registration = release && { registrationId: randomUUID(), generation: release.generation,
      ...(multi ? { configuredDigest: participationPolicyDigest(configuredParticipation) } : {}) };
    let reportedEvidenceFailure = false;
    const evidenceUnavailable = () => {
      if (reportedEvidenceFailure) return;
      reportedEvidenceFailure = true;
      api.logger.warn('rein_router_participation_evidence_unavailable');
    };
    let evidence: ReturnType<typeof openParticipationEvidence> | undefined;
    if (participationPolicy.recordEvidence) {
      try {
        evidence = openParticipationEvidence({ stateDir: api.runtime.state.resolveStateDir(), evidenceUnavailable, registration, reviewPolicy });
      } catch { evidenceUnavailable(); }
    }
    if (evidence) {
      const policyHash = participationPolicyDigest(participationPolicy);
      api.on('reply_payload_sending', (event, ctx) => {
        try { evidence?.observeFinalPayload(event, ctx, participationPolicy, policyHash); } catch { evidenceUnavailable(); }
      });
      api.on('llm_output', (event, ctx) => {
        try { evidence?.observeWorker(event, ctx, policyHash); } catch { evidenceUnavailable(); }
      });
      api.on('message_sent', (event, ctx) => {
        try { evidence?.observeSent(event, ctx, policyHash); } catch { evidenceUnavailable(); }
      });
    }
    // The router console's "dynamic" switch (rein-router decision.allowPaidJev) governs paid Jev here too.
    const participation = createSlackParticipation({ policy: participationPolicy, reviewPolicy,
      decisions: api.runtime.decisions,
      isDevelopmentChannel,
      // Read on every decision: a hot reload that flips the console switch re-registers only rein-router.
      allowPaidJev: () => routerAllowsPaidJev(api.runtime?.config?.current?.() ?? api.config),
      authorizeDecision: (event, context) => {
        const channelId = event?.ctx?.NativeChannelId;
        const host = api.runtime?.config?.current?.() ?? api.config;
        if (!requiresSlackDecisionReservation(host, channelId) && config.boundedChannelId !== channelId) return true;
        return config.boundedChannelId === channelId && reserveSlackClassification(context, event);
      },
      acknowledge: receipt => acknowledgeSlackParticipation(receipt, api.logger),
      isNativeCommand: (text, cfg) => isAbortRequestText(text) || hasControlCommand(text ?? '', cfg),
      observe: observation => api.logger.info(`rein_router_participation ${JSON.stringify(observation)}`),
      writeEvidence: (record, dispatcher) => evidence?.record(record, participationPolicy, dispatcher), evidenceUnavailable });
    // A pass for each message in this policy's scopes that the participation gate finished deciding, so
    // rein-router's fallback one step below (199) stands down for it (@rein-protocol/router-config/split-presence).
    const inScope = (ctx: Record<string, unknown> | undefined) => participationPolicy.channels.some(scope =>
      ctx?.Provider === 'slack' && ctx?.Surface === 'slack' && scope.accountId === ctx.AccountId &&
      scope.workspaceId === ctx.GroupSpace && scope.channelId === ctx.NativeChannelId && scope.agentId === ctx.AgentId);
    const replyDispatch: typeof participation.replyDispatch = async (event, context) => {
      const result = await participation.replyDispatch(event, context);
      if (inScope(event?.ctx)) recordGatePass('participation', context, gateKeys.participation(event));
      return result;
    };
    api.on('reply_dispatch', replyDispatch,
      { priority: 200, timeoutMs: participationPolicy.timeoutMs + 1000, eligibleDispatchKinds: ['agent', 'acp'] });
    if (config.policySource === 'review-store') {
      api.logger.info(`rein_router_participation_policy ${JSON.stringify({ source: release ? 'review-store' : 'config',
        ...(registration ?? { generation: null }), version: effective.version, digest: participationPolicyDigest(effective) })}`);
    }
    const dispose = () => { participation.close(); evidence?.close(); };
    if (api.lifecycle.onDispose) api.lifecycle.onDispose(dispose);
    else api.lifecycle.registerRuntimeLifecycle({ id: 'rein-router-participation', dispose });
  },
});
