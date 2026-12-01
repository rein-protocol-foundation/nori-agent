// Stopgap for the 2026.9.5 pin (#285, revert with #289 after #296): ACP runs launch without a
// registry completion message, so the parent needs the child's final reply another way. The
// answer is at the END of the run's visible output, but the lifecycle snapshot
// (terminalReply.text) keeps only its first 4,096 characters. So a rolling tail is built from the
// native assistant stream (`data.text` is the full accumulated output) and committed when the
// run's lifecycle end event names a configured ACP harness session.
export const ACP_FINAL_REPLY_TAIL_CHARS = 6000;
const LIMIT = 128;
const PENDING_LIMIT = 64;
const SNAPSHOT_CUT = '…';
// One live subscription per process: a plugin reload without gateway_stop retires the old one.
const SLOT = Symbol.for('rein-acp.acp-final-replies');

export function createAcpFinalReplies({ events, harnesses, maxChars = ACP_FINAL_REPLY_TAIL_CHARS, limit = LIMIT,
  pendingLimit = PENDING_LIMIT, clock = Date.now }) {
  const replies = new Map(), pending = new Map();
  let unsubscribe;
  const acpSession = key => typeof key === 'string' && harnesses.some(id => key.startsWith(`agent:${id}:acp:`));
  // Recency order: an update moves the run to the end, so long active runs are evicted last.
  const bounded = (map, key, value, max) => {
    map.delete(key);
    if (map.size >= max) map.delete(map.keys().next().value);
    map.set(key, value);
  };
  const stream = (runId, data) => {
    // Assistant events may lack sessionKey on hidden runs; buffer by runId, commit only on an ACP end.
    const previous = pending.get(runId) ?? { tail: '', length: 0 };
    if (typeof data?.text === 'string') {
      bounded(pending, runId, { tail: data.text.slice(-maxChars), length: data.text.length }, pendingLimit);
    } else if (typeof data?.delta === 'string' && data.delta) {
      bounded(pending, runId, { tail: (previous.tail + data.delta).slice(-maxChars), length: previous.length + data.delta.length }, pendingLimit);
    }
  };
  const finish = (event, data) => {
    const streamed = pending.get(event.runId);
    pending.delete(event.runId);
    if (!acpSession(event.sessionKey)) return;
    let text, length;
    if (streamed && streamed.tail.trim()) ({ tail: text, length } = streamed);
    else {
      const reply = data.terminalReply;
      if (reply?.disposition !== 'visible' || typeof reply.text !== 'string' || reply.text.endsWith(SNAPSHOT_CUT)) return;
      text = reply.text.slice(-maxChars); length = reply.text.length;
    }
    text = text.trim();
    if (!text) return;
    // A cancelled or timed-out run ends with partial output; mark it so it is never reported as the answer.
    const incomplete = data.aborted === true || data.stopReason === 'timeout';
    bounded(replies, event.runId, { childSessionKey: event.sessionKey, length, truncated: length > maxChars, text,
      ...(incomplete ? { incomplete: true, stopReason: data.stopReason ?? 'aborted' } : {}), at: clock() }, limit);
  };
  const accept = event => {
    if (typeof event?.runId !== 'string' || !event.runId) return;
    if (event.stream === 'assistant') return stream(event.runId, event.data);
    if (event.stream !== 'lifecycle') return;
    if (event.data?.phase === 'end') return finish(event, event.data);
    if (event.data?.phase === 'error') pending.delete(event.runId);
  };
  const api = {
    start() {
      if (unsubscribe || !events?.onAgentEvent) return;
      const previous = globalThis[SLOT];
      if (previous && previous !== api) previous.stop();
      globalThis[SLOT] = api;
      unsubscribe = events.onAgentEvent(accept);
    },
    stop() {
      unsubscribe?.(); unsubscribe = undefined;
      if (globalThis[SLOT] === api) delete globalThis[SLOT];
    },
    /** Only for the exact run and child session the caller already resolved as its own task. */
    get(runId, childSessionKey) {
      const entry = replies.get(runId);
      return entry && entry.childSessionKey === childSessionKey ? { ...entry } : undefined;
    },
    accept,
  };
  return api;
}
