// Offline conformance examples for Foundation's private Events endpoint. No Slack
// credential, signed callback, transport, renderer or runtime registration.
import { isDeepStrictEqual } from 'node:util';

const actor = 'UACTOR';
const bot = 'UBOT';
const channel = 'DPRIVATE';
const workspace = 'TEXAMPLE';
const proposal = '30000000-0000-4000-8000-000000000001';
const round = '20000000-0000-4000-8000-000000000001';
const decision = { outcome: 'winner', winner: proposal };

// One fixed synthetic round. Compare exact wire examples, never infer permission
// from a caller-provided role, an arbitrary response or a syntactically valid ID.
export const examples = [
  ['approve', { recorded: true }],
  ['abstain', { recorded: true }],
  ['candidates', { candidates: { [proposal]: { version: 1, title: 'Synthetic option' } }, maxApprovalsPerVoter: 1 }],
  ['summary', { decision, counts: { [proposal]: 1 }, abstentions: 0 }],
  ['result', { decision }],
];

export function example(action) {
  const text = ['events', round, action];
  if (action === 'approve') text.push(proposal);
  const ts = ['summary', 'result'].includes(action) ? '1773855960.000000' : '1773853200.000000';
  return {
    type: 'event_callback', team_id: workspace, event_id: 'EvEXAMPLE',
    event: { type: 'message', channel_type: 'im', user: actor, channel, ts, text: text.join(' ') },
  };
}

export function audience() {
  return {
    auth: { team_id: workspace, user_id: bot },
    info: { id: channel, user: actor, is_im: true, is_open: true, is_mpim: false, is_archived: false },
    members: [actor, bot], nextCursor: '',
  };
}

// Inspect a synthetic observation, never construct a delivery or return its text.
// The trace includes all effects for one callback, including duplicate attempts.
export function matchesPrivateTrace(action, trace) {
  try {
    const expected = examples.find(([name]) => name === action);
    if (!expected || !isDeepStrictEqual(trace.callback, example(action))) return false;
    if (['unsupported', 'duplicate'].includes(trace.outcome)) return isDeepStrictEqual(trace.effects, []);
    if (!isDeepStrictEqual(trace.beforeRequest, audience())) return false;
    const request = { path: '/api/agent/events-vote', attempts: 1 };
    if (['denied', 'uncertain'].includes(trace.outcome)) return isDeepStrictEqual(trace.effects, [request]);
    return trace.outcome === 'accepted' && isDeepStrictEqual(trace.beforeReceipt, audience())
      && isDeepStrictEqual(trace.effects, [request, { channel, response: expected[1] }]);
  } catch {
    return false;
  }
}
