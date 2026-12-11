import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { makeSlackAuthorization, normalizeSlackSource, parseMemberChannels, sameSlackConversation, slackScope } from './slack-authority.mjs';

export const CMO_ID = 'cmo-nori';
export const PLUGIN_ID = 'rein-cmo';
export const EDITORIAL_TOOL = 'rein_cmo_editorial';
export const SUPERVISOR_TOOL = 'rein_cmo_supervise';
export const DELEGATE_TOOL = 'rein_cmo_delegate';

const HOST_ACTOR = Object.freeze({ role: 'cmo', id: CMO_ID });
const RECOVERY_ACTOR = Object.freeze({ role: 'operator', id: 'host:rein-cmo-recovery' });
const ADMISSION_TIMEOUT_MS = 5000;
const LAUNCH_WINDOW_MS = 60000;
const tokenCount = value => Number.isSafeInteger(value) && value >= 0;
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = value => typeof value === 'string' && value.trim() === value && value.length > 0;
const requesterKeys = ['agentId', 'channel', 'accountId', 'conversationId', 'senderId'];
const spawnArgs = new Set(['runtime', 'agentId', 'task', 'label', 'mode', 'context', 'cleanup', 'thread', 'completionTarget', 'sandbox']);

export const SCHEDULES = Object.freeze({
  discovery: Object.freeze({
    expression: '12 * * * *',
    task: 'Review new leads in the offline ingestion queue. Record an evidence-backed public project association or a skip reason when warranted. Report the latest imported batch time, or that no batch has been imported. This offline job does not check X login.',
  }),
  planning: Object.freeze({
    expression: '30 9 * * 1',
    task: 'Choose an evidence-backed public project result for the developer audience. Prepare an editorial draft with source, CTA and audience when sufficient evidence is available.',
  }),
  publishing: Object.freeze({
    expression: '15 10 * * 2,4,6',
    task: 'Check review and scheduling status of eligible originals. Report account binding and any recorded pause reason. Live login is checked in the editor terminal. Keep drafting, approval and publication as separate steps.',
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
  const invalid = () => { throw new Error('Invalid CMO host configuration.'); };
  const slackMemberChannels = parseMemberChannels(value?.slackMemberChannels, invalid);
  const delegates = value?.delegates ?? [];
  if (typeof value?.dbPath !== 'string' || typeof value.cronBindingsPath !== 'string' ||
      !isAbsolute(value.dbPath) || !isAbsolute(value.cronBindingsPath) ||
      value.dbPath === value.cronBindingsPath ||
      !Array.isArray(delegates) || (!delegates.length && !slackMemberChannels.length) ||
      !delegates.every(entry => isBinding(entry) && entry.agentId === 'main') ||
      slackMemberChannels.some(scope => scope.agentId === CMO_ID) ||
      (value.supervisors !== undefined && (!Array.isArray(value.supervisors) ||
        !value.supervisors.every(entry => isBinding(entry) && entry.agentId !== CMO_ID)))) {
    invalid();
  }
  return { ...value, delegates, ...(slackMemberChannels.length ? { slackMemberChannels } : {}) };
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
  return facts.owner === true && bindings?.find(entry => requesterKeys.every(key =>
    entry[key] === facts[key] || (key === 'conversationId' && facts.channel === 'slack' &&
      sameSlackConversation({ ...entry, channelId: entry.conversationId }, facts.sessionKey ?? '', facts.conversationId))));
}

function hookRequester(ctx) {
  return {
    owner: ctx.requester?.senderIsOwner,
    sessionKey: ctx.sessionKey,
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
    sessionKey: ctx.sessionKey,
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
  authorizeSlack = makeSlackAuthorization(), memberWorkerSandboxed = () => false,
}) {
  const pending = new Map();
  const children = new Map();
  const managedChildren = new Map();
  const runs = new Map();
  const slackTurns = new Map();

  function observeSlackTurn(ctx) {
    slackTurns.delete(ctx.runId);
    if (ctx.channel !== 'slack') return;
    const channels = currentConfig()?.slackMemberChannels;
    if (!channels?.length) return;
    const source = normalizeSlackSource(channels, ctx);
    if (!slackScope(channels, source) || !nonempty(source.sessionId)) return;
    for (const [id, entry] of slackTurns) if (entry.expires <= now()) slackTurns.delete(id);
    if (slackTurns.size >= 4096) return;
    const { agentId, runId, sessionKey, sessionId, senderId, accountId, chatId,
      channel, messageProvider, channelContext, inputProvenance, trigger } = source;
    slackTurns.set(runId, { expires: now() + 60 * 60 * 1000, source: {
      agentId, runId, sessionKey, sessionId, senderId, accountId, chatId, channel, messageProvider,
      channelContext, inputProvenance, trigger,
    } });
  }

  function scopedRequester(config, ctx, requester) {
    if (requester.channel !== 'slack' || !nonempty(ctx.sessionKey)) return undefined;
    return config?.slackMemberChannels?.find(scope => scope.agentId === requester.agentId &&
      scope.accountId === requester.accountId &&
      sameSlackConversation(scope, ctx.sessionKey, requester.conversationId));
  }

  function sourceForRequester(ctx, requester, scope) {
    const observed = slackTurns.get(ctx.runId);
    if (!observed || observed.expires <= now()) return undefined;
    const source = observed.source;
    if (source.agentId !== requester.agentId || source.accountId !== requester.accountId ||
        source.senderId !== requester.senderId || source.sessionKey !== ctx.sessionKey ||
        source.sessionId !== ctx.sessionId || !slackScope([scope], source)) return undefined;
    return source;
  }

  function currentSlackScope(source) {
    return slackScope(currentConfig()?.slackMemberChannels ?? [], source);
  }

  async function recheckSlack(source) {
    const scope = currentSlackScope(source);
    if (!scope || !await authorizeSlack(scope, source)) return false;
    const current = currentSlackScope(source);
    return Boolean(current && current.workspaceId === scope.workspaceId &&
      current.botTokenEnvVar === scope.botTokenEnvVar);
  }

  function currentDelegation(config, grant) {
    return grant.source ? Boolean(slackScope(config?.slackMemberChannels ?? [], grant.source)) :
      Boolean(matchesRequester(config?.delegates, grant.requester));
  }

  function pruneAdmissions() {
    const time = now();
    for (const [key, run] of runs) if (run.expires <= time) runs.delete(key);
    for (const map of [pending, children, managedChildren]) {
      for (const [key, entry] of map) if (entry.expires <= time) map.delete(key);
    }
  }

  function beforeToolCall(event, ctx) {
    const safeToolGateway = event.toolName === 'tool_search' ||
      (['dispatch_action', 'tool_call', 'tool_describe'].includes(event.toolName) && [EDITORIAL_TOOL, `plugin:${PLUGIN_ID}:${EDITORIAL_TOOL}`].includes(event.params?.id));
    if (ctx.agentId === CMO_ID && event.toolName !== EDITORIAL_TOOL && !safeToolGateway) {
      return blockTool('This action is outside the CMO editorial tools.');
    }
    if (event.toolName !== 'sessions_spawn' ||
        typeof event.params?.agentId !== 'string' || event.params.agentId.trim().toLowerCase() !== CMO_ID) return undefined;
    const config = currentConfig();
    const requester = hookRequester(ctx);
    const blocked = () => blockTool('CMO delegation requires an authorized operator or current member of a configured Slack channel.');
    if (!config || !nonempty(ctx.sessionKey) || !nonempty(ctx.runId) || ctx.trigger !== 'user' ||
        ctx.abortSignal?.aborted || !nonempty(event.params.task) || event.params.task.length > 8000 ||
        ![undefined, 'subagent'].includes(event.params.runtime) ||
        Object.keys(event.params).some(key => !spawnArgs.has(key))) return blocked();
    if (scopedRequester(config, ctx, requester)) {
      return blockTool('Use rein_cmo_delegate for CMO delegation in this Slack channel.');
    }
    if (!matchesRequester(config.delegates, requester)) return blocked();
    pruneAdmissions();
    const label = `cmo-${randomUUID()}`;
    pending.set(label, { requester, sessionKey: ctx.sessionKey, expires: now() + LAUNCH_WINDOW_MS });
    return {
      params: {
        runtime: 'subagent', agentId: CMO_ID, task: event.params.task, label,
        mode: 'run', context: 'isolated', cleanup: 'keep', thread: false, completionTarget: 'parent',
      },
    };
  }

  async function delegateSlack(ctx, task, launch) {
    const candidate = supervisorCandidate(ctx);
    const source = candidate?.scope && sourceForRequester(ctx, candidate.requester, candidate.scope);
    if (!source || !nonempty(task) || task.length > 8000 || !await recheckSlack(source)) {
      throw new Error('CMO delegation requires a current member of its configured Slack channel.');
    }
    const { config, scope } = candidate;
    const actorId = `slack:${scope.workspaceId}:${source.senderId}`;
    const key = createHash('sha256').update(JSON.stringify([
      actorId, source.accountId, source.chatId, source.sessionId, source.runId, task,
    ])).digest('hex').slice(0, 32);
    const runId = `cmo-member-${key}`;
    const sessionKey = `agent:${CMO_ID}:subagent:${runId}`;
    if (!memberWorkerSandboxed(sessionKey)) throw new Error('The CMO worker sandbox is unavailable.');
    const assertion = () => {
      ctx.assertInvocationCurrent();
      if (!currentSlackScope(source) || !sourceForRequester(ctx, candidate.requester, scope) ||
          currentConfig()?.dbPath !== config.dbPath) {
        throw new Error('Slack CMO delegation is no longer authorized.');
      }
    };
    assertion();
    const { paused, run } = runAction(config.dbPath, 'delegation_state', { runId }, RECOVERY_ACTOR);
    const receipt = { runId, childSessionKey: sessionKey };
    if (run) return { ...receipt, status: 'already_submitted', outcome: run.outcome };
    if (paused) throw new Error('CMO is paused. The editorial task was not started.');
    pruneAdmissions();
    const previous = managedChildren.get(runId);
    if (previous?.launch) return await previous.launch;

    const grant = { actorId, source, childSessionKey: sessionKey, expires: now() + LAUNCH_WINDOW_MS };
    managedChildren.set(runId, grant);
    grant.launch = (async () => {
      try {
        const started = await launch({
          sessionKey, message: task, idempotencyKey: runId, lane: 'subagent', deliver: false,
          toolsAlsoAllow: [EDITORIAL_TOOL], assertCurrent: assertion,
        });
        if (started.runId !== runId || started.sessionKey !== sessionKey) {
          throw new Error('CMO worker returned an unexpected receipt.');
        }
        return { ...receipt, status: 'accepted' };
      } catch (error) {
        managedChildren.delete(runId);
        throw error;
      }
    })();
    return await grant.launch;
  }

  function subagentSpawned(event, ctx) {
    if (event.agentId !== CMO_ID || event.mode !== 'run' || event.threadRequested ||
        !event.childSessionKey?.startsWith(`agent:${CMO_ID}:subagent:`) || !nonempty(event.runId)) return;
    pruneAdmissions();
    const admission = pending.get(event.label);
    const config = currentConfig();
    if (!admission || admission.sessionKey !== ctx.requesterSessionKey ||
        !currentDelegation(config, admission)) return;
    pending.delete(event.label);
    children.set(event.runId, { ...admission, childSessionKey: event.childSessionKey });
  }

  async function beforeAgentRun(_event, ctx) {
    if (ctx.agentId !== CMO_ID) {
      observeSlackTurn(ctx);
      return;
    }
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
        while (!managedChildren.has(ctx.runId) && !children.has(ctx.runId) && pending.size && now() < deadline) await pause(25);
        child = managedChildren.get(ctx.runId) ?? children.get(ctx.runId);
        if (child?.childSessionKey === ctx.sessionKey && currentDelegation(currentConfig(), child) &&
            (!child.source || (memberWorkerSandboxed(ctx.sessionKey) && await recheckSlack(child.source)))) job = 'delegation';
      } else if (ctx.trigger === 'cron') {
        job = jobForCron(ctx, loadBindings(config.cronBindingsPath));
      }
      if (!job) return blockRun('cmo_origin_required', 'CMO runs require an authorized delegation or registered cron job.');
      if (runs.has(ctx.runId)) return;

      await runAction(config.dbPath, 'recover_runs', {}, RECOVERY_ACTOR);
      const actor = child?.actorId ? { ...HOST_ACTOR, id: child.actorId } : HOST_ACTOR;
      const started = await runAction(config.dbPath, 'start_run', { runId: ctx.runId, job }, actor);
      if (started.outcome !== 'running') {
        return blockRun('cmo_run_already_settled', 'This CMO run has already been recorded.');
      }
      runs.set(ctx.runId, {
        job, sessionKey: ctx.sessionKey, child, actor, dbPath: config.dbPath, usages: [],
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
    slackTurns.delete(event.runId);
    if (!run || (event.agentId && event.agentId !== CMO_ID) ||
        (event.sessionKey && event.sessionKey !== run.sessionKey)) return;
    runs.delete(event.runId);
    children.delete(event.runId);
    managedChildren.delete(event.runId);
    const runtimeFailed = event.data.phase === 'error' || event.data.aborted === true;
    const errorCode = runtimeFailed ? 'agent_runtime_failed' :
      run.editorialActionCompleted ? undefined : 'editorial_tool_not_used';
    const outcome = errorCode ? 'failed' : 'success';
    const usage = usageOf(run.usages);
    // Native event listeners are synchronous. Handle the asynchronous store write explicitly.
    Promise.resolve().then(() => runAction(run.dbPath, 'finish_run', {
      runId: event.runId, outcome, errorCode, usage,
    }, run.actor)).catch(() => warn('CMO run settlement could not record runtime evidence.'));
  }

  async function editorialCaller(ctx) {
    if (ctx.agentId !== CMO_ID || typeof ctx.assertInvocationCurrent !== 'function') return undefined;
    const run = runs.get(ctx.runId);
    const config = currentConfig();
    if (!run || !config || config.dbPath !== run.dbPath || ctx.sessionKey !== run.sessionKey) return undefined;
    if (run.child) {
      if (!currentDelegation(config, run.child) ||
          (run.child.source && (!await recheckSlack(run.child.source) ||
            runs.get(ctx.runId) !== run || currentConfig()?.dbPath !== run.dbPath ||
            !memberWorkerSandboxed(ctx.sessionKey)))) return undefined;
    } else if (jobForCron({
      ...ctx, trigger: 'cron', jobId: ctx.inputProvenance?.jobId,
    }, loadBindings(config.cronBindingsPath)) !== run.job) return undefined;
    return { dbPath: config.dbPath, actor: HOST_ACTOR };
  }

  function editorialActionCompleted(ctx) {
    const run = runs.get(ctx.runId);
    if (run?.sessionKey === ctx.sessionKey) run.editorialActionCompleted = true;
  }

  function supervisorCandidate(ctx) {
    if (typeof ctx.assertInvocationCurrent !== 'function' || !nonempty(ctx.runId) ||
        ctx.inputProvenance?.kind === 'inter_session' || ctx.inputProvenance?.kind === 'internal_system') return undefined;
    const config = currentConfig();
    const requester = toolRequester(ctx);
    const scope = scopedRequester(config, ctx, requester);
    const owner = !scope && matchesRequester(config?.supervisors, requester);
    return scope || owner ? { config, requester, scope } : undefined;
  }

  function slackSupervisorCandidate(ctx) {
    return supervisorCandidate(ctx)?.scope;
  }

  async function supervisorCaller(ctx) {
    const candidate = supervisorCandidate(ctx);
    if (!candidate) return undefined;
    const { config, requester, scope } = candidate;
    if (scope) {
      const source = sourceForRequester(ctx, requester, scope);
      if (!source || !await recheckSlack(source) ||
          currentConfig()?.dbPath !== config.dbPath || !sourceForRequester(ctx, requester, scope)) return undefined;
      return { dbPath: config.dbPath, actor: {
        role: 'supervisor', id: `slack:${scope.workspaceId}:${source.senderId}`,
      } };
    }
    return { dbPath: config.dbPath, actor: { role: 'supervisor', id: [
      requester.agentId, requester.channel, requester.accountId, requester.senderId,
    ].join(':') } };
  }

  return {
    beforeToolCall, subagentSpawned, beforeAgentRun, llmOutput, executionSettled,
    editorialCaller, editorialActionCompleted, supervisorCaller, supervisorCandidate, slackSupervisorCandidate, delegateSlack,
  };
}
