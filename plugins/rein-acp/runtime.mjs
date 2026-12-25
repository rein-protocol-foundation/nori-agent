import { validateAssignmentPolicy } from './assignment-intake.mjs';
import { parentContract } from '@rein-protocol/reply-presentation/task-result';
import { validateDevelopmentTurns } from './development-turns.mjs';
import { isAbsolute } from 'node:path';
import { developmentChannelFor, DEVELOPMENT_AUTH_TIMEOUT_MS } from '@rein-protocol/slack-trust/slack-development';
import { normalizeQueuedSlackChat } from '@rein-protocol/slack-trust/slack-queued-turn';
import { configuredDevelopmentChannels } from '@rein-protocol/slack-trust/host-config';
import { validateSelfStatusConfig } from './self-status.mjs';

export const ACP_TOOLS = ['sessions_spawn', 'subagents'];
// Native ACP admission requires these capabilities in the inherited tool surface.
// The controller's before_tool_call gate still blocks every local coding invocation.
export const ACP_HOST_TOOLS = [...ACP_TOOLS, 'apply_patch', 'edit', 'exec', 'process', 'read', 'write'];
const deny = blockReason => ({ block: true, blockReason });
const reason = 'ACP requires current membership in the configured trusted private Slack channel.';
/** #330: said in every controller prompt and every tool-time authorization refusal. */
export const AUTHORIZATION_REFUSAL_RULE = 'A refused request must not be retried or investigated; after an authorization refusal, end the turn.';
// Dispatch and admission show the same notice. Tool denials keep their internal reasons.
export const DIRECTOR_REFUSAL = 'Nori requires current membership in the configured trusted private Slack channel to use ACP.';
export const TASK_MEMBERSHIP_REFUSAL = 'Nori could not verify your current membership in this trusted private channel.';
const human = ctx => ctx.trigger === 'user' && (!ctx.inputProvenance || ctx.inputProvenance.kind === 'external_user');
// The compact Tool Search dispatcher: `tool_call` through OpenClaw 2026.9, `dispatch_action` from 2026.11.
// Both carry the same `{ id, args }` envelope. Kept local until the shared rein-acp envelope helper lands.
export const DISPATCH_TOOL_NAMES = new Set(['tool_call', 'dispatch_action']);
export const isDispatchEnvelope = event => DISPATCH_TOOL_NAMES.has(event?.toolName);
// The dispatcher schema declares exactly these envelope keys. Its argument reader also merges
// `args.<key>`, `input` and flattened top-level keys into the target call, so the Director admits
// only the declared shape and every gate below sees the whole inner call.
const ENVELOPE_KEYS = ['id', 'args'];
const strictEnvelope = envelope => envelope !== null && typeof envelope === 'object' && !Array.isArray(envelope) &&
  Object.keys(envelope).every(key => ENVELOPE_KEYS.includes(key));

// A Slack message queued behind an active turn runs as a follow-up with a lowercased chatId and no
// NativeChannelId (#324); the exact accepted representation lives in packages/slack-trust/slack-queued-turn.mjs,
// shared with the router's authorizers (#339). This adds the configured agent and account.
export function normalizeQueuedSlackTurn(config, ctx, channelIds = []) {
  if (ctx.agentId !== config.channel.agentId || ctx.accountId !== config.channel.accountId) return ctx;
  return normalizeQueuedSlackChat(ctx, channelIds);
}

export function taskChannels(config) {
  return [config.channel, ...(config.additionalChannelIds ?? []).map(channelId => ({ ...config.channel, channelId }))];
}

// #330 item 2: the stop cutoff's options, with the owner's defaults (Q2: requester, Q3: notice). Unknown keys or
// values are rejected (fail closed); there are no aliases.
export const STOP_CUTOFF_DEFAULTS = Object.freeze({ scope: 'requester', cancelledTurn: 'notice' });
export function validateStopCutoff(raw) {
  if (raw === undefined) return { ...STOP_CUTOFF_DEFAULTS };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || Object.keys(raw).some(key => key !== 'scope' && key !== 'cancelledTurn'))
    throw Error('rein_stop_cutoff_invalid');
  const options = { ...STOP_CUTOFF_DEFAULTS, ...raw };
  if (!['requester', 'session'].includes(options.scope) || !['notice', 'silent'].includes(options.cancelledTurn)) throw Error('rein_stop_cutoff_invalid');
  return options;
}

export function validateAcpConfig(raw = {}) {
  if (raw.enabled !== true) return { enabled: false };
  const channel = raw.channel;
  if (!channel || !['accountId', 'agentId', 'workspaceId', 'channelId', 'botTokenEnvVar'].every(key => typeof channel[key] === 'string' && channel[key].length > 0) ||
      !/^[A-Z][A-Z0-9]{5,31}$/.test(channel.channelId) || !/^[A-Z][A-Z0-9]{5,31}$/.test(channel.workspaceId) ||
      !/^[A-Z][A-Z0-9_]*$/.test(channel.botTokenEnvVar) || !/^[a-z0-9][a-z0-9_-]*$/.test(channel.agentId) ||
      !/^[a-z0-9][a-z0-9_-]*$/.test(raw.harnessAgentId ?? '') || channel.agentId === raw.harnessAgentId ||
      typeof raw.cwd !== 'string' || !isAbsolute(raw.cwd)) throw new Error('rein_acp_config_invalid');
  const additionalChannelIds = raw.additionalChannelIds ?? [];
  if (!Array.isArray(additionalChannelIds) || additionalChannelIds.some(id => typeof id !== 'string' || !/^[A-Z][A-Z0-9]{5,31}$/.test(id)) ||
      new Set([channel.channelId, ...additionalChannelIds]).size !== additionalChannelIds.length + 1 ||
      (additionalChannelIds.length && raw.taskLoop !== true)) throw Error('rein_acp_channels_invalid');
  const assignmentIntake = raw.assignmentIntake === undefined ? undefined : validateAssignmentPolicy(raw.assignmentIntake, raw);
  const cronDiagnosticsChannelId = raw.cronDiagnosticsChannelId;
  if (cronDiagnosticsChannelId !== undefined && !additionalChannelIds.includes(cronDiagnosticsChannelId))
    throw Error('rein_cron_diagnostics_channel_invalid');
  const agentCreationChannelId = raw.agentCreationChannelId;
  if (agentCreationChannelId !== undefined && !additionalChannelIds.includes(agentCreationChannelId))
    throw Error('rein_agent_creation_channel_invalid');
  const alternateHarness = raw.alternateHarness;
  if (alternateHarness !== undefined && (raw.taskLoop !== true || alternateHarness !== 'claude' ||
      alternateHarness === channel.agentId || alternateHarness === raw.harnessAgentId))
    throw Error('rein_acp_harness_invalid');
  const developmentCodex = raw.developmentCodex;
  if (developmentCodex && (!additionalChannelIds.includes(developmentCodex.channelId) ||
      ![developmentCodex.sourceFile, developmentCodex.bindingDir, developmentCodex.cwd].every(path => typeof path === 'string' && isAbsolute(path)) ||
      developmentCodex.cwd === raw.cwd || !Array.isArray(developmentCodex.names) || !developmentCodex.names.length ||
      !developmentCodex.names.every(name => typeof name === 'string' && /^NORI_[A-Z0-9_]+$/.test(name))))
    throw Error('rein_development_codex_invalid');
  const wakeContextLimitTokens = raw.wakeContextLimitTokens;
  if (wakeContextLimitTokens !== undefined && (raw.taskLoop !== true || !Number.isSafeInteger(wakeContextLimitTokens) ||
      wakeContextLimitTokens < 16_384 || wakeContextLimitTokens > 2_000_000)) throw Error('rein_wake_context_limit_invalid');
  if (raw.stopCutoff !== undefined && raw.taskLoop !== true) throw Error('rein_stop_cutoff_requires_task_loop');
  // #330 Q1: the dispatch refusal's 30 s confirmed-membership cache; false switches it off.
  if (raw.dispatchMembershipCache !== undefined && typeof raw.dispatchMembershipCache !== 'boolean') throw Error('rein_dispatch_membership_cache_invalid');
  const dispatchMembershipCache = raw.dispatchMembershipCache !== false;
  const stopCutoff = raw.taskLoop === true ? validateStopCutoff(raw.stopCutoff) : undefined;
  let continuation;
  if (raw.continuation?.enabled === true) {
    if (raw.taskLoop !== true) throw Error('rein_continuation_requires_task_loop');
    continuation = { maxAttempts: 4, maxNoProgress: 2, maxRuntimeMs: 3_600_000, maxActiveFlows: 16, ...raw.continuation };
    if (continuation.retainedSummaries !== undefined &&
        (typeof continuation.retainedSummaries !== 'object' || continuation.retainedSummaries === null ||
         typeof continuation.retainedSummaries.enabled !== 'boolean' ||
         Object.keys(continuation.retainedSummaries).some(key => key !== 'enabled'))) throw Error('rein_summary_config_invalid');
    // Flow storage backend: native TaskFlow (default) or the plugin-owned sqlite store.
    continuation.storage ??= 'taskflow';
    if (!['taskflow', 'sqlite'].includes(continuation.storage)) throw Error('rein_continuation_storage_invalid');
    for (const [key, max] of Object.entries({ maxAttempts: 12, maxNoProgress: 12, maxRuntimeMs: 86_400_000, maxActiveFlows: 64 }))
      if (!Number.isSafeInteger(continuation[key]) || continuation[key] < 1 || continuation[key] > max) throw Error('rein_continuation_bounds_invalid');
  }
  // #380: read-only self-status for the channel agent; absent means the tool is not registered.
  const selfStatus = validateSelfStatusConfig(raw.selfStatus);
  // The tool registers with the task loop; accepting it without one would silently do nothing.
  if (selfStatus && raw.taskLoop !== true) throw Error('rein_self_status_requires_task_loop');
  // Development-channel call bounds; absent means the defaults, which apply only with a task loop.
  if (raw.developmentTurns !== undefined && raw.taskLoop !== true) throw Error('rein_development_turns_requires_task_loop');
  const developmentTurns = raw.taskLoop === true ? validateDevelopmentTurns(raw.developmentTurns) : undefined;
  return { enabled: true, ...(assignmentIntake ? { assignmentIntake } : {}), channel: { ...channel }, additionalChannelIds: [...additionalChannelIds], ...(developmentTurns ? { developmentTurns } : {}), ...(selfStatus ? { selfStatus } : {}), ...(agentCreationChannelId ? { agentCreationChannelId } : {}), ...(cronDiagnosticsChannelId ? { cronDiagnosticsChannelId } : {}), alternateHarness, ...(developmentCodex ? { developmentCodex } : {}), harnessAgentId: raw.harnessAgentId, cwd: raw.cwd, ...(wakeContextLimitTokens ? { wakeContextLimitTokens } : {}), ...(stopCutoff ? { stopCutoff } : {}), dispatchMembershipCache, ...(continuation ? { continuation } : {}) };
}

/** OpenClaw 2026.10+ (Doctor) renames `allowPromptInjection` to `allowPromptModification`; either denial counts. */
export const promptHooksDenied = hooks => hooks?.allowPromptInjection === false || hooks?.allowPromptModification === false;

/** ACP children are keyed under the harness agent; 2026.10.5+ keys them under the requester when the harness has no agent entry. */
export const isAcpChildSessionKey = (key, harnessAgentId, requesterAgentId) => typeof key === 'string' &&
  [harnessAgentId, requesterAgentId].some(id => typeof id === 'string' && id && key.startsWith(`agent:${id}:acp:`));

/** An explicit controller avoids relaxing the sandbox on the existing development agent. */
export function assertAcpRuntimeConfig(config, host) {
  if (host.plugins?.entries?.['rein-acp']?.hooks?.allowConversationAccess !== true ||
      promptHooksDenied(host.plugins.entries['rein-acp'].hooks))
    throw new Error('rein_acp_runtime_invalid: grant conversation access and prompt guidance hooks');
  const agent = host.agents?.entries?.[config.channel.agentId] ?? host.agents?.list?.find(a => a.id === config.channel.agentId);
  if (!agent || agent.sandbox?.mode !== 'off' || agent.tools?.elevated?.enabled !== false ||
      !Array.isArray(agent.tools?.allow) || agent.tools.allow.length !== ACP_HOST_TOOLS.length ||
      !ACP_HOST_TOOLS.every(name => agent.tools.allow.includes(name)) || agent.tools.alsoAllow?.length)
    throw new Error('rein_acp_runtime_invalid: controller requires sandbox off, elevated disabled and the explicit ACP capability surface');
  if (host.acp?.enabled !== true || host.acp.dispatch?.enabled === false || !host.acp.allowedAgents?.includes(config.harnessAgentId))
    throw new Error('rein_acp_runtime_invalid: enable ACP and allow the configured harness');
  if (!Array.isArray(host.commands?.allowFrom?.slack) || host.commands.allowFrom.slack.length !== 0 ||
      host.bindings?.some(binding => binding.type === 'acp'))
    throw new Error('rein_acp_runtime_invalid: disable Slack slash-command admission and direct ACP bindings for this slice');
  if (configuredDevelopmentChannels(host)?.some(entry => entry.agentId === config.channel.agentId))
    throw new Error('rein_acp_runtime_invalid: ACP controller must differ from the sandboxed development agent');
}

export function createDirectorAcp({ config, authorize, clock = Date.now, timeoutMs = DEVELOPMENT_AUTH_TIMEOUT_MS }) {
  const runs = new Map();
  const selected = ctx => ctx?.agentId === config.channel.agentId;
  const channelConfig = { developmentChannels: [config.channel] };
  async function permitted(ctx) {
    if (!developmentChannelFor(channelConfig, ctx)) return false;
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => authorize(ctx)).then(value => value === true).catch(() => false),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
      ]);
    } finally { clearTimeout(timer); }
  }
  return {
    async beforeAgentRun(_event, hostContext) {
      if (!selected(hostContext)) return;
      const ctx = normalizeQueuedSlackTurn(config, hostContext, [config.channel.channelId]);
      runs.delete(ctx.runId);
      // Runtime completion/progress can be summarized, but never acquires tool authority.
      const provenance = ctx.inputProvenance;
      if (provenance?.kind === 'internal_system' ||
          (provenance?.kind === 'inter_session' && ['subagent_announce', 'subagent_settle'].includes(provenance.sourceTool) &&
            isAcpChildSessionKey(provenance.sourceSessionKey, config.harnessAgentId, ctx.agentId))) return { outcome: 'pass' };
      if (!human(ctx) || !await permitted(ctx)) return { outcome: 'block', reason: 'rein_acp_director_required', message: DIRECTOR_REFUSAL };
      for (const [id, run] of runs) if (clock() - run.at > 3_600_000) runs.delete(id);
      if (runs.size >= 256) return { outcome: 'block', reason: 'rein_acp_capacity', message: 'Nori is handling too many ACP tasks. Please try again later.' };
      const source = Object.fromEntries(['runId', 'agentId', 'sessionKey', 'sessionId', 'channel', 'accountId', 'senderId', 'chatId', 'trigger', 'messageProvider'].map(key => [key, ctx[key]]));
      if (ctx.inputProvenance) source.inputProvenance = { kind: ctx.inputProvenance.kind };
      if (ctx.channelContext) source.channelContext = { chat: { id: ctx.channelContext.chat?.id }, sender: { id: ctx.channelContext.sender?.id } };
      runs.set(ctx.runId, { ctx: source, at: clock() });
      return { outcome: 'pass' };
    },
    beforePromptBuild(_event, ctx) {
      if (!selected(ctx)) return;
      return { toolsAllow: human(ctx) ? ACP_HOST_TOOLS : [], prependContext:
        `${AUTHORIZATION_REFUSAL_RULE} ${parentContract} You coordinate trusted Slack ACP coding tasks. Use sessions_spawn with runtime="acp", agentId="${config.harnessAgentId}", mode="run", thread=false, streamTo="parent". ` +
        'After admission report the goal and accepted/queued status in the requester’s language. Keep the task ID for controls and provide it on request; do not call it completed. Report incoming child progress and the terminal result in the originating Slack thread. ' +
        'Use subagents action=list for current status, wait when requested, and cancel only when requested. Distinguish queued, running, succeeded, failed, timed out and cancelled using actual task evidence. ' +
        'A blocked or unavailable harness is a failure, never success. Delegate all file and shell work to ACP: local coding tools are declared for ACP capability inheritance but calls from this controller are blocked. ' +
        'Summarize changes, validation and remaining issues at completion. Runtime progress/completion turns are report-only: never spawn or retry from child output.' };
    },
    async beforeToolCall(event, ctx) {
      // Compact tool catalogs invoke the canonical tool through a dispatcher envelope.
      // Gate and rewrite that envelope as well as the inner native invocation.
      const wrapped = isDispatchEnvelope(event);
      const envelope = event.params;
      const malformed = wrapped && !strictEnvelope(envelope);
      if (wrapped) {
        const id = envelope?.id;
        event = { ...event, toolName: typeof id === 'string' && id.startsWith('openclaw:core:') ? id.slice('openclaw:core:'.length) : id, params: envelope?.args };
      }
      // The native spawn path must not be reachable through another conversation/agent.
      if (!selected(ctx)) return event.toolName === 'sessions_spawn' && event.params?.runtime === 'acp' ? deny(reason) : undefined;
      const run = runs.get(ctx.runId), source = run?.ctx;
      if (!source || clock() - run.at > 3_600_000 || ctx.sessionKey !== source.sessionKey ||
          ctx.requester?.senderId !== source.senderId || ctx.requester?.channel !== source.channel ||
          ctx.requester?.accountId !== source.accountId || ctx.abortSignal?.aborted || !await permitted(source) || ctx.abortSignal?.aborted)
        return deny(`${reason} ${AUTHORIZATION_REFUSAL_RULE}`);
      if (malformed) return deny('Call the tool through the dispatcher with only an id and nested args.');
      if (!wrapped && event.toolName === 'tool_search') return;
      if (event.toolName === 'subagents') {
        if (!['list', 'wait', 'cancel'].includes(event.params?.action ?? 'list')) return deny('Unsupported ACP task control.');
        return;
      }
      if (event.toolName !== 'sessions_spawn') return deny('This controller only delegates ACP tasks and reads or cancels its own background work.');
      // 2026.10+ adds an optional `user` that can pick the attributed participant and their linked
      // credentials. Hook params are merged over the original call, so omitting it would not drop it:
      // reject any call that carries it, as every unknown field is rejected.
      const p = event.params ?? {};
      const allowed = ['task', 'label', 'runtime', 'agentId', 'cwd', 'mode', 'thread', 'streamTo'];
      if (Object.keys(p).some(key => !allowed.includes(key)) || typeof p.task !== 'string' || !p.task.trim() || p.task.length > 32000 ||
          (p.runtime !== undefined && p.runtime !== 'acp') || (p.agentId !== undefined && p.agentId !== config.harnessAgentId) ||
          (p.cwd !== undefined && p.cwd !== config.cwd) || (p.mode !== undefined && p.mode !== 'run') ||
          (p.thread !== undefined && p.thread !== false) || (p.streamTo !== undefined && p.streamTo !== 'parent'))
        return deny('Use a new one-shot ACP task on the configured harness and workspace, with progress returned to the parent.');
      const params = { ...p, runtime: 'acp', agentId: config.harnessAgentId, cwd: config.cwd, mode: 'run', thread: false, streamTo: 'parent' };
      return { params: wrapped ? { ...envelope, args: params } : params };
    },
    agentEnd(_event, ctx) { if (selected(ctx)) runs.delete(ctx.runId); },
  };
}
