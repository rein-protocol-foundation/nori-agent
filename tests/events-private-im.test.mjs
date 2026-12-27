import assert from 'node:assert/strict';
import test from 'node:test';
import { createBackendProof, createBackendTransport } from '../packages/foundation-backend/backend-transport.ts';
import { audience, example, examples, matchesPrivateTrace } from './fixtures/events-private-im.mjs';

function accepted(action) {
  return {
    callback: example(action), outcome: 'accepted', beforeRequest: audience(), beforeReceipt: audience(),
    effects: [
      { path: '/api/agent/events-vote', attempts: 1 },
      { channel: 'DPRIVATE', response: structuredClone(examples.find(([name]) => name === action)[1]) },
    ],
  };
}

test('the ordinary relay and operations transport cannot address the dedicated endpoint', async () => {
  const paths = [];
  const transport = createBackendTransport({
    baseUrl: 'https://example.invalid', callerId: 'fixture', credential: 'fixture',
    fetch: async url => { paths.push(new URL(url).pathname); throw new Error('private marker'); },
  });
  const proof = createBackendProof('synthetic');
  for (const name of ['events.vote', '/api/agent/events-vote', '../events-vote']) {
    assert.equal((await transport.operations(name, {}, proof)).reason, 'invalid_request');
  }
  assert.deepEqual(paths, []);
  const failure = await transport.relayIngress({
    platform: 'slack', workspace_id: 'TEXAMPLE', platform_user_id: 'UACTOR',
    channel_id: 'DPRIVATE', event_id: 'EvEXAMPLE', event_ts: null,
  });
  assert.deepEqual(paths, ['/api/ingress/relay']);
  assert.deepEqual(failure, { ok: false, reason: 'transport_error', httpStatus: null });
});

test('synthetic receipt audience must be the same open two-party IM at both checks', () => {
  for (const stage of ['beforeRequest', 'beforeReceipt']) {
    for (const change of [
      { auth: { team_id: 'TOTHER', user_id: 'UBOT' } }, { auth: { team_id: 'TEXAMPLE', user_id: 'UOTHER' } },
      { nextCursor: 'more' }, { members: [] }, { members: ['UACTOR', 'UACTOR'] },
      { members: ['UACTOR', 'UBOT', 'UOTHER'] }, { members: ['UOTHER', 'UBOT'] },
      ...[{ is_im: false }, { is_open: false }, { is_mpim: true }, { is_archived: true },
        { id: 'DOTHER' }, { user: 'UOTHER' }, { is_shared: true }].map(info => ({ info: { ...audience().info, ...info } })),
    ]) {
      const trace = accepted('abstain');
      Object.assign(trace[stage], change);
      assert.equal(matchesPrivateTrace('abstain', trace), false);
    }
  }
});

test('synthetic responses reject choice echoes, extra fields, wider audiences and repeated effects', () => {
  for (const [action] of examples) {
    const trace = accepted(action);
    assert.equal(matchesPrivateTrace(action, trace), true);
    for (const field of ['voter', 'choice', 'error', 'rawBody', 'identity']) {
      const dirty = structuredClone(trace);
      dirty.effects[1].response[field] = 'private marker';
      assert.equal(matchesPrivateTrace(action, dirty), false);
    }
    const [request, receipt] = trace.effects;
    for (const effects of [[request, request, receipt], [request, receipt, receipt],
      [request, { ...receipt, channel: 'DOTHER' }], [request, { ...receipt, channel: 'CBOARD' }]]) {
      assert.equal(matchesPrivateTrace(action, { ...trace, effects }), false);
    }
  }
  const result = accepted('result');
  result.effects[1].response = accepted('summary').effects[1].response;
  assert.equal(matchesPrivateTrace('result', result), false);
  const nested = accepted('summary');
  nested.effects[1].response.decision.voter = 'private marker';
  assert.equal(matchesPrivateTrace('summary', nested), false);
});

test('only silence conforms after refusal, uncertainty or duplicate detection', () => {
  for (const outcome of ['denied', 'uncertain', 'duplicate', 'unsupported']) {
    const trace = accepted('approve');
    trace.outcome = outcome;
    trace.effects.length = ['unsupported', 'duplicate'].includes(outcome) ? 0 : 1;
    assert.equal(matchesPrivateTrace('approve', trace), true);
    for (const effect of ['log', 'transcript', 'memory', 'model', 'ordinary route', 'retry', 'receipt']) {
      assert.equal(matchesPrivateTrace('approve', { ...trace, effects: [...trace.effects, effect] }), false);
    }
  }
  assert.equal(matchesPrivateTrace('approve', { get callback() { throw new Error('private marker'); } }), false);
});

test('no Socket Mode envelope, forwarded content, shared space or retry can supply the callback', () => {
  const trace = accepted('approve');
  const envelope = { type: 'events_api', envelope_id: 'fixture', payload: trace.callback };
  for (const callback of [envelope, { ...trace.callback, team_id: 'TOTHER' },
    { ...trace.callback, retryNum: 1 }, { ...trace.callback, proof: { kind: 'assertion' } }]) {
    assert.equal(matchesPrivateTrace('approve', { ...trace, callback }), false);
  }
  for (const patch of [{ user: 'UOTHER' }, { channel_type: 'mpim' }, { channel: 'CBOARD' },
    { bot_id: 'BBOT' }, { subtype: 'message_changed' }, { edited: {} }, { thread_ts: '1.000000' },
    { text: trace.callback.event.text + ' extra' }]) {
    const changed = structuredClone(trace);
    Object.assign(changed.callback.event, patch);
    assert.equal(matchesPrivateTrace('approve', changed), false);
  }
});
