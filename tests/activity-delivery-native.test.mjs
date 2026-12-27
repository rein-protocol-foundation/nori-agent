import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import plugin from '../plugins/rein-operations/index.ts';

const due = Date.parse('2030-01-10T02:00:00.000Z');
const activityId = '20000000-0000-4000-8000-000000000001';
const scope = { activityId, workspaceId: 'T1', pilotId: 'pilot' };
const binding = { enabled: true, activityId, spaceId: 'D1', leadId: 'U1', botUserId: 'U2' };
const receiptId = '30000000-0000-4000-8000-000000000001';
const attemptId = '40000000-0000-4000-8000-000000000001';
const ts = String(due / 1000) + '.000000';
const env = {
  FIXTURE_URL: 'https://backend.invalid', FIXTURE_CALLER: 'internal', FIXTURE_SECRET: 'fixture-profile-secret',
  FIXTURE_SIGN: 'fixture-signing-secret', NORI_ACTIVITY_REMINDER_CALLER: 'intake',
  NORI_ACTIVITY_REMINDER_CREDENTIAL: 'fixture-intake-secret', NORI_ACTIVITY_DELIVERY_CALLER: 'delivery',
  NORI_ACTIVITY_DELIVERY_CREDENTIAL: 'fixture-delivery-secret',
  NORI_ACTIVITY_DELIVERY_SLACK_BOT_TOKEN: 'xoxb-fixture-slack-secret',
};

function register(t, options = {}) {
  for (const [name, value] of Object.entries({ ...env, ...options.env })) {
    const old = process.env[name];
    process.env[name] = value;
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; });
  }
  let service;
  const profile = { platform: 'slack', accountId: 'default', capabilities: 'internal',
    foundationDb: { enabled: true, backendApiBaseUrlEnvVar: 'FIXTURE_URL', agentCallerIdEnvVar: 'FIXTURE_CALLER',
      agentCredentialEnvVar: 'FIXTURE_SECRET', proposalConfirmationKeyEnvVar: 'FIXTURE_SIGN',
      workspaces: [{ platform: 'slack', workspaceId: 'T1', nativeChannelIds: ['C_TEST'] }],
      proposalChannelIds: ['C_TEST'], boardChannelIds: ['C_TEST'] } };
  plugin.register({ pluginConfig: { agentProfiles: { main: profile },
    activityReminders: { enabled: true, profileId: 'main', workspaceId: 'T1', pilotId: 'pilot',
      activityIds: [options.id ?? activityId], slackDelivery: { ...binding, ...options.binding } } },
    registerService(s) { assert.equal(service, undefined); service = s; }, registerTool() {}, on() {} });
  return service;
}

// The real SDK serializes the requests. Replace its HTTP boundary before starting the service.
async function fixture(t, options) {
  const dir = mkdtempSync(join(tmpdir(), 'activity-delivery-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const calls = [], warnings = [];
  let service, task, controller;
  const f = {
    now: due - 30000, clockSkew: 0, calls, warnings, overrides: {},
    snapshot: { ...scope, ok: true, revision: 1, status: 'active', approved: true, authorized: true,
      activeContributor: true, spaceId: 'D1', leadId: 'U1', acceptedLeadId: 'U1', snooze: null,
      startsAt: '2030-01-11T02:00:00.000Z', timeZone: 'America/Los_Angeles' },
    channel: { id: 'D1', is_im: true, user: 'U1', is_org_shared: false },
    user: { id: 'U1', team_id: 'T1', deleted: false, is_bot: false, is_app_user: false },
    message: { type: 'message', user: 'U2', bot_id: 'B1', client_msg_id: attemptId, ts,
      text: 'Activity reminder. Please check your upcoming activity.' },
    by: method => calls.filter(c => c.method === method),
    async restart(config = options) {
      await service?.stop();
      service = register(t, config);
      controller = new AbortController();
      task = undefined;
      const scheduler = { now: () => f.now, signal: controller.signal, scope() { return this; },
        schedule(s) { assert.equal(task, undefined); task = s; }, async stop() { controller.abort(); } };
      await service.start({ stateDir: dir, scheduler, logger: { warn: m => warnings.push(m) } });
    },
    run: () => task.run(), abort: () => controller.abort(),
    row() {
      const db = new DatabaseSync(join(dir, 'rein-operations/activity-reminders.sqlite'), { readOnly: true });
      try {
        return db.prepare('SELECT * FROM deliveries LEFT JOIN reminder_attempts USING(key)').get();
      } finally { db.close(); }
    },
  };
  // Both clocks advance with the fixture. Runner load must not look like a clock jump.
  t.mock.method(Date, 'now', () => f.now);
  t.mock.method(performance, 'now', () => f.now - due + 30000 + f.clockSkew);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = new URL(url);
    const slack = target.hostname === 'slack.com';
    const method = target.pathname.split('/').at(-1);
    const body = slack ? Object.fromEntries(new URLSearchParams(init.body)) : JSON.parse(init.body);
    calls.push({ url: target.href, init, method, body });
    const common = { ok: true, deliveryKey: body.deliveryKey, receiptId };
    const responses = {
      snapshot: f.snapshot, dispatch: { ...common, status: 'accepted' }, receipt: { ...common, status: 'accepted' },
      claim: { ...common, attemptId, notAfter: due + 3000 }, confirm: { ...common, status: 'delivered' },
      'auth.test': { ok: true, team_id: 'T1', user_id: 'U2', bot_id: 'B1' },
      'conversations.info': { ok: true, channel: f.channel },
      'conversations.members': { ok: true, members: ['U2', 'U1'], response_metadata: { next_cursor: '' } }, 'users.info': { ok: true, user: f.user },
      'chat.postMessage': { ok: true, channel: 'D1', ts },
      'conversations.history': { ok: true, has_more: false, messages: [f.message] },
    };
    const reply = f.overrides[method] ? await f.overrides[method](responses[method], body) : responses[method];
    return reply instanceof Response ? reply : Response.json(reply);
  });
  await f.restart();
  t.after(async () => {
    await service.stop();
    assert.doesNotMatch(JSON.stringify(warnings), /secret|fixture|xoxb|private/);
  });
  await f.run();
  f.now = due;
  return f;
}

test('service and real SDK bind one fresh dispatch, a durable attempt and one authenticated readback', async t => {
  const f = await fixture(t);
  let before;
  f.overrides.claim = reply => { f.now += 175; return reply; };
  f.message.ts = String(due / 1000) + '.175000';
  f.overrides['chat.postMessage'] = response => {
    before = f.row();
    return { ...response, ts: f.message.ts };
  };
  await f.run();
  assert.deepEqual(f.calls.map(c => c.method), ['snapshot', 'snapshot', 'dispatch', 'auth.test',
    'conversations.info', 'conversations.members', 'users.info', 'claim',
    'auth.test', 'conversations.info', 'conversations.members', 'users.info', 'chat.postMessage', 'auth.test', 'conversations.info',
    'conversations.members', 'users.info', 'conversations.history', 'confirm']);
  assert.equal(before.status, 'accepted');
  assert.equal(before.attempt, attemptId);
  assert.equal(f.row().status, 'delivered');
  assert.doesNotMatch(f.row().data, /xoxb|secret|Activity reminder/);
  const dispatch = f.by('dispatch')[0].body;
  assert.deepEqual(f.by('claim')[0].body, { ...dispatch, receiptId, peerId: 'U1', botUserId: 'U2', verifiedAt: due });
  assert.deepEqual(f.by('chat.postMessage')[0].body, { channel: 'D1', client_msg_id: attemptId, text: f.message.text,
    mrkdwn: 'false', unfurl_links: 'false', unfurl_media: 'false' });
  assert.deepEqual(f.by('conversations.members')[0].body, { channel: 'D1', limit: '3' });
  assert.deepEqual(f.by('conversations.history')[0].body, { channel: 'D1', oldest: f.message.ts, latest: f.message.ts,
    inclusive: 'true', limit: '15' });
  assert.deepEqual(f.by('confirm')[0].body, { ...scope, receiptId, attemptId, clientMsgId: attemptId,
    deliveryKey: dispatch.deliveryKey, spaceId: 'D1', leadId: 'U1', botUserId: 'U2', messageTs: f.message.ts });
  for (const { method, url, init } of f.calls) {
    const slack = method.includes('.');
    const attest = ['claim', 'confirm'].includes(method);
    assert.equal(url, (slack ? 'https://slack.com/api/' : 'https://backend.invalid/api/agent/activity-reminders/') + method);
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'POST');
    assert.ok(init.signal);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), 'Bearer ' + (slack ? env.NORI_ACTIVITY_DELIVERY_SLACK_BOT_TOKEN :
      attest ? env.NORI_ACTIVITY_DELIVERY_CREDENTIAL : env.NORI_ACTIVITY_REMINDER_CREDENTIAL));
    assert.equal(headers.get('x-rein-caller-id'), slack ? null : attest ? 'delivery' : 'intake');
  }
});

test('unbound, mis-scoped or shared credentials fail registration, even for intake with a noncanonical ID', t => {
  for (const options of [
    { binding: { spaceId: 'C1' } }, { binding: { activityId: 'different' } },
    { binding: { botUserId: 'U1' } }, { binding: { leadId: 'invalid' } },
    { id: 'other', binding: { enabled: false } }, { id: activityId.replace('2', 'A'), binding: { enabled: false } },
    { env: { NORI_ACTIVITY_DELIVERY_CREDENTIAL: env.FIXTURE_SECRET } },
    { env: { NORI_ACTIVITY_DELIVERY_CREDENTIAL: env.NORI_ACTIVITY_REMINDER_CREDENTIAL } },
    { env: { NORI_ACTIVITY_DELIVERY_CALLER: 'intake' } }, { env: { NORI_ACTIVITY_DELIVERY_CALLER: 'internal' } },
    { env: { NORI_ACTIVITY_DELIVERY_SLACK_BOT_TOKEN: '' } },
  ]) assert.throws(() => register(t, options), /activity_(reminder_invalid|delivery_unverified)/);
});

test('disabled delivery leaves only intake and its ordinary receipt path', async t => {
  const f = await fixture(t, { binding: { enabled: false }, env: { NORI_ACTIVITY_DELIVERY_SLACK_BOT_TOKEN: '' } });
  await f.run();
  await f.run();
  assert.deepEqual(f.calls.map(c => c.method), ['snapshot', 'snapshot', 'dispatch', 'snapshot', 'receipt']);
});

for (const [field, values] of Object.entries({
  snapshot: [{ approved: false }, { status: 'cancelled' }, { status: 'handoff_pending' }, { authorized: false },
    { leadId: 'U3', acceptedLeadId: 'U3' }, { spaceId: 'D2' }],
  channel: [{ user: 'U3' }, { is_open: false }, { num_members: 3 }, { id: 'D2' },
    { is_im: false }, { is_group: true }, { is_mpim: true }, { is_org_shared: true }, { is_ext_shared: true },
    { is_archived: true }, { context_team_id: 'T2' }, { shared_team_ids: ['T1', 'T2'] }],
  user: [{ id: 'U3' }, { team_id: 'T2' }, { is_bot: true }, { is_app_user: true }, { deleted: true },
    { is_stranger: true }, { is_restricted: true }],
  'conversations.members': [{ members: ['U2'] }, { members: ['U1', 'U1'] }, { members: ['U2', 'U1', 'U3'] },
    { members: ['U3', 'U1'] }, { members: ['U2', 'U3'] }, { response_metadata: { next_cursor: 'more' } },
    { response_metadata: undefined }, { ok: false }],
  'auth.test': [{ user_id: 'U3' }, { team_id: 'T2' }, { bot_id: undefined }],
  dispatch: [{ status: 'delivered' }, { receiptId: 'bad' }, { status: 'rejected' }],
  claim: [{ ok: false }, { attemptId: 'bad' }, { receiptId: 'different' }, { deliveryKey: 'wrong' },
    { notAfter: due }, { notAfter: due + 3001 }, { notAfter: due + 0.5 }],
})) {
  for (const value of values) test('refuse ' + field + ' ' + JSON.stringify(value), async t => {
    const f = await fixture(t);
    if (f[field]) Object.assign(f[field], value, field === 'snapshot' && { revision: 2 });
    else f.overrides[field] = reply => ({ ...reply, ...value });
    await f.run();
    await f.run();
    if (field !== 'claim') assert.equal(f.by('claim').length, 0);
    assert.equal(f.by('chat.postMessage').length, 0);
    assert.equal(f.by('confirm').length, 0);
    assert.notEqual(f.row()?.status, 'delivered');
  });
}

for (const event of ['abort', 'elapsed', 'clock drift', 'rollback', 'revoked', 'lost permit', 'lost intake', 'wrong HTTP status']) {
  test(event + ' cannot resume a write after the authority check or restart', async t => {
    const f = await fixture(t);
    f.overrides[event === 'lost intake' ? 'dispatch' : 'claim'] = async reply => {
      if (event === 'abort') f.abort();
      if (event === 'elapsed') f.now += 3000;
      if (event === 'clock drift') f.clockSkew += 100;
      if (event === 'rollback') f.now -= 1;
      if (event === 'revoked') {
        Object.assign(f.snapshot, { revision: 2, status: 'cancelled' });
        await f.run();
      }
      if (event.startsWith('lost')) throw new Error('private');
      if (event === 'wrong HTTP status') return Response.json(reply, { status: 202 });
      return reply;
    };
    await f.run();
    await f.restart();
    await f.run();
    assert.equal(f.by('dispatch').length, 1);
    assert.equal(f.by('claim').length, event === 'lost intake' ? 0 : 1);
    assert.equal(f.by('chat.postMessage').length, 0);
    assert.equal(f.row().status, 'accepted');
  });
}

for (const patch of [{ edited: {} }, { thread_ts: ts }, { reply_count: 1 }, { subtype: 'message_changed' },
  { text: 'changed' }, { user: 'U3' }, { bot_id: 'B2' }, { team: 'T2' }, { channel: 'D2' },
  { client_msg_id: 'different' }, { ts: '0.000001' }, { ts: ts.replace('.000000', '.000001') }]) {
  test('readback cannot attest ' + JSON.stringify(patch), async t => {
    const f = await fixture(t);
    Object.assign(f.message, patch);
    await f.run();
    f.overrides.receipt = r => ({ ...r, status: 'delivered' });
    await f.run();
    assert.equal(f.row().status, 'accepted');
    assert.equal(f.by('confirm').length, 0);
    assert.equal(f.by('chat.postMessage').length, 1);
  });
}

for (const outcome of ['missing', 'duplicate', 'paginated', 'rate limited', 'wrong ack', 'lost', 'changed audience']) {
  test('uncertain ' + outcome + ' remains unconfirmed across restart and disable', async t => {
    const f = await fixture(t);
    f.overrides['chat.postMessage'] = reply => {
      if (outcome === 'wrong ack') return { ...reply, channel: 'D2' };
      if (outcome === 'rate limited') return new Response('', { status: 429, headers: { 'retry-after': '1' } });
      if (outcome === 'lost') throw new Error('private');
      if (outcome === 'changed audience') f.channel.user = 'U3';
      return reply;
    };
    f.overrides['conversations.history'] = reply => ({ ...reply, has_more: outcome === 'paginated',
      messages: outcome === 'duplicate' ? [f.message, f.message] : outcome === 'paginated' ? [f.message] : [] });
    await f.run();
    f.overrides.receipt = r => ({ ...r, status: 'delivered' });
    await f.restart();
    await f.run();
    await f.restart({ binding: { enabled: false } });
    await f.run();
    assert.equal(f.row().status, 'accepted');
    assert.equal(f.by('confirm').length, 0);
    assert.equal(f.by('chat.postMessage').length, 1);
    if (outcome === 'changed audience') assert.equal(f.by('conversations.history').length, 0);
  });
}

test('lost write response resumes only readback, lost confirmation retries identical evidence', async t => {
  const f = await fixture(t);
  f.overrides['chat.postMessage'] = () => { throw new Error('private'); };
  f.overrides['conversations.history'] = r => ({ ...r, messages: [] });
  await Promise.all([f.run(), f.run()]);
  assert.equal(f.row().status, 'accepted');
  await f.restart();
  delete f.overrides['conversations.history'];
  f.overrides.confirm = () => { throw new Error('private'); };
  f.now += 30000;
  await f.run();
  assert.equal(f.row().status, 'accepted');
  assert.equal(JSON.parse(f.row().data).evidence.messageTs, ts);
  assert.equal(f.by('conversations.history').at(-1).body.latest, String(due / 1000 + 3) + '.000000');
  await f.restart();
  delete f.overrides.confirm;
  const reads = f.by('conversations.history').length;
  await f.run();
  assert.equal(f.by('conversations.history').length, reads);
  assert.equal(f.row().status, 'delivered');
  assert.equal(f.by('confirm').length, 2);
  assert.deepEqual(f.by('confirm')[0].body, f.by('confirm')[1].body);
  assert.equal(f.by('claim').length, 1);
  assert.equal(f.by('chat.postMessage').length, 1);
});

test('lost post followed by handoff or cancellation never reads history for another audience', async t => {
  const f = await fixture(t);
  f.overrides['chat.postMessage'] = () => { f.abort(); throw new Error('private'); };
  await f.run();
  await f.restart();
  Object.assign(f.snapshot, { revision: 2, leadId: 'U3', acceptedLeadId: 'U3' });
  await f.run();
  Object.assign(f.snapshot, { revision: 3, status: 'cancelled' });
  await f.run();
  assert.equal(f.by('conversations.history').length, 0);
  assert.equal(f.by('chat.postMessage').length, 1);
  assert.equal(f.row().status, 'accepted');
});

test('changed membership after a valid permit prevents the write even after restart', async t => {
  const f = await fixture(t);
  f.overrides.claim = reply => {
    f.overrides['conversations.members'] = r => ({ ...r, members: ['U2', 'U3'] });
    return reply;
  };
  await f.run();
  delete f.overrides['conversations.members'];
  await f.restart();
  await f.run();
  assert.equal(f.by('claim').length, 1);
  assert.equal(f.by('conversations.members').length, 2);
  assert.equal(f.by('chat.postMessage').length, 0);
  assert.equal(f.by('conversations.history').length, 0);
  assert.equal(f.by('confirm').length, 0);
  assert.equal(f.row().status, 'accepted');
});
