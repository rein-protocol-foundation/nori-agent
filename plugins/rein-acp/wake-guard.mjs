// A background wake (system event, task notification, subagent announce/settle) must not
// run a full model turn over a very large session context (#282). Plugin hooks cannot trim
// history, so an oversized background wake is blocked before the model call. Durable state
// (Flows, task records, run results) is untouched; the next human turn sees it via status.
export const DEFAULT_WAKE_CONTEXT_LIMIT_TOKENS = 150_000;

const human = ctx => ctx.trigger === 'user' && (!ctx.inputProvenance || ctx.inputProvenance.kind === 'external_user');

export function isBackgroundWake(ctx) {
  const provenance = ctx?.inputProvenance;
  if (!provenance || human(ctx)) return false;
  return provenance.kind === 'internal_system' ||
    (provenance.kind === 'inter_session' && ['subagent_announce', 'subagent_settle'].includes(provenance.sourceTool));
}

/** Prompt size of the latest assistant call in the loaded history, from its recorded usage. */
export function lastPromptTokens(messages) {
  if (!Array.isArray(messages)) return 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]?.message ?? messages[index];
    const usage = message?.role === 'assistant' ? message.usage : undefined;
    if (usage && typeof usage === 'object') {
      const total = ['input', 'cacheRead', 'cacheWrite'].reduce((sum, key) => sum + (Number.isFinite(usage[key]) ? usage[key] : 0), 0);
      if (total > 0) return total;
    }
  }
  return 0;
}

export function createWakeGuard({ limit = DEFAULT_WAKE_CONTEXT_LIMIT_TOKENS, logger } = {}) {
  return (event, ctx) => {
    if (!isBackgroundWake(ctx)) return undefined;
    const tokens = lastPromptTokens(event?.messages);
    if (tokens <= limit) return undefined;
    logger?.warn?.(`Background wake skipped: session context ${tokens} tokens exceeds ${limit}.`);
    return { outcome: 'block', reason: 'rein_wake_context_limit',
      message: 'A background update was not processed automatically because this conversation is very long. Ask me for the status here and I will check it.' };
  };
}
