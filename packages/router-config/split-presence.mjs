// Runtime proof that a gate split out of rein-router (#264) actually ran for one hook dispatch.
//
// rein-router keeps a fail-closed fallback for each gate that moved to another plugin, one step below
// the gate's priority in the same hook (110 -> 109, 200 -> 199). OpenClaw runs a dispatch's handlers in
// priority order and passes every handler the same `ctx` object (src/plugins/hooks.ts, runModifyingHook
// and runClaimingHooksList). When the owning plugin's gate finishes for a dispatch it records a pass on
// that `ctx`; the router's fallback consumes the pass and stands down. A gate that is not in the active
// registry (failed import or registration, blocked hooks, an older generation that was never disposed)
// leaves no pass in this dispatch, so the fallback refuses. If the owning gate refused, the host stops
// the dispatch before the fallback runs, so nothing is refused twice. Configuration and process-wide
// announcements are never trusted for this.
//
// The pass never lives on `ctx` or the event: it is an entry in a WeakMap keyed by the host's `ctx`
// object, held under a registered symbol on globalThis. No model output, tool argument, message text or
// event field can set or forge it. Other in-process plugin code could, as it could any host state; the
// gateway trusts the plugins it loads. An
// owner records it only after its decision returned; an owner that throws or times out records nothing.
//
// Plugins run in one JavaScript realm in the gateway process (OpenClaw loads them in-process with jiti,
// src/plugins/plugin-instance-module-loader.ts), so a registry keyed by a registered symbol is shared.

import { PARTICIPATION_REVIEW_AGENT } from './host-config.mjs';

const KEY = Symbol.for('rein-protocol.router-split.gate-pass');
const passes = () => (globalThis[KEY] ??= new WeakMap());
const valid = ctx => ctx !== null && typeof ctx === 'object';

/** Record that `gate` finished for this dispatch (`ctx`), for the decision identified by `key`. */
export function recordGatePass(gate, ctx, key = '') {
  if (!valid(ctx)) return;
  const map = passes();
  if (!map.has(ctx)) map.set(ctx, new Set());
  map.get(ctx).add(`${gate}\u0000${key}`);
}

/** Consume a recorded pass. True only when `gate` finished for this same dispatch and decision. */
export function takeGatePass(gate, ctx, key = '') {
  if (!valid(ctx)) return false;
  return passes().get(ctx)?.delete(`${gate}\u0000${key}`) === true;
}

/** Decision keys shared by the gate owners and rein-router. */
export const gateKeys = {
  cron: event => `${event?.toolCallId ?? ''}\u0000${event?.toolName ?? ''}`,
  wildcard: ctx => `${ctx?.runId ?? ''}\u0000${ctx?.accountId ?? ''}`,
  participation: event => `${event?.ctx?.MessageSidFull ?? event?.ctx?.MessageSid ?? ''}\u0000${event?.ctx?.NativeChannelId ?? ''}`,
};

// A charge is reserved synchronously by the router only at the real classifier
// boundary. An exception, expired window or second consume cannot grant a call.
const RESERVATIONS = Symbol.for('rein-protocol.router-split.slack-reservation');
function reservationKey(event) {
  const c = event?.ctx;
  return JSON.stringify([gateKeys.participation(event), c?.AccountId, c?.AgentId, c?.GroupSpace, c?.SenderId, c?.SessionKey]);
}
export function offerSlackReservation(context, event, reserve) {
  (globalThis[RESERVATIONS] ??= new WeakMap()).set(context, { key: reservationKey(event), reserve });
}
export function isParticipationGrant(grant) {
  return valid(grant) && Object.isFrozen(grant) && grant.agentId === PARTICIPATION_REVIEW_AGENT &&
    ['check', 'assertCurrent', 'finish', 'retire'].every(k => typeof grant[k] === 'function');
}
export function reserveSlackClassification(context, event) {
  const reservation = globalThis[RESERVATIONS]?.get(context);
  if (!reservation) return false;
  globalThis[RESERVATIONS].delete(context);
  if (reservation.key !== reservationKey(event)) return false;
  try {
    const grant = reservation.reserve();
    return typeof grant === 'function' || isParticipationGrant(grant) ? grant : false;
  } catch { return false; }
}
