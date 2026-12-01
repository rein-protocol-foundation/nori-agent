// A status-only background wake must not run a full model turn over a very large session
// context (#282). Plugin hooks cannot trim history, so an oversized wake is blocked before
// the model call. Durable state (Flows, task records, run results) is untouched; the next
// human turn sees it via status. Opt-in: active only when wakeContextLimitTokens is set.

// Only status/notification wakes, plus the 2026.11.13 restart resume (below). ACP progress relays,
// cron, 2026.9.5 main-session restart recovery, goal resumes and exec completions are never blocked.
// A plugin session-event wake (later OpenClaw) counts only when admitsWake confirms it is ours.
const BACKGROUND_SYSTEM_SOURCES = new Set(['background-task']);
const BACKGROUND_SESSION_SOURCES = new Set(['subagent_announce', 'subagent_settle']);

export function isBackgroundWake(ctx, admitsWake) {
  const provenance = ctx?.inputProvenance;
  if (!provenance) return false;
  return (provenance.kind === 'internal_system' && BACKGROUND_SYSTEM_SOURCES.has(provenance.sourceTool)) ||
    (provenance.kind === 'internal_system' && provenance.sourceTool === 'plugin' && admitsWake?.(ctx) === true) ||
    (provenance.kind === 'inter_session' && BACKGROUND_SESSION_SOURCES.has(provenance.sourceTool));
}

// OpenClaw 2026.11.13 resumes a run interrupted by a gateway restart once, as a session event from the
// host's "restart" source (src/gateway/session-restart-resume.ts). A runaway turn resumed after a restart
// must still hit the context cap. This only adds the block: such a turn is not a background wake, gets no
// admission or continuation authority, and passes untouched when its context is within the limit.
// (2026.9.5's main-session-restart recovery of interrupted human turns keeps passing.)
export const isRestartResume = ctx => ctx?.inputProvenance?.kind === 'internal_system' && ctx.inputProvenance.sourceTool === 'restart';

/** Prompt size of the latest assistant call in the loaded history, from its recorded usage. */
export function lastPromptTokens(messages) {
  if (!Array.isArray(messages)) return 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]?.message ?? messages[index];
    const usage = message?.role === 'assistant' ? message.usage : undefined;
    // The latest recorded call decides, even when it errored with zero usage.
    if (usage && typeof usage === 'object')
      return ['input', 'cacheRead', 'cacheWrite'].reduce((sum, key) => sum + (Number.isFinite(usage[key]) ? usage[key] : 0), 0);
  }
  return 0;
}

/** Returns a before_agent_run gate, or undefined when no limit is configured. */
export function createWakeGuard({ limit, applies, logger, admitsWake } = {}) {
  if (!limit) return undefined;
  return (event, ctx) => {
    if (!applies(ctx)) return undefined;
    const restart = isRestartResume(ctx);
    if (!restart && !isBackgroundWake(ctx, admitsWake)) return undefined;
    const tokens = lastPromptTokens(event?.messages);
    if (tokens <= limit) return undefined;
    logger?.warn?.(`${restart ? 'Restart resume' : 'Background wake'} skipped: session context ${tokens} tokens exceeds ${limit}.`);
    return { outcome: 'block', reason: 'rein_wake_context_limit', message: restart
      ? 'An interrupted run was not resumed automatically after a restart because this conversation is very long. Ask me here to continue and I will check where it stopped.'
      : 'A background update was not processed automatically because this conversation is very long. Ask me for the status here and I will check it.' };
  };
}
