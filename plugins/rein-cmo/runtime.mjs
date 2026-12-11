import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export const CMO_ID = 'cmo-nori';
export const PLUGIN_ID = 'rein-cmo';
export const EDITORIAL_TOOL = 'rein_cmo_editorial';
export const SUPERVISOR_TOOL = 'rein_cmo_supervise';

const HOST_ACTOR = Object.freeze({ role: 'cmo', id: CMO_ID });
const RECOVERY_ACTOR = Object.freeze({ role: 'operator', id: 'host:rein-cmo-recovery' });
const ADMISSION_TIMEOUT_MS = 5000;
const LAUNCH_WINDOW_MS = 60000;
const tokenCount = value => Number.isSafeInteger(value) && value >= 0;
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim() === value && value.length > 0;
const requesterKeys = ['agentId', 'channel', 'accountId', 'conversationId', 'senderId'];
const spawnArgs = new Set(['runtime', 'agentId', 'task', 'label', 'mode', 'context', 'cleanup', 'thread', 'completionTarget']);

export const SCHEDULES = Object.freeze({
  discovery: Object.freeze({
    expression: '12 * * * *',
    task: 'Review new leads in the offline ingestion queue. Record an evidence-backed public project association or a skip reason when warranted. Report connection_pending if the live scan is unavailable.',
  }),
  planning: Object.freeze({
    expression: '30 9 * * 1',
    task: 'Choose an evidence-backed public project result for the developer audience. Prepare an editorial draft with source, CTA and audience when sufficient evidence is available.',
  }),
  publishing: Object.freeze({
    expression: '15 10 * * 2,4,6',
    task: 'Check review and scheduling status of eligible originals. Report the current connection status. Keep drafting, approval and publication as separate steps.',
  }),
  measurement: Object.freeze({
    expression: '30 11 * * *',
    task: 'Check the recorded 24-hour and seven-day measurements and surface missing coverage as unknown.',
  }),
  weekly_review: Object.freeze({
    expression: '0 14 * * 5',
    task: 'Review available verified posts and measurements. Record one testable experiment with its hypothesis, success measure and evidence for next week.',
  }),
});

export function validatePluginConfig(value) {
  const isBinding = entry => plainObject(entry) &&
    Object.keys(entry).length === requesterKeys.length &&
    requesterKeys.every(key => nonempty(entry[key])) &&
    /^[a-z0-9][a-z0-9_-]*$/.test(entry.agentId);
  if (!isAbsolute(value?.dbPath ?? '') || !isAbsolute(value?.cronBindingsPath ?? '') ||
      value.dbPath === value.cronBindingsPath ||
      !Array.isArray(value.delegates) || !value.delegates.length ||
      !value.delegates.every(entry => isBinding(entry) && entry.agentId === 'main') ||
      (value.supervisors !== undefined && (!Array.isArray(value.supervisors) ||
        !value.supervisors.every(entry => isBinding(entry) && entry.agentId !== CMO_ID)))) {
    throw new Error('Invalid CMO host configuration.');
  }
  return value;
}

export function readCronBindings(file) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return {};
  if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0 || stat.size > 4096) {
    throw new Error('CMO cron bindings must be a private file.');
  }
  const bindings = JSON.parse(readFileSync(file, 'utf8'));
  if (!plainObject(bindings) ||
      Object.entries(bindings).some(([id, job]) => !/^[\w-]{1,128}$/.test(id) || !Object.hasOwn(SCHEDULES, job)) ||
      new Set(Object.values(bindings)).size !== Object.keys(bindings).length) {
    throw new Error('Invalid CMO cron bindings.');
  }
  return bindings;
}

function matchesRequester(bindings, facts) {
  return facts.owner === true && bindings?.find(entry => requesterKeys.every(key => entry[key] === facts[key]));
}

function hookRequester(ctx) {
  return {
    owner: ctx.requester?.senderIsOwner,
    agentId: ctx.agentId,
    channel: ctx.requester?.channel,
    accountId: ctx.requester?.accountId,
    conversationId: ctx.channelId,
    senderId: ctx.requester?.senderId,
  };
}

export function toolRequester(ctx) {
  return {
    owner: ctx.senderIsOwner,
    agentId: ctx.agentId,
    channel: ctx.messageChannel,
    accountId: ctx.agentAccountId,
    conversationId: ctx.nativeChannelId,
    senderId: ctx.requesterSenderId,
  };
}

function jobForCron(ctx, bindings) {
  const source = ctx.inputProvenance;
  if (ctx.trigger !== 'cron' || source?.kind !== 'internal_system' || source.sourceTool !== 'cron' ||
      typeof ctx.jobId !== 'string' || ctx.jobId !== source.jobId || source.sourceSessionKey !== ctx.sessionKey ||
      !Object.hasOwn(bindings, ctx.jobId)) return undefined;
  const prefix = `agent:${CMO_ID}:cron:${ctx.jobId}`;
  return ctx.sessionKey === prefix || ctx.sessionKey.startsWith(prefix + ':') ? bindings[ctx.jobId] : undefined;
}

function usageOf(events) {
  if (!events.length) return undefined;
  const usage = {};
  const parts = {
    input: value => tokenCount(value?.input) && value.input + (value.cacheRead ?? 0) + (value.cacheWrite ?? 0),
    cached: value => value?.cacheRead,
    output: value => value?.output,
  };
  for (const [key, get] of Object.entries(parts)) {
    const counts = events.map(get);
    if (!counts.every(tokenCount)) continue;
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (tokenCount(total)) usage[key] = total;
  }
  return Object.keys(usage).length ? usage : undefined;
}

const blockTool = blockReason => ({ block: true, blockReason });
const blockRun = (reason, message) => ({ outcome: 'block', reason, message });

export function createEditorialRuntime({
  currentConfig, runAction, warn, loadBindings = readCronBindings, now = Date.now, pause = delay,
}) {
  const pending = new Map();
  const children = new Map();
  const runs = new Map();

  function pruneAdmissions() {
    const time = now();
    for (const [key, run] of runs) if (run.expires <= time) runs.delete(key);
    for (const map of [pending, children]) {
      for (const [key, entry] of map) if (entry.expires <= time) map.delete(key);
    }
  }

  function beforeToolCall(event, ctx) {
    const safeToolGateway = event.toolName === 'tool_search' ||
      (['dispatch_action', 'tool_call', 'tool_describe'].includes(event.toolName) && [EDITORIAL_TOOL, `plugin:${PLUGIN_ID}:${EDITORIAL_TOOL}`].includes(event.params?.id));
    if (ctx.agentId === CMO_ID && event.toolName !== EDITORIAL_TOOL && !safeToolGateway) {
      return blockTool('This action is outside the CMO editorial tools.');
    }
    if (event.toolName !== 'sessions_spawn' || (typeof event.params?.agentId !== 'string' || event.params.agentId.trim().toLowerCase() !== CMO_ID)) {
      return undefined;
    }
    const config = currentConfig();
    const requester = hookRequester(ctx);
    if (!config || !matchesRequester(config.delegates, requester) || !nonempty(ctx.sessionKey) ||
        !nonempty(ctx.runId) || ctx.trigger !== 'user' || ctx.abortSignal?.aborted ||
        !nonempty(event.params.task) || event.params.task.length > 8000 ||
        ![undefined, 'subagent'].includes(event.params.runtime) ||
        Object.keys(event.params).some(key => !spawnArgs.has(key))) {
      return blockTool('CMO delegation requires a configured operator conversation.');
    }
    pruneAdmissions();
    const label = `cmo-${randomUUID()}`;
    pending.set(label, { requester, sessionKey: ctx.sessionKey, expires: now() + LAUNCH_WINDOW_MS });
    // Only the task passes through. Native controls select a fresh, isolated, non-thread-bound child.
    return {
      params: {
        runtime: 'subagent', agentId: CMO_ID, task: event.params.task, label,
        mode: 'run', context: 'isolated', cleanup: 'keep', thread: false, completionTarget: 'parent',
      },
    };
  }

  function subagentSpawned(event, ctx) {
    if (event.agentId !== CMO_ID || event.mode !== 'run' || event.threadRequested ||
        !event.childSessionKey?.startsWith(`agent:${CMO_ID}:subagent:`) || !nonempty(event.runId)) return;
    pruneAdmissions();
    const admission = pending.get(event.label);
    const config = currentConfig();
    if (!admission || admission.sessionKey !== ctx.requesterSessionKey ||
        !config || !matchesRequester(config.delegates, admission.requester)) return;
    pending.delete(event.label);
    children.set(event.runId, { ...admission, childSessionKey: event.childSessionKey });
  }

  async function beforeAgentRun(_event, ctx) {
    if (ctx.agentId !== CMO_ID) return;
    const config = currentConfig();
    if (!config || !nonempty(ctx.runId) || !nonempty(ctx.sessionKey)) {
      return blockRun('cmo_identity_required', 'CMO runs require a provisioned host identity.');
    }

    try {
      pruneAdmissions();
      let job;
      let child;
      if (ctx.sessionKey.startsWith(`agent:${CMO_ID}:subagent:`)) {
        const deadline = now() + ADMISSION_TIMEOUT_MS;
        // The Gateway can accept the child before the native spawned hook is dispatched.
        while (!children.has(ctx.runId) && pending.size && now() < deadline) await pause(25);
        child = children.get(ctx.runId);
        if (child?.childSessionKey === ctx.sessionKey &&
            matchesRequester(currentConfig()?.delegates, child.requester)) job = 'delegation';
      } else if (ctx.trigger === 'cron') {
        job = jobForCron(ctx, loadBindings(config.cronBindingsPath));
      }
      if (!job) return blockRun('cmo_origin_required', 'CMO runs require an authorized delegation or registered cron job.');
      if (runs.has(ctx.runId)) return;

      await runAction(config.dbPath, 'recover_runs', {}, RECOVERY_ACTOR);
      const started = await runAction(config.dbPath, 'start_run', { runId: ctx.runId, job }, HOST_ACTOR);
      if (started.outcome !== 'running') {
        return blockRun('cmo_run_already_settled', 'This CMO run has already been recorded.');
      }
      runs.set(ctx.runId, {
        job, sessionKey: ctx.sessionKey, child, dbPath: config.dbPath, usages: [],
        expires: now() + 30 * 60 * 1000,
      });
    } catch {
      warn('CMO run admission could not record runtime evidence.');
      return blockRun('cmo_runtime_unavailable', 'The CMO runtime is unavailable.');
    }
  }

  function llmOutput(event, ctx) {
    if (ctx.agentId !== CMO_ID || event.runId !== ctx.runId) return;
    const run = runs.get(ctx.runId);
    if (run?.sessionKey === ctx.sessionKey) run.usages.push(event.usage);
  }

  function executionSettled(event) {
    if (event.stream !== 'lifecycle' || event.data?.executionSettled !== true ||
        !['end', 'error'].includes(event.data.phase)) return;
    const run = runs.get(event.runId);
    if (!run || (event.agentId && event.agentId !== CMO_ID) ||
        (event.sessionKey && event.sessionKey !== run.sessionKey)) return;
    runs.delete(event.runId);
    children.delete(event.runId);
    const runtimeFailed = event.data.phase === 'error' || event.data.aborted === true;
    const errorCode = runtimeFailed ? 'agent_runtime_failed' :
      run.editorialActionCompleted ? undefined : 'editorial_tool_not_used';
    const outcome = errorCode ? 'failed' : 'success';
    const usage = usageOf(run.usages);
    // Native event listeners are synchronous. Handle the asynchronous store write explicitly.
    Promise.resolve().then(() => runAction(run.dbPath, 'finish_run', {
      runId: event.runId, outcome, errorCode, usage,
    }, HOST_ACTOR)).catch(() => warn('CMO run settlement could not record runtime evidence.'));
  }

  function editorialCaller(ctx) {
    if (ctx.agentId !== CMO_ID || typeof ctx.assertInvocationCurrent !== 'function') return undefined;
    const run = runs.get(ctx.runId);
    const config = currentConfig();
    if (!run || !config || config.dbPath !== run.dbPath || ctx.sessionKey !== run.sessionKey) return undefined;
    if (run.child) {
      if (!matchesRequester(config.delegates, run.child.requester)) return undefined;
    } else if (jobForCron({
      ...ctx, trigger: 'cron', jobId: ctx.inputProvenance?.jobId,
    }, loadBindings(config.cronBindingsPath)) !== run.job) return undefined;
    return { dbPath: config.dbPath, actor: HOST_ACTOR };
  }

  function editorialActionCompleted(ctx) {
    const run = runs.get(ctx.runId);
    if (run?.sessionKey === ctx.sessionKey) run.editorialActionCompleted = true;
  }

  function supervisorCaller(ctx) {
    if (typeof ctx.assertInvocationCurrent !== 'function' || !nonempty(ctx.runId) ||
        ctx.inputProvenance?.kind === 'inter_session' || ctx.inputProvenance?.kind === 'internal_system') return undefined;
    const config = currentConfig();
    const requester = matchesRequester(config?.supervisors, toolRequester(ctx));
    if (!requester) return undefined;
    return { dbPath: config.dbPath, actor: { role: 'supervisor', id: [
      requester.agentId, requester.channel, requester.accountId, requester.senderId,
    ].join(':') } };
  }

  return {
    beforeToolCall, subagentSpawned, beforeAgentRun, llmOutput, executionSettled,
    editorialCaller, editorialActionCompleted, supervisorCaller,
  };
}
