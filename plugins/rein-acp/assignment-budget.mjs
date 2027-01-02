import { ASSIGNMENT_REVIEW_AGENT, pinnedSlackDecisionModel } from '@rein-protocol/router-config/host-config';

const deny = () => { throw Error('assignment_decision_unavailable'); };

export function validateDecisionWindow(w, channel) {
  if (w === undefined) return;
  if (!w || Object.getPrototypeOf(w) !== Object.prototype ||
      Object.keys(w).some(key => !['startsAt', 'expiresAt', 'maxDecisions', 'model', 'reviewAgentId'].includes(key)) ||
      (w.reviewAgentId !== undefined && w.reviewAgentId !== ASSIGNMENT_REVIEW_AGENT) ||
      channel.agentId !== 'main' || channel.accountId !== 'default' ||
      !Number.isSafeInteger(w.startsAt) || w.startsAt <= 0 || !Number.isSafeInteger(w.expiresAt) ||
      w.expiresAt <= w.startsAt || w.expiresAt - w.startsAt > 900000 ||
      !Number.isSafeInteger(w.maxDecisions) || w.maxDecisions < 1 || w.maxDecisions > 12 ||
      !['typesafe/jev-1.13.0', 'typesafe/jev-1.16.0'].includes(w.model))
    throw Error('rein_assignment_policy_invalid');
}

export function checkDecisionWindow(w, host, eventId, now) {
  const sent = Number(eventId) * 1000;
  if (!(now >= w.startsAt && now < w.expiresAt && sent >= w.startsAt && sent <= now) ||
      pinnedSlackDecisionModel(host, w.reviewAgentId) !== w.model) deny();
}

// One assignment policy per state directory. Bind overlapping windows to the
// first policy, so changing the start, scope or cap cannot refill a live window.
// A single SQLite write serializes the limit check and claim across connections.
function reserve(db, w, policy, operation) {
  db.exec(`CREATE TABLE IF NOT EXISTS assignment_decisions (
    operation TEXT PRIMARY KEY, policy TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL)`);
  const claim = db.prepare(`INSERT INTO assignment_decisions
    SELECT ?, ?, ?, ? WHERE (SELECT count(*) FROM assignment_decisions WHERE policy=?) < ?
    AND NOT EXISTS (SELECT 1 FROM assignment_decisions WHERE start < ? AND end > ? AND policy <> ?)`);
  if (!claim.run(operation, policy, w.startsAt, w.expiresAt, policy, w.maxDecisions, w.expiresAt, w.startsAt, policy).changes) deny();
}

export function boundedDecisions({ decisions, open, check, policy, channel, event, digest, clock = Date.now }) {
  const fingerprint = digest(channel, policy);
  let batch = 0;
  return { async evaluate(input, options) {
    const { purpose } = options;
    if (!['rein-acp.assignment', 'rein-acp.assignment-match', 'rein-acp.assignment-progress'].includes(purpose)) deny();
    const index = purpose === 'rein-acp.assignment-match' ? batch++ : 0;
    check();
    reserve(open(), policy.decisionWindow, fingerprint, digest(event, purpose, index));
    check();
    // Transport retries can occur between SDK checks. Also give the host
    // a deadline for pending work, without extending either caller limit.
    const remaining = Math.floor(policy.decisionWindow.expiresAt - clock());
    if (remaining <= 0) deny();
    const timeoutMs = Math.min(options.timeoutMs, remaining);
    const signal = AbortSignal.any([options.signal, AbortSignal.timeout(remaining)]);
    let checks = 0, active = true;
    const assertCurrent = () => {
      if (!active || signal.aborted || ++checks > 32) { active = false; deny(); }
      try { check(); } catch (error) { active = false; throw error; }
    };
    try {
      // Only the native decision belongs to this role. The Slack run, project
      // authorization, ledger and reply still belong to the original main turn.
      const agentId = policy.decisionWindow.reviewAgentId ?? options.agentId;
      const result = await decisions.evaluate(input, { ...options, agentId, assertCurrent, timeoutMs, signal });
      if (!active || !checks || signal.aborted) deny();
      check();
      return result;
    } finally { active = false; }
  } };
}
