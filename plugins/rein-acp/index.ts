import { createAssignmentIntake } from './assignment-intake.mjs';
import { nativeAgentCreation } from './agent-creation.mjs';
import { join } from 'node:path';
import { createReceiptReplies } from './receipt-reply.mjs';
import { redactSensitiveText } from 'openclaw/plugin-sdk/logging-core';
import { createCronDiagnosisReplies, inspectCronJobs, listCronJobs } from './cron-diagnostics.mjs';
import { createSelfStatus } from './self-status.mjs';
import { readFileWithinRoot, writeFileWithinRoot } from 'openclaw/plugin-sdk/file-access-runtime';
import { openSqliteWorkerStore } from 'openclaw/plugin-sdk/sqlite-runtime';
import { createRetainedSummaries, retainedSummaryBackendUrlForRuntime } from './retained-summaries.mjs';
import { createCronIngress } from '@rein-protocol/slack-trust/cron-ingress';
import { scheduledSpawnAllowed } from '@rein-protocol/slack-trust/scheduled-development';
import { publicChannelScheduling } from '@rein-protocol/slack-trust/host-config';
import { loadCronStore, resolveCronStorePath } from 'openclaw/plugin-sdk/cron-store-runtime';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { isSubagentSessionKey, isAcpSessionKey } from 'openclaw/plugin-sdk/routing';
import { createSlackDevelopmentAuthorizer, DEVELOPMENT_AUTH_TIMEOUT_MS } from '@rein-protocol/slack-trust/slack-development';
import { taskChannels, validateAcpConfig, assertAcpRuntimeConfig, createDirectorAcp, DIRECTOR_REFUSAL } from './runtime.mjs';
import { createTaskLoop, assertTaskLoopRuntimeConfig, normalizeQueuedTaskTurn } from './task-loop.mjs';
import { createSlackReportTransport } from './slack-report-delivery.mjs';
import { createReturnInvestigator } from './return-investigation.mjs';
import { createTaskContinuation } from './continuation.mjs';
import { createWakeGuard } from './wake-guard.mjs';
import { createTaskFlowStore } from './flow-store.mjs';
import { createSqliteFlowStore, flowStoreBackendUrlForRuntime } from './flow-store-sqlite.mjs';
import { createWaker } from './waker.mjs';
import { createSteeredRequests } from './steered-requests.mjs';
import { createDispatchGuard, DISPATCH_GUARD_PRIORITY } from './dispatch-guard.mjs';
import { createStopCutoff, STOP_CUTOFF_PRIORITY, STOP_SEEN_PRIORITY } from './stop-cutoff.mjs';
import { isAbortRequestText } from 'openclaw/plugin-sdk/command-primitives-runtime';
import { resolveActiveEmbeddedRunSessionId } from 'openclaw/plugin-sdk/agent-harness-runtime';
import { hasControlCommand } from 'openclaw/plugin-sdk/command-detection';
import { createNativeRunControl, createTaskRunControl } from './run-control.mjs';

export default definePluginEntry({
  id: 'rein-acp', name: 'Nori task delegation',
  description: 'Trusted Slack delegation to one-shot ACP tasks with parent progress.',
  register(api) {
    const config = validateAcpConfig(api.pluginConfig);
    if (!config.enabled) return;
    const authorize = createSlackDevelopmentAuthorizer({ config: { developmentChannels: taskChannels(config) } });
    if (api.pluginConfig?.taskLoop === true) {
      assertTaskLoopRuntimeConfig(config, api.config);
      let continuation;
      // Trusted Slack scheduling channels come from the one shared resolver, never another plugin's entry.
      const scheduler = publicChannelScheduling(api.config);
      const devChannels = (scheduler?.developmentChannels ?? []).filter(entry =>
        config.additionalChannelIds?.includes(entry.channelId) && entry.accountId === config.channel.accountId &&
        entry.workspaceId === config.channel.workspaceId && entry.agentId === 'nori-development');
      const scopes = (scheduler?.trustedSlackChannels ?? []).filter(entry => entry.channelId === '*' &&
        entry.agentId === config.channel.agentId && entry.workspaceId === config.channel.workspaceId && entry.accountId === config.channel.accountId);
      const readJobs = async () => (await loadCronStore(resolveCronStorePath(api.config.cron?.store))).jobs;
      const scheduling = devChannels.length && scopes.length ? createCronIngress({ channels: scopes,
        developmentChannels: devChannels, requireWorkspaceSource: true, authorize, readJobs }) : undefined;
      // Native run status/cancel, Flow storage and owner wakes go through adapters so
      // continuation can move off the native Tasks/TaskFlow runtime without changing callers.
      // Feature detection, never a version check: OpenClaw v2026.11.5 removed api.runtime.tasks.
      const nativeTasks = api.runtime.tasks;
      const useSqlite = config.continuation?.storage === 'sqlite' || !nativeTasks;
      if (config.continuation && !nativeTasks && config.continuation.storage !== 'sqlite')
        api.logger.warn('Continuation storage "taskflow" needs native TaskFlow, which this OpenClaw does not provide; using the plugin sqlite FlowStore. Set continuation.storage to "sqlite".');
      const sqliteStore = useSqlite ? createSqliteFlowStore({ stateDir: api.runtime.state.resolveStateDir(), openSqliteWorkerStore,
        backendModuleUrl: flowStoreBackendUrlForRuntime(api.runtimeSource), logger: api.logger,
        // One-time copy of existing native continuation Flows, while the native runtime still exists.
        importFrom: nativeTasks?.async?.managedFlows ? { store: createTaskFlowStore(nativeTasks),
          owners: () => api.runtime.agent.session.listSessionEntries({ agentId: config.channel.agentId, readOnly: true })
            .map(row => row.sessionKey) } : { unavailable: true } }) : undefined;
      // One Waker: it records the session-event wakes it issues, so only those count as native wakes.
      const waker = createWaker(api.runtime.system, { logger: api.logger });
      // Without native Tasks, run records come from a spawn ledger in the plugin sqlite database.
      const runControl = nativeTasks ? createTaskRunControl({ tasks: nativeTasks, subagent: api.runtime.subagent })
        : createNativeRunControl({ ledger: sqliteStore.spawns, subagent: api.runtime.subagent, logger: api.logger });
      // Service instances share only owner-bound diagnosis, never a raw store or cancellation authority.
      if (sqliteStore) {
        const registry = process[Symbol.for('rein.task.return-investigations')] ??= new Map();
        const stateDir = api.runtime.state.resolveStateDir();
        const investigator = createReturnInvestigator({ flowStore: sqliteStore, runControl });
        api.registerService?.({ id: 'rein-task-return-investigations',
          start() { registry.set(stateDir, investigator); },
          stop() { if (registry.get(stateDir) === investigator) registry.delete(stateDir); },
        });
      }
      // #329: a request steered into a background turn gets a resend notice on the normal reply path.
      // The host Slack adapter sends it (no managed-report metadata); 11.13 runs no message_sending hook
      // for adapter sends, and Slack ingress drops the bot's own messages, so it starts no run or wake.
      const steered = createSteeredRequests({ config, logger: api.logger, hasControlCommand,
        send: async ({ channelId, thread, accountId, text }) => {
        const adapter = await api.runtime.channel.outbound.loadAdapter('slack');
        if (typeof adapter?.sendPayload !== 'function') throw Error('slack_adapter_unavailable');
        return adapter.sendPayload({ cfg: api.config, accountId, to: `channel:${channelId}`, threadId: thread, text, payload: { text } });
      } });
      const cronReplies = config.cronDiagnosticsChannelId ? createCronDiagnosisReplies() : undefined;
      const receiptReplies = config.selfStatus?.receiptReplyChannelId ? createReceiptReplies({ config, authorize,
        liveConfig: () => api.runtime.config.current() }) : undefined;
      const intake = config.assignmentIntake ? createAssignmentIntake({ config, stateDir: api.runtime.state.resolveStateDir(),
        decisions: api.runtime.decisions, liveConfig: () => api.runtime.config.current() }) : undefined;
      if (intake) {
        api.on('reply_dispatch', event => { intake.dispatched(event); }, { priority: -1000, eligibleDispatchKinds: ['agent'] });
        api.on('before_message_write', (event, ctx) => { intake.written(event, ctx); });
      }
      const runtime = createTaskLoop({ config, authorize, intake, runControl, steered, cronReplies, receiptReplies,
        agentCreation: config.agentCreationChannelId ? nativeAgentCreation({ stateDir: api.runtime.state.resolveStateDir(), runtimeSource: api.runtimeSource }) : undefined,
        liveConfig: () => api.runtime.config.current(),
        inspectCron: (names, detailed) => inspectCronJobs({ database: join(api.runtime.state.resolveStateDir(), 'state', 'openclaw.sqlite'),
          store: resolveCronStorePath(api.config.cron?.store), agentId: config.channel.agentId }, names, detailed ? text => redactSensitiveText(text, { mode: 'tools' }) : undefined),
        scheduling, schedulingChannels: devChannels.map(entry => entry.channelId),
        allowScheduledSpawn: scheduling && ((ctx, args) => scheduledSpawnAllowed(ctx, args, devChannels,
          async id => (await readJobs()).find(job => job.id === id))),
        permitsDevelopmentAssignment: (ctx, task) => continuation?.permitsDevelopmentAssignment(ctx, task) ?? false,
        isCurrentContinuation: (task, ctx) => continuation?.isCurrentAttempt(task, ctx) ?? false,
        permitsModelCancel: (ctx, runId) => continuation?.permitsModelCancel(ctx, runId) ?? false, admitsNativeWake: waker.admits,
        isNativeChild: ctx => isSubagentSessionKey(ctx.sessionKey) || isAcpSessionKey(ctx.sessionKey),
        // A failed or silent development turn needs a fallback only if the continuation
        // transport has not taken responsibility for the original thread's report.
        reportedInRun: runId => continuation?.reportedInRun(runId) ?? false,
        unreportedChildLinks: async (runId, sessionKey) => await continuation?.unreportedChildLinks(runId, sessionKey) ?? [],
        notifyThread: async ({ channelId, thread, text, beforeSend }) => {
          const adapter = await api.runtime.channel.outbound.loadAdapter('slack');
          if (typeof adapter?.sendPayload !== 'function') throw Error('slack_adapter_unavailable');
          await beforeSend?.();
          return adapter.sendPayload({ cfg: api.config, accountId: config.channel.accountId, to: `channel:${channelId}`, threadId: thread, text, payload: { text } });
        }, logger: api.logger });
      const retainedSummaries = config.continuation?.retainedSummaries?.enabled === true
        ? createRetainedSummaries({ stateDir: api.runtime.state.resolveStateDir(), openSqliteWorkerStore,
          backendModuleUrl: retainedSummaryBackendUrlForRuntime(api.runtimeSource) }) : undefined;
      continuation = config.continuation ? createTaskContinuation({ config: { ...config, hostConfig: api.config }, authorize,
        dispatchTrace: async () => {
          const { createDiagnosticTraceContextFromActiveScope } = await import('openclaw/plugin-sdk/diagnostic-runtime');
          return createDiagnosticTraceContextFromActiveScope();
        },
        flowStore: useSqlite ? sqliteStore : createTaskFlowStore(nativeTasks), runControl, waker,
        session: api.runtime.agent.session,
        reportTransport: createSlackReportTransport(config.channel, globalThis.fetch, (line: string) => api.logger.warn(line)), steered, events: api.runtime.events, readFileWithinRoot, writeFileWithinRoot,
        isNativeChild: ctx => isSubagentSessionKey(ctx.sessionKey) || isAcpSessionKey(ctx.sessionKey),
        confirmedReplacement: runtime.confirmedReplacement, logger: api.logger, retainedSummaries }) : undefined;
      api.registerTool(runtime.toolFactory, { names: ['rein_task'], optional: true });
      if (config.selfStatus) {
        // #380: read-only self-status for the channel agent in its development channels and owner main session.
        const cron = { database: join(api.runtime.state.resolveStateDir(), 'state', 'openclaw.sqlite'),
          store: resolveCronStorePath(api.config.cron?.store), agentId: config.channel.agentId };
        const selfStatus = createSelfStatus({ config: config.selfStatus, agentId: config.channel.agentId,
          authorizeSkillPage: runtime.authorizeSkillPage,
          developmentChannelIds: config.additionalChannelIds, cronDiagnosticsChannelId: config.cronDiagnosticsChannelId, logger: api.logger,
          sources: { listCron: () => listCronJobs(cron), inspectCron: names => inspectCronJobs(cron, names) },
          isOwner: ctx => {
            const live = ctx.getRuntimeConfig ? ctx.getRuntimeConfig() : ctx.runtimeConfig ?? ctx.config ?? api.runtime.config.current();
            // The host's own owner bit (continuation-aware) and an individually listed Slack owner, for automatic receipt information.
            return ctx.senderIsOwner === true && typeof ctx.requesterSenderId === 'string' && ctx.messageChannel === 'slack' &&
              (live?.commands?.ownerAllowFrom ?? []).includes('slack:' + ctx.requesterSenderId);
          } });
        api.registerTool(selfStatus.toolFactory, { names: ['rein_self_status'], optional: true });
      }
      api.on('before_agent_finalize', runtime.beforeAgentFinalize);
      api.on('after_tool_call', (event, ctx) => { runtime.afterToolCall(event, ctx); });
      if (continuation) {
        api.on('reply_dispatch', continuation.questionDispatched, { priority: -1000, eligibleDispatchKinds: ['agent'] });
        api.registerTool(continuation.toolFactory, { names: ['rein_continuation'], optional: true });
        api.on('message_sending', continuation.reportedFollowUpSending);
        api.on('message_received', continuation.messageReceived);
        if (!runControl.recordSpawn) api.on('after_tool_call', continuation.afterToolCall);
        api.on('gateway_start', continuation.gatewayStart);
      }
      // Native RunControl: ledger accepted spawns before continuation reconciles the receipt.
      if (runControl.recordSpawn) api.on('after_tool_call', async (event, ctx) => {
        if (ctx.agentId === config.channel.agentId) await runControl.recordSpawn(event, ctx);
        await continuation?.afterToolCall(event, ctx);
      });
      // #330 item 2: human turns queued before an admitted participant's stop word are cancelled. rein-acp detects
      // the stop itself (same native stop words as rein-run-stop, no shared state): a before_dispatch observer just
      // ahead of rein-run-stop (1001 > 1000, never claims) records the cutoff, and a highest-priority reply_dispatch
      // observer discards it when the stop message was not claimed, so no stop happened.
      const stopCutoff = createStopCutoff({ config, options: config.stopCutoff, authorize, hasControlCommand, logger: api.logger,
        isAbortRequestText: text => isAbortRequestText(text), hasActiveRun: sessionKey => resolveActiveEmbeddedRunSessionId(sessionKey) });
      api.on('before_dispatch', (event, ctx) => { stopCutoff.beforeDispatch(event, ctx); }, { priority: STOP_CUTOFF_PRIORITY });
      api.on('reply_dispatch', event => { stopCutoff.stopReachedDispatch(event); }, { priority: STOP_SEEN_PRIORITY, eligibleDispatchKinds: ['agent'] });
      // One reply_payload_sending handler: a stop-cancelled turn first, then continuation's reviewed replies.
      api.on('reply_payload_sending', async (event, ctx) => stopCutoff.replyPayloadSending(event, ctx) ??
        await continuation?.reviewedReplySending(event, ctx) ?? await receiptReplies?.sending(event, ctx) ?? cronReplies?.replyPayloadSending(event, ctx));
      // One gateway_stop handler: steered-request notices are memory-only and end with the gateway.
      api.on('gateway_stop', async (event, ctx) => { steered.stop(); await continuation?.gatewayStop(event, ctx); });
      // #329: a human Slack message that actually reached agent dispatch. reply_dispatch is a claiming hook that
      // runs after before_dispatch and in priority order, stopping at the first claim, so this lowest-priority
      // observer sees no message that rein-run-stop (before_dispatch), Slack participation (reply_dispatch 200),
      // rein-router's participation fallback (199) or acknowledgements (-1000, which never claims) consumed;
      // native fast abort and fast approval end before both hooks. It only records and never claims.
      api.on('reply_dispatch', event => { steered.reachedDispatch(event); stopCutoff.reachedDispatch(event); }, { priority: -1001, eligibleDispatchKinds: ['agent'] });
      // #330: refuse a non-member's human message at dispatch, before OpenClaw stores it in the transcript.
      // After participation (200/199), before the acknowledgement and steered-request observers.
      const dispatchGuard = createDispatchGuard({ config, authorize, channels: 'task', hasControlCommand,
        hasActiveRun: sessionKey => Boolean(resolveActiveEmbeddedRunSessionId(sessionKey)), cacheMs: config.dispatchMembershipCache ? undefined : 0,
        message: 'Current trusted private-channel membership could not be verified.' });
      api.on('reply_dispatch', dispatchGuard.replyDispatch, { priority: DISPATCH_GUARD_PRIORITY, eligibleDispatchKinds: ['agent'],
        timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
      // Opt-in; only the configured Slack controller agent, never native child sessions.
      const wakeGuard = createWakeGuard({ limit: config.wakeContextLimitTokens, logger: api.logger, admitsWake: waker.admits,
        applies: ctx => ctx.agentId === config.channel.agentId && !isSubagentSessionKey(ctx.sessionKey) && !isAcpSessionKey(ctx.sessionKey) });
      api.on('before_agent_run', async (event, hostContext) => {
        // A queued Slack follow-up (OpenClaw 2026.11.13) reports the session-key peer as chatId; both the
        // task loop and continuation must see the channel it belongs to. Membership is still checked.
        const ctx = normalizeQueuedTaskTurn(config, hostContext);
        // The person's own next turn reached the host, admitted or not: no resend notice for them.
        if (ctx.agentId === config.channel.agentId) steered.humanTurn(ctx);
        // Before any authority or inventory work: an oversized background wake never reaches a model.
        const oversized = wakeGuard?.(event, ctx);
        if (oversized) return oversized;
        // Fallback for the stop-cutoff verdict (#330): 11.13 runs before_prompt_build first, which normally decided it.
        if (ctx.agentId === config.channel.agentId) await stopCutoff.beforeAgentRun(event, ctx);
        const admitted = await runtime.beforeAgentRun(event, ctx);
        // The uncached backstop refused this sender: the dispatch guard checks them again from the next message (#330 Q1).
        if (admitted?.outcome === 'block') { dispatchGuard.forget(hostContext); stopCutoff.runRefused(ctx); return admitted; }
        if (ctx.agentId === config.channel.agentId) {
          const interactive = runtime.turnKind(ctx.runId) === 'interactive';
          steered.runStarted(ctx, { human: interactive });
          stopCutoff.runStarted(ctx);
          // The uncached backstop admitted this sender's turn: their next message may reuse it once at dispatch.
          if (interactive) dispatchGuard.confirm(hostContext);
        }
        await continuation?.beforeAgentRun(event, ctx);
        return admitted;
      }, { priority: 200, timeoutMs: continuation ? DEVELOPMENT_AUTH_TIMEOUT_MS * 4 + 5000 : DEVELOPMENT_AUTH_TIMEOUT_MS * 2 + 1000 });
      api.on('before_prompt_build', async (event, ctx) => {
        // #330: on 11.13 this runs before before_agent_run, so the stop-cutoff verdict is made here, once per run.
        // A turn queued before a stop gets only its cancellation instruction and no tools.
        const stopped = ctx.agentId === config.channel.agentId ? await stopCutoff.beforePromptBuild(event, ctx) : undefined;
        if (stopped?.toolsAllow) return stopped;
        const base = await runtime.beforePromptBuild(event, ctx), extra = continuation?.beforePromptBuild(event, normalizeQueuedTaskTurn(config, ctx), base?.prependContext);
        // A stale continuation review wake (#350) also narrows the tool surface to none.
        const merged = extra ? { ...base, ...(extra.appendContext ? { appendContext: extra.appendContext } : {}),
          ...(extra.toolsAllow ? { toolsAllow: extra.toolsAllow } : {}),
          prependContext: [base?.prependContext, extra.prependContext].filter(Boolean).join('\n') } : base;
        // A real request handed a cancelled turn's stalled-recovery guidance keeps its tools, with a counter-instruction.
        return stopped ? { ...merged, prependContext: [stopped.prependContext, merged?.prependContext].filter(Boolean).join('\n') } : merged;
      });
      // #330: the user turn 11.13 writes just before a turn's prompt build carries its Slack ID (direct turns);
      // the stop cutoff only notes it and never changes or blocks the write.
      api.on('before_message_write', (event, ctx) => { stopCutoff.messageWritten(event, ctx); });
      api.on('before_tool_call', async (event, ctx) => {
        const stopped = stopCutoff.beforeToolCall(ctx);
        if (stopped) return stopped;
        const base = await runtime.beforeToolCall(event, ctx);
        if (base?.block) return base;
        const extra = await continuation?.beforeToolCall(base?.params ? { ...event, params: base.params } : event, ctx);
        return extra ?? base;
      }, { priority: 200, timeoutMs: continuation ? DEVELOPMENT_AUTH_TIMEOUT_MS * 6 + 5000 : DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
      api.on('agent_end', async (event, ctx) => {
        cronReplies?.agentEnd(event, ctx);
        steered.runEnded(ctx);
        stopCutoff.runEnded(ctx);
        // Give the managed sender first custody of an interrupted review.
        // A separate development notice would otherwise repeat its PR links.
        await continuation?.agentEnd(event, ctx);
        await runtime.agentEnd(event, ctx);
      });
      return;
    }
    assertAcpRuntimeConfig(config, api.config);
    const runtime = createDirectorAcp({ config, authorize });
    // #330: the Director's membership refusal also happens at dispatch, before the text is stored.
    const dispatchGuard = createDispatchGuard({ config, authorize, channels: 'director', hasControlCommand, message: DIRECTOR_REFUSAL,
      hasActiveRun: sessionKey => Boolean(resolveActiveEmbeddedRunSessionId(sessionKey)), cacheMs: config.dispatchMembershipCache ? undefined : 0 });
    api.on('reply_dispatch', dispatchGuard.replyDispatch, { priority: DISPATCH_GUARD_PRIORITY, eligibleDispatchKinds: ['agent'],
      timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('before_agent_run', async (event, ctx) => {
      const admitted = await runtime.beforeAgentRun(event, ctx);
      // The guard maps a queued follow-up's context to its channel itself. A backstop refusal drops any cached
      // membership; an admitted human turn (the Director refuses every human it cannot verify) re-arms it once.
      if (admitted?.outcome === 'block') dispatchGuard.forget(ctx); else dispatchGuard.confirm(ctx);
      return admitted;
    }, { priority: 200, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('before_prompt_build', runtime.beforePromptBuild);
    api.on('before_tool_call', runtime.beforeToolCall, { priority: 200, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('agent_end', runtime.agentEnd);
  },
});
