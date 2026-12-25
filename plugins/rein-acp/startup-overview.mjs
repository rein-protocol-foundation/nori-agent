import { reviewDue } from './review-recovery.mjs';

// Presentation only. Call after source admission, never on the owner inventory.
const budget = 4096;

// Use durable transitions, not updatedAt (also touched by recovery bookkeeping),
// deadlines, worker prose or the order in which a backend returned its records.
function latestChange(state, attempt) {
  const events = [
    ['created', state.createdAt],
    ['prepared', attempt?.preparedAt],
    ['launch admitted', attempt?.admittedAt],
    ['accepted', attempt?.acceptedAt],
    ['settlement recorded', attempt?.settlement?.at],
    ['review recorded', attempt?.review?.at],
    ['report queued', state.slackReport?.createdAt],
    ['delivery attempted', state.slackReport?.attemptedAt],
    [state.pendingChange ? 'change requested' : 'stop requested', state.stopRequested?.at],
    ['cancellation updated', attempt?.cancellation?.at],
  ];
  let latest;
  for (const [change, at] of events) {
    if (Number.isFinite(at) && (!latest || at >= latest.at)) latest = { change, at };
  }
  return latest;
}

export function startupOverview(active, named, prompt, now) {
  const phases = new Map();
  const counts = { namedReviews: 0, stopsOrChanges: 0, unconfirmedDelivery: 0 };
  const ranked = active.map(flow => {
    const { flowId, stateJson: state } = flow;
    const attempt = state.attempts?.at(-1);
    const control = state.pendingChange ? 'change' : state.stopRequested ? 'stop' : undefined;
    const review = named.includes(flowId) && attempt?.runId && reviewDue(flow, now) &&
      prompt.includes(`ACP run ${attempt.runId} settled for flow ${flowId}.`);
    const delivery = (state.slackReport && !state.slackReport.receipt && !state.slackReport.abandoned) ||
      state.artifacts?.some(item => item.status === 'unconfirmed' && !item.receipt);
    if (review) counts.namedReviews++;
    if (control) counts.stopsOrChanges++;
    if (delivery) counts.unconfirmedDelivery++;
    phases.set(state.phase, (phases.get(state.phase) ?? 0) + 1);
    const goal = Array.from(state.pendingChange?.goal ?? state.goal ?? '');
    const row = { flowId, phase: state.phase, scopeRevision: state.scopeRevision,
      ...(review && { namedReview: true }), control,
      ...(control && attempt?.cancellation && { cancellation: attempt.cancellation.status }),
      ...(delivery && { deliveryUnconfirmed: true }),
      ...latestChange(state, attempt), goalPreview: goal.slice(0, 24).join('') + (goal.length > 24 ? '…' : '') };
    return { rank: review ? 0 : control ? 1 : delivery ? 2 : 3, row };
  });
  ranked.sort((a, b) => a.rank - b.rank || (b.row.at ?? 0) - (a.row.at ?? 0) ||
    (a.row.flowId < b.row.flowId ? -1 : a.row.flowId > b.row.flowId ? 1 : 0));

  const overview = { active: active.length, ...counts, phases: Object.fromEntries([...phases].sort()),
    omitted: active.length, lookup: 'Use rein_continuation active for all IDs, then status with flow=flowId for each.', flows: [] };
  // Even malformed legacy phase names must not make the header exceed the budget.
  if (Buffer.byteLength(JSON.stringify(overview)) > budget) overview.phases = { unknown: active.length };
  // Measure the whole serialized object, including separators, escapes and the
  // changing omitted count. Never cut a JSON string or skip ahead past a priority.
  for (const { row } of ranked) {
    overview.flows.push(row);
    overview.omitted--;
    if (Buffer.byteLength(JSON.stringify(overview)) > budget) {
      overview.flows.pop();
      overview.omitted++;
      break;
    }
  }
  const pending = ranked.slice(overview.flows.length).filter(({ row }) => row.control).map(({ row }) => row.flowId);
  return { index: JSON.stringify(overview), controls: pending.length
    ? `Also check rein_continuation status for pending stops or changes on these flow IDs: ${JSON.stringify(pending)}. ` : '' };
}
