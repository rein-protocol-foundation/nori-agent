import { isDispatchEnvelope } from './tool-search-dispatch.mjs';

// Per-run spend brake for Magpie routes. OpenClaw's native tools.loopDetection
// only catches repeated identical or no-progress calls; a model that "debugs" a
// tool failure with dozens of distinct exec calls passes it while the prompt
// grows each step. On 2026-11-30 one Slack turn made 67 calls and used 7.95M
// tokens that way. These limits are per run (one inbound message / task turn),
// never per session, and every limit can be set per agent or per session-key prefix.
//
// The three count limits (maxToolCalls, toolCallsAfterToolFrameworkError, maxConsecutiveExecRead)
// take 0 as their one "off" value, at every layer (defaults, agents, sessions); null is invalid.
// maxPromptTokens cannot be turned off short of `enabled: false`.
export const RUN_BUDGET_OFF = 0;
export const RUN_BUDGET_DEFAULTS = Object.freeze({
  enabled: true,
  // A tool call is admitted only while the run has made fewer than this many; 0 disables.
  maxToolCalls: 80,
  // Prompt tokens (input + cache read + cache write) summed over the run's model calls.
  maxPromptTokens: 4_000_000,
  // After a compact-catalog or tool-schema failure, this many more tool calls are
  // allowed (enough to retry or pick another tool), then the run must answer; 0 disables.
  toolCallsAfterToolFrameworkError: 6,
  // Model calls still allowed after a limit trips, so the model can tell the user.
  finalModelCalls: 1,
  // Consecutive exec/read/process calls (host self-inspection) one run may make before it
  // must answer; 0 disables. 20 sits just above the 7-day p99 (19) of normal Slack turns.
  maxConsecutiveExecRead: 20,
});
// Host inspection tools. `ls` is OpenClaw's directory listing; without it a model could reset the
// streak by interleaving listings. `process` poll/log only waits on or reads a command `exec`
// already started (a long build, a test run), so it neither counts nor resets the streak; the
// `exec` that started it counted, and maxToolCalls still caps a long poll loop.
const EXEC_READ_TOOLS = new Set(['exec', 'read', 'ls', 'process']);
const isProcessWait = event => event?.toolName === 'process' && ['poll', 'log'].includes(event?.params?.action);

export const LIMIT_FIELDS = ['maxToolCalls', 'maxPromptTokens', 'toolCallsAfterToolFrameworkError', 'finalModelCalls', 'maxConsecutiveExecRead'];
export const LIMIT_RANGES = { maxToolCalls: [0, 10_000], maxPromptTokens: [10_000, 1_000_000_000],
  toolCallsAfterToolFrameworkError: [0, 10_000], finalModelCalls: [0, 3], maxConsecutiveExecRead: [0, 10_000] };
const AGENT_ID = /^[a-z][a-z0-9_-]*$/;
// A session-key prefix: `agent:<agentId>:` followed by segments, no whitespace or trailing `:`.
// It matches the exact key or any key that continues with `:` (threads, sub-scopes), case-insensitively,
// like rein-host-guard's `exemptSessionKeys`.
const SESSION_PREFIX = /^agent:[a-z][a-z0-9_-]*(?::[^\s:]+)+$/;
const MAX_SESSION_OVERRIDES = 64;

// Argument/result schema rejections from OpenClaw's tool framework (zod or TypeBox).
const SCHEMA_ERROR = /"code"\s*:\s*"(?:too_big|too_small|invalid_type|invalid_union|unrecognized_keys|invalid_format)"|\bToo (?:big|small): expected\b|\bValidation failed for tool\b|\bInvalid tool (?:arguments|parameters)\b/;

function invalid(field) {
  const error = new Error(`router_config_invalid: ${field}`);
  error.code = 'router_config_invalid';
  error.field = field;
  throw error;
}

function plainObject(value, field, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid(field);
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid(field);
  return value;
}

function limits(raw, field, base) {
  const result = { ...base };
  for (const key of LIMIT_FIELDS) {
    if (raw[key] === undefined) continue;
    const [minimum, maximum] = LIMIT_RANGES[key];
    if (!Number.isSafeInteger(raw[key]) || raw[key] < minimum || raw[key] > maximum) invalid(`${field}.${key}`);
    result[key] = raw[key];
  }
  return result;
}

/** Normalize `runBudget`; absent means enabled with the defaults above. */
export function validateRunBudget(raw) {
  if (raw === undefined) return { ...RUN_BUDGET_DEFAULTS, agents: {} };
  plainObject(raw, 'runBudget', ['enabled', ...LIMIT_FIELDS, 'agents', 'sessions']);
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') invalid('runBudget.enabled');
  const base = limits(raw, 'runBudget', RUN_BUDGET_DEFAULTS);
  const agents = {};
  if (raw.agents !== undefined) {
    if (!raw.agents || typeof raw.agents !== 'object' || Array.isArray(raw.agents)) invalid('runBudget.agents');
    for (const [agentId, entry] of Object.entries(raw.agents)) {
      if (!AGENT_ID.test(agentId)) invalid('runBudget.agents');
      plainObject(entry, `runBudget.agents.${agentId}`, LIMIT_FIELDS);
      agents[agentId] = limits(entry, `runBudget.agents.${agentId}`, {});
    }
  }
  const sessions = {};
  if (raw.sessions !== undefined) {
    if (!raw.sessions || typeof raw.sessions !== 'object' || Array.isArray(raw.sessions) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(raw.sessions)) ||
        Object.keys(raw.sessions).length > MAX_SESSION_OVERRIDES) invalid('runBudget.sessions');
    for (const [key, entry] of Object.entries(raw.sessions)) {
      const prefix = key.trim().toLowerCase();
      if (prefix !== key.toLowerCase() || prefix.length > 512 || !SESSION_PREFIX.test(prefix) || Object.hasOwn(sessions, prefix))
        invalid('runBudget.sessions');
      plainObject(entry, 'runBudget.sessions', LIMIT_FIELDS);
      sessions[prefix] = limits(entry, 'runBudget.sessions', {});
    }
  }
  return { ...base, enabled: raw.enabled ?? true, agents, ...(raw.sessions !== undefined ? { sessions } : {}) };
}

// Scheduled runs (`agent:<agentId>:cron:<job id>[:run:<id>]`) have no reader for the final reply,
// so a stop there is logged with its job id for the independent Cron monitor, which alerts.
const CRON_SESSION = /^agent:([a-z][a-z0-9_-]*):cron:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::|$)/;
export function cronSessionOf(sessionKey) {
  const match = CRON_SESSION.exec(String(sessionKey ?? '').trim().toLowerCase());
  return match ? { agentId: match[1], jobId: match[2] } : undefined;
}

/** The longest configured session prefix that equals `sessionKey` or is followed by `:` in it. */
export function sessionOverrideFor(sessions, sessionKey) {
  const key = typeof sessionKey === 'string' ? sessionKey.trim().toLowerCase() : '';
  if (!key || !sessions) return undefined;
  let best;
  for (const prefix of Object.keys(sessions))
    if ((key === prefix || key.startsWith(prefix + ':')) && (!best || prefix.length > best.length)) best = prefix;
  return best === undefined ? undefined : sessions[best];
}

/** A thrown tool error that OpenClaw's schema validation produced, not the tool's own failure. */
export function isToolFrameworkError(event) {
  return typeof event?.error === 'string' && SCHEMA_ERROR.test(event.error.slice(0, 16_384));
}

const STOP_TEXT = {
  'tool-calls': 'it reached the per-request tool-call limit',
  'prompt-tokens': 'it reached the per-request token limit',
  'tool-framework-error': 'a tool failed inside the tool framework and further attempts were not making progress',
  'exec-read-streak': 'it ran too many consecutive host commands and file reads without another kind of step',
};

export function budgetBlockReason(reason, budget) {
  const why = STOP_TEXT[reason] ?? 'it reached a per-request safety limit';
  const guidance = reason === 'tool-framework-error' || reason === 'exec-read-streak'
    ? 'Do not investigate the host, source code or configuration with exec to debug it. '
    : '';
  return `Nori run guard: no more tool calls in this request, because ${why}` +
    ` (${budget.toolCalls} tool calls, ${budget.promptTokens} prompt tokens so far). ${guidance}` +
    'Reply to the user now: say what you completed, what is unfinished and, for a tool failure, quote its error in one line.';
}

/** Per-run counters live on the router's run record and are dropped with it. */
export function createRunBudget(config, { observe = () => {}, onExhausted = () => {} } = {}) {
  // Precedence: session override > agent override > defaults. The run record keeps the first
  // session key it sees (markRun), so a run never switches limits once its key is known.
  const limitsFor = run => ({ ...config, ...(config.agents?.[run.agentId] ?? {}),
    ...(sessionOverrideFor(config.sessions, run.sessionKey) ?? {}) });
  const createState = () => ({ toolCalls: 0, promptTokens: 0, modelCalls: 0, pendingDispatches: 0,
    frameworkErrorAt: undefined, execReadStreak: 0, exhausted: undefined, finalCallsUsed: 0, stopped: false });
  const state = run => run.budget ??= createState();
  const exhaust = (run, reason) => {
    const budget = state(run);
    if (budget.exhausted) return;
    budget.exhausted = reason;
    observe({ event: 'exhausted', reason, agentId: run.agentId, toolCalls: budget.toolCalls,
      promptTokens: budget.promptTokens, modelCalls: budget.modelCalls });
    // Session identity stays out of the log line; it only feeds the restart-resume hold (#326).
    try { onExhausted({ sessionKey: run.sessionKey, agentId: run.agentId, reason }); } catch { /* never block the run guard */ }
  };
  return {
    enabled: config.enabled,
    createState,
    /** before_tool_call: returns a block result once a limit has tripped. */
    beforeToolCall(run, event) {
      if (!config.enabled || !run) return undefined;
      const budget = state(run), limit = limitsFor(run);
      if (!budget.exhausted) {
        if (limit.maxToolCalls !== RUN_BUDGET_OFF && budget.toolCalls >= limit.maxToolCalls) exhaust(run, 'tool-calls');
        else if (limit.toolCallsAfterToolFrameworkError !== RUN_BUDGET_OFF && budget.frameworkErrorAt !== undefined &&
          budget.toolCalls - budget.frameworkErrorAt >= limit.toolCallsAfterToolFrameworkError) exhaust(run, 'tool-framework-error');
        // The dispatch envelope and process waits are neutral; a dispatch's catalog target passes this hook by name.
        else if (!isDispatchEnvelope(event) && !isProcessWait(event)) {
          if (EXEC_READ_TOOLS.has(event?.toolName)) {
            if (limit.maxConsecutiveExecRead !== RUN_BUDGET_OFF && budget.execReadStreak >= limit.maxConsecutiveExecRead) exhaust(run, 'exec-read-streak');
            else budget.execReadStreak++;
          } else budget.execReadStreak = 0;
        }
      }
      if (budget.exhausted) return { block: true, blockReason: budgetBlockReason(budget.exhausted, budget) };
      // A compact dispatch (`tool_call`, or `dispatch_action` from OpenClaw 2026.11) counts once. Its
      // catalog target passes this hook again with an OpenClaw nested id (`tool_search_code:<parent>:…`
      // through 2026.9, `tool_call:<parent>:…` from 2026.11); that call uses the dispatch's credit.
      // Code-mode nested calls have no credit and count individually.
      const nestedId = /^(tool_search_code|tool_call):/.test(String(event?.toolCallId ?? ''));
      if (nestedId && budget.pendingDispatches > 0) budget.pendingDispatches--;
      else {
        budget.toolCalls++;
        if (isDispatchEnvelope(event)) budget.pendingDispatches++;
      }
      return undefined;
    },
    /** after_tool_call: remember the first tool-framework failure of the run. */
    afterToolCall(run, event) {
      if (!config.enabled || !run) return;
      const budget = state(run);
      // A dispatch that failed before reaching its target leaves no credit behind.
      if (isDispatchEnvelope(event) && event.error !== undefined && budget.pendingDispatches > 0) budget.pendingDispatches--;
      if (budget.frameworkErrorAt === undefined && isToolFrameworkError(event)) {
        budget.frameworkErrorAt = budget.toolCalls;
        observe({ event: 'tool-framework-error', agentId: run.agentId, toolName: event.toolName, toolCalls: budget.toolCalls });
      }
    },
    /** Final message of each model call. */
    recordModelResult(run, message) {
      if (!config.enabled || !run) return;
      const budget = state(run), usage = message?.usage;
      const tokens = ['input', 'cacheRead', 'cacheWrite'].reduce((sum, key) =>
        sum + (Number.isSafeInteger(usage?.[key]) && usage[key] > 0 ? usage[key] : 0), 0);
      budget.promptTokens += tokens;
      if (budget.promptTokens >= limitsFor(run).maxPromptTokens) exhaust(run, 'prompt-tokens');
    },
    /** Before each model call: `undefined` admits it, a string is the reason to stop instead. */
    admitModelCall(run, reserveRequest) {
      const budget = config.enabled && run ? state(run) : undefined;
      if (budget?.exhausted && (budget.stopped || budget.finalCallsUsed >= limitsFor(run).finalModelCalls)) {
        if (!budget.stopped) observe({ event: 'stopped', reason: budget.exhausted, agentId: run.agentId,
          toolCalls: budget.toolCalls, promptTokens: budget.promptTokens, modelCalls: budget.modelCalls });
        budget.stopped = true;
        return budget.exhausted;
      }
      // Only real attempts spend a daily request, even with the run guard disabled.
      // A rejected reservation must leave the last permitted call available.
      reserveRequest?.();
      if (!budget) return undefined;
      if (budget.exhausted) budget.finalCallsUsed++;
      budget.modelCalls++;
      return undefined;
    },
  };
}

/** User-facing text for a run the guard stopped. */
export function stoppedRunText(reason) {
  const why = STOP_TEXT[reason] ?? 'it reached a per-request safety limit';
  return `I stopped working on this request because ${why}. ` +
    'Nothing more will run for this message. Ask me to continue if you still need it; ' +
    'if a tool keeps failing, please tell an operator.';
}
