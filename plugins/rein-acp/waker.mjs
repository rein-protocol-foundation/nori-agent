// Wakes an owner session so its next model turn reconciles continuation state.
// The host path is chosen by feature detection on every call, never by version:
// - OpenClaw 2026.9.5: enqueueSystemEvent + requestHeartbeat (source background-task).
// - Later OpenClaw (requestHeartbeat removed upstream): enqueueSessionEvent, which
//   admits the follow-up through the session's normal queue.

const settleQuietly = (value, onError) => {
  if (value && typeof value.then === 'function') value.then(undefined, onError);
};

export function createWaker(system, { logger } = {}) {
  return {
    /** Which host path the next wake() would use. */
    mode: () => typeof system?.requestHeartbeat === 'function' ? 'heartbeat'
      : typeof system?.enqueueSessionEvent === 'function' ? 'session_event' : 'heartbeat',
    wake({ agentId, sessionKey, contextKey, deliveryContext, message }) {
      if (typeof system?.requestHeartbeat !== 'function' && typeof system?.enqueueSessionEvent === 'function') {
        const receipt = system.enqueueSessionEvent(message, { agentId, sessionKey, contextKey, deliveryContext });
        // The receipt resolves later; a refused or failed follow-up is logged, not thrown.
        const failed = error => logger?.warn?.(`Continuation wake ${contextKey} for ${sessionKey} not admitted: ${error?.message ?? error}`);
        settleQuietly(receipt?.accepted?.then?.(result => { if (result && result.ok === false) failed(result.error); }), failed);
        settleQuietly(receipt?.settled, failed);
        return receipt;
      }
      system.enqueueSystemEvent(message, { sessionKey, agentId, contextKey, deliveryContext });
      system.requestHeartbeat({ source: 'background-task', intent: 'immediate', reason: contextKey, agentId, sessionKey });
    },
  };
}
