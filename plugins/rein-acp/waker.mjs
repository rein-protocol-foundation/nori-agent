// Wakes an owner session so its next model turn reconciles continuation state.
// The host path is chosen by feature detection on every call, never by version:
// - OpenClaw 2026.9.5: enqueueSystemEvent + requestHeartbeat (source background-task).
// - Later OpenClaw (requestHeartbeat removed upstream): enqueueSessionEvent, which
//   admits the follow-up through the session's normal queue.

// Provenance sources of an internal_system turn that a native wake starts: the 2026.9.5
// heartbeat (background-task), and a plugin enqueueSessionEvent on later OpenClaw (plugin).
export const NATIVE_WAKE_SOURCES = new Set(['background-task', 'plugin']);
export const isNativeWake = provenance => provenance?.kind === 'internal_system' && NATIVE_WAKE_SOURCES.has(provenance.sourceTool);

const settleQuietly = (value, onError) => {
  if (value && typeof value.then === 'function') value.then(undefined, onError);
};

export function createWaker(system, { logger } = {}) {
  return {
    /** Which host path the next wake() would use. */
    mode: () => typeof system?.requestHeartbeat === 'function' ? 'heartbeat'
      : typeof system?.enqueueSessionEvent === 'function' ? 'session_event' : 'none',
    wake({ agentId, sessionKey, contextKey, deliveryContext, message }) {
      if (typeof system?.requestHeartbeat !== 'function' && typeof system?.enqueueSessionEvent === 'function') {
        // A synchronous refusal throws to the caller, as the heartbeat path does. Admission and
        // the woken turn's outcome resolve later; a refusal or failure there is logged once.
        const receipt = system.enqueueSessionEvent(message, { agentId, sessionKey, contextKey, deliveryContext });
        let reported = false;
        const failed = reason => {
          if (reported) return;
          reported = true;
          logger?.warn?.(`Continuation wake ${contextKey} for ${sessionKey} did not complete: ${reason?.message ?? reason}`);
        };
        settleQuietly(receipt?.accepted?.then?.(result => { if (result?.ok === false) failed(result.error ?? 'not admitted'); }), failed);
        settleQuietly(receipt?.settled?.then?.(outcome => {
          if (outcome?.status && outcome.status !== 'completed') failed(outcome.error ?? outcome.status);
        }), failed);
        return receipt;
      }
      system.enqueueSystemEvent(message, { sessionKey, agentId, contextKey, deliveryContext });
      system.requestHeartbeat({ source: 'background-task', intent: 'immediate', reason: contextKey, agentId, sessionKey });
    },
  };
}
