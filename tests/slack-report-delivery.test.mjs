import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlackReportTransport } from '../plugins/rein-acp/slack-report-delivery.mjs';

test('receipt recovery pages the original thread and verifies bot, report ID and thread together', async t => {
  const key = 'NORI_TEST_REPORT_BOT';
  process.env[key] = 'synthetic';
  t.after(() => { delete process.env[key]; });
  const channel = { workspaceId: 'TTEST', botTokenEnvVar: key };
  const report = { id: 'test-report-id', channelId: 'CTEST', thread: '1.0001', createdAt: Date.now() };
  const msg = { user: 'UBOT', ts: '2.0002', thread_ts: report.thread,
    metadata: { event_type: 'nori_task_report', event_payload: { report_id: report.id } } };
  const cursors = [];
  let workspace = 'TTEST';
  const transport = createSlackReportTransport(channel, async (url, request) => {
    if (url.endsWith('/auth.test')) return Response.json({ ok: true, team_id: workspace, user_id: 'UBOT' });
    assert.ok(url.endsWith('/conversations.replies'));
    const body = Object.fromEntries(request.body);
    assert.equal(body.channel, report.channelId);
    assert.equal(body.ts, report.thread);
    cursors.push(body.cursor);
    if (body.cursor) return Response.json({ ok: true, messages: [msg] });
    return Response.json({ ok: true, messages: [{ ...msg, user: 'UOTHER' }, { ...msg, thread_ts: '3.0003' }],
      has_more: true, response_metadata: { next_cursor: 'next' } });
  });
  assert.deepEqual(await transport.lookup(report), { ts: msg.ts });
  assert.deepEqual(cursors, [undefined, 'next']);
  workspace = 'TOTHER';
  await assert.rejects(transport.lookup(report), /identity_unconfirmed/);
  assert.equal(cursors.length, 2);
});

test('post separates definite refusals, unsent requests and uncertain acknowledgements', async t => {
  const key = 'NORI_TEST_REPORT_BOT_POST';
  process.env[key] = 'synthetic';
  t.after(() => { delete process.env[key]; });
  const channel = { workspaceId: 'TTEST', botTokenEnvVar: key };
  const report = { id: 'r', channelId: 'CTEST', thread: null, text: 'Done.', createdAt: Date.now() };
  const send = respond => createSlackReportTransport(channel, async () => respond()).post(report);
  assert.deepEqual(await send(() => Response.json({ ok: false, error: 'restricted_action' })), { rejected: 'restricted_action' });
  assert.deepEqual(await send(() => Response.json({ ok: false, error: 'msg_too_long' })), { rejected: 'msg_too_long' });
  assert.deepEqual(await send(() => new Response('', { status: 403 })), { rejected: 'slack_http_403' });
  assert.deepEqual(await send(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); }), { retryAfter: 60 });
  await assert.rejects(send(() => Response.json({ ok: false, error: 'internal_error' })), /unconfirmed/);
  await assert.rejects(send(() => new Response('', { status: 503 })), /slack_http_503/);
  await assert.rejects(send(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }), /fetch failed/);
  delete process.env[key];
  assert.deepEqual(await send(() => { throw Error('must not be called'); }), { retryAfter: 60 });
});
