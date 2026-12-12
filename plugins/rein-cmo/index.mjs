import {
  CMO_ID, DELEGATE_TOOL, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL, createEditorialRuntime, validatePluginConfig,
} from './runtime.mjs';
import { runAction } from './store.mjs';
import { DEVELOPMENT_AUTH_TIMEOUT_MS } from '@rein-protocol/slack-trust/slack-development';
import { projectToolResult } from './tool-results.mjs';

const string = { type: 'string', minLength: 1 };
const version = { type: 'integer', minimum: 1 };
const draftFields = {
  body: string, sourceUrl: string, audience: string, cta: string,
  expiresAt: string, scheduledAt: string, sensitive: { type: 'boolean' },
};
const correction = {
  properties: { ...draftFields, draftId: string, expectedVersion: version, reason: string },
  required: ['draftId', 'expectedVersion', 'body', 'reason'],
};
const status = {
  properties: {
    section: { type: 'string', enum: ['drafts', 'leads', 'scans', 'runs', 'metrics', 'weekly', 'authorizedSources', 'dueMetrics'] },
    offset: { type: 'integer', minimum: 0, maximum: 200 },
    postId: string,
    accountId: string,
  },
  required: [],
};
const draftHistory = { properties: { draftId: string, expectedVersion: version }, required: ['draftId'] };
const editorialActions = {
  status,
  draft_history: draftHistory,
  review_lead: {
    properties: { accountId: string, postId: string, projectUrl: string, projectEvidence: string, skipReason: string },
    required: ['accountId', 'postId'],
  },
  create_draft: {
    properties: { ...draftFields, kind: { type: 'string', enum: ['original', 'trend_reply'] }, accountId: string, parentPostId: string },
    required: ['kind', 'body', 'sourceUrl', 'audience', 'cta'],
  },
  update_draft: correction,
  weekly_review: {
    properties: { week: string, experiment: string, hypothesis: string, successMeasure: string,
      evidence: { type: 'array', maxItems: 20, items: string }, previousOutcome: string },
    required: ['week', 'experiment', 'hypothesis', 'successMeasure'],
  },
};
const supervisionActions = {
  status,
  draft_history: draftHistory,
  correct_draft: correction,
  pause: { properties: { reason: string }, required: ['reason'] },
};

function toolRegistration({ name, label, description, select }) {
  return {
    contextVersion: 2,
    create(ctx) {
      // Native tool assembly precedes per-run admission. Scope eligibility only selects the catalog.
      const capability = select(ctx);
      if (!capability) return null;
      const { actions, authorize, onAction } = capability;
      const properties = Object.assign({}, ...Object.values(actions).map(action => action.properties));
      return {
        name, label, description,
        parameters: {
          type: 'object', additionalProperties: false, required: ['action'],
          properties: { ...properties, action: { type: 'string', enum: Object.keys(actions) } },
        },
        async execute(_toolCallId, params) {
          ctx.assertInvocationCurrent();
          const { action, ...args } = params ?? {};
          if (!Object.hasOwn(actions, action)) throw new Error('Invalid CMO editorial action.');
          const { properties, required } = actions[action];
          if (Object.keys(args).some(key => !Object.hasOwn(properties, key)) ||
              required.some(key => !Object.hasOwn(args, key))) {
            throw new Error('Invalid fields for the CMO editorial action.');
          }
          ctx.assertInvocationCurrent();
          if (action === 'status' && (
            (args.section !== undefined && !status.properties.section.enum.includes(args.section)) ||
            (args.offset !== undefined && (!Number.isInteger(args.offset) || args.offset < 0 || args.offset > 200)) ||
            ((args.postId !== undefined || args.accountId !== undefined) &&
              (args.section !== 'leads' || typeof args.postId !== 'string' || typeof args.accountId !== 'string'))
          )) throw new Error('Invalid CMO status view.');
          const caller = await authorize(ctx);
          if (!caller) throw new Error('CMO editorial authority is no longer available.');
          ctx.assertInvocationCurrent();
          const raw = runAction(caller.dbPath, action, args, caller.actor);
          const result = projectToolResult(action, raw, args);
          onAction?.(ctx);
          return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result };
        },
      };
    },
  };
}

export default {
  id: PLUGIN_ID,
  name: 'Nori editorial operations',
  register(api) {
    validatePluginConfig(api.pluginConfig);
    const currentHostConfig = () => api.runtime.config.current() ?? api.config;
    const currentConfig = () => {
      const { plugins } = currentHostConfig();
      const entry = plugins?.entries?.[PLUGIN_ID];
      if (!entry?.enabled || plugins.enabled === false || plugins.deny?.includes(PLUGIN_ID) ||
          (plugins.allow?.length && !plugins.allow.includes(PLUGIN_ID))) return undefined;
      return validatePluginConfig(entry.config);
    };
    const memberWorkerSandboxed = sessionKey => {
      const config = currentHostConfig();
      const agent = config.agents?.entries?.[CMO_ID];
      if (agent?.sandbox?.mode !== 'all' || agent.sandbox.scope !== 'session' ||
          agent.sandbox.workspaceAccess !== 'ro') return false;
      // Embedded attempts may omit the sandbox handle from before_agent_run. Ask the
      // public SDK how the host resolves the current CMO session's workspace authority.
      const authority = api.runtime.sandbox?.resolveWorkspaceAuthority({ config, agentId: CMO_ID, sessionKey });
      return authority?.sandboxed === true && authority.workspaceAccess === 'ro';
    };
    const runtime = createEditorialRuntime({ currentConfig, memberWorkerSandboxed, subagent: api.runtime.subagent, system: api.runtime.system, session: api.runtime.agent?.session, runAction, warn: message => api.logger.warn(message) });
    let recoveryTimer;
    let recovering = false;
    async function checkInterruptedReturns() {
      if (recovering) return;
      recovering = true;
      try { await runtime.recoverReturns(); }
      catch { api.logger.warn('CMO could not reconcile interrupted thread returns.'); }
      finally { recovering = false; }
    }
    api.registerService?.({
      id: 'rein-cmo-thread-returns',
      start() {
        recoveryTimer = setInterval(checkInterruptedReturns, 60000);
        recoveryTimer.unref();
        void checkInterruptedReturns();
      },
      stop() { clearInterval(recoveryTimer); },
    });
    api.on('before_tool_call', runtime.beforeToolCall, { priority: 950, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('subagent_spawned', runtime.subagentSpawned);
    api.on('before_agent_run', runtime.beforeAgentRun, { priority: 950, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 6500 });
    api.on('reply_dispatch', runtime.replyDispatch, { eligibleDispatchKinds: ['agent'] });
    api.on('reply_payload_sending', runtime.finalPayload);
    api.on('message_sending', runtime.messageSending);
    api.on('message_sent', runtime.messageSent);
    api.on('llm_output', runtime.llmOutput);
    api.on('before_prompt_build', runtime.returnPrompt);
    const unsubscribe = api.runtime.events.onAgentEvent(runtime.executionSettled);
    if (api.lifecycle.onDispose) api.lifecycle.onDispose(unsubscribe);
    else api.lifecycle.registerRuntimeLifecycle({ id: PLUGIN_ID, dispose: unsubscribe });

    api.registerTool(toolRegistration({
      name: EDITORIAL_TOOL,
      label: 'CMO editorial queue',
      description: 'Inspect the offline editorial queue (status; choose section and offset or find a lead by accountId and postId) and read one exact draft version (draft_history). Associate or skip a source post (review_lead), stage a draft (create_draft), revise it by expected version and reason (update_draft), or record a weekly experiment (weekly_review).',
      select: ctx => ctx.agentId === CMO_ID
        ? { actions: editorialActions, authorize: runtime.editorialCaller, onAction: runtime.editorialActionCompleted }
        : undefined,
    }), { names: [EDITORIAL_TOOL], optional: true });
    api.registerTool({
      contextVersion: 2,
      create(ctx) {
        if (!runtime.slackSupervisorCandidate(ctx)) return null;
        return {
          name: DELEGATE_TOOL, label: 'Delegate editorial work to CMO Nori',
          description: 'Use for social media on any platform: 写条推、发个动态、写评论、选题、内容日历、活动策划、社媒复盘, posts, threads, replies, campaigns and performance reviews. Delegate once even when the member does not mention CMO. Leave the writing to CMO. For queue, progress, corrections and pause use rein_cmo_supervise. Relay verified results and requested copy in the original thread. Keep internal tracking fields out of member replies.',
          parameters: {
            type: 'object', additionalProperties: false, required: ['task'],
            properties: { task: { type: 'string', minLength: 1, maxLength: 8000 } },
          },
          async execute(_toolCallId, params) {
            if (Object.keys(params ?? {}).length !== 1 || typeof params?.task !== 'string') {
              throw new Error('Supply a CMO editorial task.');
            }
            ctx.assertInvocationCurrent();
            const result = await runtime.delegateSlack(ctx, params.task, request => api.runtime.subagent.run(request));
            return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result };
          },
        };
      },
    }, { names: [DELEGATE_TOOL], optional: true });
    api.registerTool(toolRegistration({
      name: SUPERVISOR_TOOL,
      label: 'CMO supervision',
      description: 'Use status for existing work, including progress after delegation. Use correct_draft for a requested correction and pause for a requested stop. Look up draft IDs and versions internally; report the change or blocker in ordinary language.',
      select: ctx => runtime.supervisorCandidate(ctx)
        ? { actions: supervisionActions, authorize: runtime.supervisorCaller }
        : undefined,
    }), { names: [SUPERVISOR_TOOL], optional: true });
  },
};
