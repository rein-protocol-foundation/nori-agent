// Reservations, including one lost between commit and enqueue, spend the same
// finite budget. Only the Flow CAS committing attempt.review consumes the work.
import { createHash } from 'node:crypto';
import { WAKE_TTL_MS } from './waker.mjs';

const limit = 3;
const identity = ({ ownerKey, flowId, stateJson: state, requesterOrigin: origin }) => {
  const attempt = state.attempts.at(-1);
  return createHash('sha256').update(JSON.stringify([ownerKey, flowId, state.scopeRevision,
    state.source.sessionId, state.source.senderId, origin.channel, origin.accountId, origin.to, origin.threadId,
    attempt.runId, attempt.settlement.key, attempt.settlement.outcome])).digest('hex');
};

export function matchesReview(flow) {
  const wake = flow.stateJson.attempts.at(-1)?.settlement?.reviewWake;
  return !!wake && wake.eventId === identity(flow);
}

export function reviewDue(flow, now) {
  const state = flow.stateJson, attempt = state.attempts.at(-1);
  return flow.status === 'waiting' && flow.endedAt == null && state.runtime === 'acp' &&
    state.deadlineAt > now && !state.stopRequested && !state.pendingChange && !state.slackReport &&
    !attempt?.review && !attempt?.reviewed && attempt?.scopeRevision === state.scopeRevision &&
    attempt?.settlement?.source === 'native_acp_lifecycle' && attempt.settlement.runId === attempt.runId &&
    attempt.settlement.childSessionKey === attempt.childSessionKey;
}

export function reserveReview(flow, cause, at) {
  const settlement = flow.stateJson.attempts.at(-1).settlement;
  const eventId = identity(flow);
  const wake = settlement.reviewWake ??= { eventId, reservations: [] };
  if (wake.eventId !== eventId || wake.consumed || wake.reservations.length >= limit) return false;
  wake.reservations.push({ transition: 'reserved', cause, at });
  wake.exhausted = wake.reservations.length === limit;
  return true;
}

export function consumeReview(flow, at) {
  const wake = flow.stateJson.attempts.at(-1).settlement?.reviewWake;
  if (!wake) return;
  if (wake.eventId !== identity(flow) || wake.consumed) throw Error('rein_continuation_review_changed');
  wake.consumed = { transition: 'consumed', cause: 'review_commit', at };
}

// Timers are disposable. A fresh controller reconstructs its work exclusively
// from the latest settlement, never from old wake receipts or session events.
export function createReviewRecovery({ get, verify, apply, enqueue, clock, logger }) {
  const timers = new Map(), pending = new Set();
  let stopped = false;
  function forget(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  }
  function dispatch(flow) {
    const { ownerKey, flowId, stateJson } = flow;
    const wake = stateJson.attempts.at(-1).settlement.reviewWake;
    const id = wake.eventId, number = wake.reservations.length;
    const log = (transition, cause) => logger?.warn?.(JSON.stringify({ eventId: id, transition, cause, at: clock(), number }));
    function schedule(cause, ms) {
      forget(id);
      if (stopped || wake.exhausted) return;
      const timer = setTimeout(() => {
        timers.delete(id);
        const work = recover(ownerKey, flowId, id, cause).finally(() => pending.delete(work));
        pending.add(work);
      }, ms);
      timer.unref?.();
      timers.set(id, timer);
    }
    schedule('uncommitted', WAKE_TTL_MS);
    const current = timers.get(id);
    const failed = () => {
      log('deferred', 'queue_failure');
      if (timers.get(id) === current && current) schedule('queue_failure', 30_000);
    };
    try { enqueue(flow, failed); } catch { failed(); }
    if (wake.exhausted) log('exhausted', 'reservation_limit');
  }
  async function recover(owner, flowId, id, cause = 'restart') {
    if (stopped || timers.has(id)) return;
    try {
      // Status and artifact receipts may advance the revision on either side
      // of our CAS. Follow only the same reservation count. A competing wake
      // owns its own dispatch, and a successful CAS must never be charged twice.
      let flow = await get(owner, flowId), count, reserved = false;
      for (let pass = 0; pass < 3; pass++) {
        if (stopped || timers.has(id) || !flow || !reviewDue(flow, clock())) return;
        const wake = flow.stateJson.attempts.at(-1).settlement.reviewWake;
        if (wake?.eventId !== id || !matchesReview(flow) || wake.consumed) return;
        count ??= wake.reservations.length;
        if (wake.reservations.length !== count) return;
        if (!reserved) {
          if (wake.exhausted) return;
          await verify(flow, owner);
          if (stopped || timers.has(id) || !reviewDue(flow, clock()) || !reserveReview(flow, cause, clock())) return;
          const result = await apply(flow);
          if (stopped) return;
          if (!result.applied) {
            if (result.code !== 'revision_conflict') return;
            flow = await get(owner, flowId);
            continue;
          }
          flow = result.flow;
          reserved = true;
          count++;
        }
        await verify(flow, owner);
        const latest = await get(owner, flowId);
        if (latest?.revision === flow.revision) {
          if (!stopped && reviewDue(latest, clock())) dispatch(latest);
          return;
        }
        flow = latest;
      }
      logger?.warn?.(JSON.stringify({ eventId: id, transition: 'deferred', cause: 'revision_conflict', at: clock() }));
    } catch {
      logger?.warn?.(JSON.stringify({ eventId: id, transition: 'deferred', cause: 'verification_or_storage', at: clock() }));
    }
  }
  return { dispatch, recover, forget, start() { stopped = false; }, async stop() {
    stopped = true;
    for (const id of timers.keys()) forget(id);
    await Promise.allSettled(pending);
  } };
}
