import {
  CMO_ID, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL, createEditorialRuntime, validatePluginConfig,
} from './runtime.mjs';
import { runAction } from './store.mjs';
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

function toolRegistration({ name, label, description, actions, authorize, onAction }) {
  return {
    contextVersion: 2,
    create(ctx) {
      // OpenClaw prepares the tool surface before running admission hooks.
      // The CMO catalog can expose its name before the run has its evidence lease.
      if (name === EDITORIAL_TOOL ? ctx.agentId !== CMO_ID : !authorize(ctx)) return null;
      const properties = Object.assign({}, ...Object.values(actions).map(action => action.properties));
      return {
        name, label, description,
        parameters: {
          type: 'object', additionalProperties: false, required: ['action'],
          properties: { ...properties, action: { type: 'string', enum: Object.keys(actions) } },
        },
        async execute(_toolCallId, params) {
          ctx.assertInvocationCurrent();
          const caller = authorize(ctx);
          if (!caller) throw new Error('CMO editorial authority is no longer available.');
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
    const currentConfig = () => {
      const { plugins } = api.runtime.config.current() ?? api.config;
      const entry = plugins?.entries?.[PLUGIN_ID];
      if (!entry?.enabled || plugins.enabled === false || plugins.deny?.includes(PLUGIN_ID) ||
          (plugins.allow?.length && !plugins.allow.includes(PLUGIN_ID))) return undefined;
      return validatePluginConfig(entry.config);
    };
    const runtime = createEditorialRuntime({ currentConfig, runAction, warn: message => api.logger.warn(message) });
    api.on('before_tool_call', runtime.beforeToolCall, { priority: 950 });
    api.on('subagent_spawned', runtime.subagentSpawned);
    api.on('before_agent_run', runtime.beforeAgentRun, { priority: 950, timeoutMs: 6500 });
    api.on('llm_output', runtime.llmOutput);
    const unsubscribe = api.runtime.events.onAgentEvent(runtime.executionSettled);
    if (api.lifecycle.onDispose) api.lifecycle.onDispose(unsubscribe);
    else api.lifecycle.registerRuntimeLifecycle({ id: PLUGIN_ID, dispose: unsubscribe });

    api.registerTool(toolRegistration({
      name: EDITORIAL_TOOL,
      label: 'CMO editorial queue',
      description: 'Inspect the offline editorial queue (status; choose section and offset or find a lead by accountId and postId) and read one exact draft version (draft_history). Associate or skip a source post (review_lead), stage a draft (create_draft), revise it by expected version and reason (update_draft), or record a weekly experiment (weekly_review).',
      actions: editorialActions,
      authorize: runtime.editorialCaller,
      onAction: runtime.editorialActionCompleted,
    }), { names: [EDITORIAL_TOOL], optional: true });
    api.registerTool(toolRegistration({
      name: SUPERVISOR_TOOL,
      label: 'CMO supervision',
      description: 'Inspect editorial state (status), correct a specific draft by expected version and reason (correct_draft), or pause publishing with a reason (pause).',
      actions: supervisionActions,
      authorize: runtime.supervisorCaller,
    }), { names: [SUPERVISOR_TOOL], optional: true });
  },
};
