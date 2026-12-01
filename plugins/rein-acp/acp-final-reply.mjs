// Stopgap for the 2026.9.5 pin (#285, revert with #289 after #296): ACP runs launch without a
// registry completion message, so the parent needs the child's final reply another way. The
// native lifecycle end event carries the run's full visible output (terminalReply.text); the
// answer is at its end, so a bounded tail is kept per run, in memory, for rein_task status.
export const ACP_FINAL_REPLY_TAIL_CHARS = 6000;
const LIMIT = 128;

export function createAcpFinalReplies({ events, harnesses, maxChars = ACP_FINAL_REPLY_TAIL_CHARS, limit = LIMIT, clock = Date.now }) {
  const replies = new Map();
  let unsubscribe;
  const acpSession = key => typeof key === 'string' && harnesses.some(id => key.startsWith(`agent:${id}:acp:`));
  const accept = event => {
    const data = event?.data, reply = data?.terminalReply;
    if (event?.stream !== 'lifecycle' || data?.phase !== 'end' || typeof event.runId !== 'string' || !event.runId ||
        !acpSession(event.sessionKey) || reply?.disposition !== 'visible' || typeof reply.text !== 'string') return;
    const text = reply.text.trim();
    if (!text) return;
    if (!replies.has(event.runId) && replies.size >= limit) replies.delete(replies.keys().next().value);
    replies.set(event.runId, { childSessionKey: event.sessionKey, length: text.length, truncated: text.length > maxChars,
      text: text.length > maxChars ? text.slice(-maxChars) : text, at: clock() });
  };
  return {
    start() { if (!unsubscribe && events?.onAgentEvent) unsubscribe = events.onAgentEvent(accept); },
    stop() { unsubscribe?.(); unsubscribe = undefined; },
    /** Only for the exact run and child session the caller already resolved as its own task. */
    get(runId, childSessionKey) {
      const entry = replies.get(runId);
      return entry && entry.childSessionKey === childSessionKey ? { ...entry } : undefined;
    },
    accept,
  };
}
