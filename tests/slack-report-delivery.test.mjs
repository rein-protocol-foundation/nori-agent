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
