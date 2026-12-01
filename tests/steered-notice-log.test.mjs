import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSteeredRequests, STEERED_NOTICE_QUIET_MS, STEERED_NOTICE_MAX_MS } from '../plugins/rein-acp/steered-requests.mjs';

// #363 observation week: every resend-notice event of #361 is one countable `rein_steered_notice` line with no
// user id, session key or message text.
const config = { channel: { agentId: 'main', accountId: 'default', workspaceId: 'TFIXTURE1', channelId: 'CFIXTURE1' } };
const sessionKey = 'agent:main:slack:channel:cfixture1:thread:1000.001';
const background = { runId: 'announce-run-1', sessionKey, trigger: 'user', inputProvenance: { kind: 'inter_session', sourceTool: 'subagent_announce' } };
const dispatched = senderId => ({ sessionKey, ctx: { Provider: 'slack', Surface: 'slack', AccountId: 'default', SessionKey: sessionKey,
  SenderId: senderId, NativeChannelId: 'CFIXTURE1', MessageThreadId: '1000.001', InboundEventKind: 'user_request', CommandBody: 'please stop the research now' } });
const human = (runId, senderId) => ({ runId, sessionKey, trigger: 'user', senderId });

function harness({ failSend = false } = {}) {
  let now = 1_796_100_000_000;
  const timers = [], lines = [], other = [];
  const setTimer = (fn, ms) => { const timer = { fn, at: now + ms }; timers.push(timer); return () => { timer.cancelled = true; }; };
  const logger = { info: line => (line.startsWith('rein_steered_notice ') ? lines : other).push(line), warn: line => other.push(line) };
  const steered = createSteeredRequests({ config, clock: () => now, setTimer, logger,
    send: async () => { if (failSend) throw Error('slack_unavailable'); return { channel: 'slack', messageId: '1000.009' }; } });
  const advance = async ms => {
    const target = now + ms;
    for (;;) {
      const next = timers.filter(item => !item.cancelled && !item.fired && item.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at; next.fired = true; await next.fn();
    }
    now = target;
  };
  // A request steered into a background run and refused: one pending notice for UALICE01.
  const arm = async () => {
    steered.runStarted(background, { human: false });
    await advance(10); steered.reachedDispatch(dispatched('UALICE01'));
    assert.ok(await steered.refused({ runId: background.runId, sessionKey }, { control: true }));
  };
  const events = () => lines.map(line => JSON.parse(line.slice('rein_steered_notice '.length)));
  return { steered, advance, arm, lines, other, events, now: () => now };
}
const assertClean = (...groups) => {
  for (const line of groups.flat()) for (const forbidden of ['UALICE01', 'UBOB0001', 'cfixture1', 'CFIXTURE1', '1000.001', 'please stop', 'research'])
    assert.ok(!line.includes(forbidden), `${forbidden} in ${line}`);
};

test('armed then sent: one line each, with run id, time and no identifiers', async () => {
  const h = harness();
  await h.arm();
  assert.deepEqual(h.events().map(event => event.event), ['armed']);
  h.steered.runEnded(background);
  await h.advance(STEERED_NOTICE_QUIET_MS);
  assert.deepEqual(h.events().map(event => [event.event, event.runId, event.reason]), [['armed', 'announce-run-1', undefined], ['sent', 'announce-run-1', undefined]]);
  for (const event of h.events()) { assert.equal(typeof event.at, 'number'); assert.deepEqual(Object.keys(event).filter(key => !['event', 'runId', 'at', 'reason'].includes(key)), []); }
  assertClean(h.lines, h.other);
});

test('cancelled by own_turn, batch and gateway_stop: one line each with the reason', async () => {
  for (const [reason, cancel] of [
    ['own_turn', h => h.steered.humanTurn(human('alice-followup', 'UALICE01'))],
    ['batch', h => h.steered.humanTurn({ runId: 'collected', sessionKey, trigger: 'user' })],
    ['gateway_stop', h => h.steered.stop()],
  ]) {
    const h = harness();
    await h.arm();
    h.steered.runEnded(background);
    cancel(h);
    await h.advance(STEERED_NOTICE_MAX_MS * 2);
    assert.deepEqual(h.events().map(event => [event.event, event.reason]), [['armed', undefined], ['cancelled', reason]], reason);
    assertClean(h.lines, h.other);
  }
});

test('expired after the 30-minute cap and failed on a send error: one line each', async () => {
  const expired = harness();
  await expired.arm();
  // The run never ends, so the session is never idle; the cap ends the pending notice.
  await expired.advance(STEERED_NOTICE_MAX_MS);
  assert.deepEqual(expired.events().map(event => [event.event, event.reason]), [['armed', undefined], ['expired', 'max_wait']]);
  assertClean(expired.lines, expired.other);
  const failed = harness({ failSend: true });
  await failed.arm();
  failed.steered.runEnded(background);
  await failed.advance(STEERED_NOTICE_QUIET_MS);
  assert.deepEqual(failed.events().map(event => [event.event, event.reason]), [['armed', undefined], ['failed', 'send_error']]);
  assertClean(failed.lines, failed.other);
});

test('a second refusal in the same run arms nothing new; a non-control refusal logs nothing', async () => {
  const h = harness();
  await h.arm();
  await h.steered.refused({ runId: background.runId, sessionKey }, { control: true });
  await h.steered.refused({ runId: background.runId, sessionKey }, { control: false });
  assert.deepEqual(h.events().map(event => event.event), ['armed']);
});

const report = (input, args = []) => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/steered-notice-report.mjs', import.meta.url)), ...args],
  { input, encoding: 'utf8' });

test('the report prints daily PST counts and totals from journal lines; exit 0, or 2 on bad input', () => {
  const line = (iso, event, reason) => `Dec 02 01:00:00 oci node[1]: [plugins] rein_steered_notice ${JSON.stringify({ event, runId: 'r', at: Date.parse(iso), ...(reason ? { reason } : {}) })}`;
  const input = [
    line('2026-12-02T17:00:00Z', 'armed'), line('2026-12-02T17:01:00Z', 'sent'),
    line('2026-12-02T18:00:00Z', 'armed'), line('2026-12-02T18:00:30Z', 'cancelled', 'own_turn'),
    // 07:30 UTC on Dec 3 is still Dec 2 in PST.
    line('2026-12-03T07:30:00Z', 'armed'), line('2026-12-03T07:31:00Z', 'cancelled', 'batch'),
    line('2026-12-03T17:00:00Z', 'armed'), line('2026-12-03T17:30:00Z', 'expired', 'max_wait'),
    line('2026-12-03T18:00:00Z', 'armed'), line('2026-12-03T18:01:00Z', 'failed', 'send_error'),
    line('2026-12-03T19:00:00Z', 'cancelled', 'gateway_stop'),
    'Dec 02 01:00:00 oci node[1]: unrelated line',
  ].join('\n');
  const result = report(input);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^2026-12-02 PST\s+armed 3\s+sent 1\s+cancelled 2 \(own_turn 1, batch 1, gateway_stop 0\)\s+expired 0\s+failed 0$/m);
  assert.match(result.stdout, /^2026-12-03 PST\s+armed 2\s+sent 0\s+cancelled 1 \(own_turn 0, batch 0, gateway_stop 1\)\s+expired 1\s+failed 1$/m);
  assert.match(result.stdout, /^total\s+armed 5\s+sent 1\s+cancelled 3 \(own_turn 1, batch 1, gateway_stop 1\)\s+expired 1\s+failed 1$/m);
  // No events at all is a valid, empty report.
  const empty = report('');
  assert.equal(empty.status, 0); assert.match(empty.stdout, /no rein_steered_notice events/);
  // A malformed event line or an unknown argument is a parse or usage error.
  assert.equal(report('rein_steered_notice {not json').status, 2);
  assert.equal(report('rein_steered_notice {"event":"bogus","at":1}').status, 2);
  assert.equal(report('', ['--bogus']).status, 2);
});
