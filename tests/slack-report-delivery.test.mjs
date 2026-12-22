import assert from 'node:assert/strict';
import test from 'node:test';
import { createSlackReportTransport } from '../plugins/rein-acp/slack-report-delivery.mjs';

test('post sends native Markdown with one receipt, preserving code, links, and the original thread', async t => {
  const key = 'NORI_TEST_REPORT_BOT_MARKDOWN';
  process.env[key] = 'synthetic';
  t.after(() => { delete process.env[key]; });
  const channel = { workspaceId: 'TTEST', botTokenEnvVar: key };
  const report = { id: 'test-markdown-report', channelId: 'CTEST', thread: '1.0001' };
  const table = '| Check | Result |\n| --- | --- |\n| Build | **Passed** |';
  const text = [
    'Summary.', '', '## Results', '', '1. **Passed** [details](https://example.com/?name=@here&view=all)',
    '2. Prose mentions <@UMEMBER>, <!channel>, <!subteam^STEAM|@ops> and @here.',
    '', '`<@UID>`', '', '```text', '<!everyone>', '```', '', table,
  ];
  const requests = [];
  const transport = createSlackReportTransport(channel, async (url, request) => {
    assert.equal(url, 'https://slack.com/api/chat.postMessage');
    assert.equal(request.headers.authorization, 'Bearer synthetic');
    requests.push(JSON.parse(request.body));
    return Response.json({ ok: true, channel: report.channelId, ts: '2.0002', message: { thread_ts: report.thread } });
  });

  const escapedParagraph = text.join('\n').replace('Summary.\n\n', String.raw`Summary.\n\n`);
  assert.deepEqual(await transport.post({ ...report, text: escapedParagraph }), { ts: '2.0002' });
  assert.deepEqual(requests, [{
    channel: report.channelId,
    thread_ts: report.thread,
    markdown_text: text.join('\n')
      .replace('<@UMEMBER>', '&lt;@UMEMBER>')
      .replace('<!channel>', '&lt;!channel>')
      .replace('<!subteam^STEAM|@ops>', '&lt;!subteam^STEAM|@ops>')
      .replace(table, '**Build**\n• Result: **Passed**'),
    client_msg_id: report.id,
    metadata: { event_type: 'nori_task_report', event_payload: { report_id: report.id } },
    parse: 'none',
    link_names: false,
    unfurl_links: false,
    unfurl_media: false,
  }]);
});

test('an oversized stored report still posts once with readable literal text', async t => {
  const key = 'NORI_TEST_REPORT_BOT_LONG';
  process.env[key] = 'synthetic';
  t.after(() => { delete process.env[key]; });
  const tail = 'more evidence '.repeat(900).trimEnd();
  const requests = [];
  const transport = createSlackReportTransport({ botTokenEnvVar: key }, async (_url, request) => {
    requests.push(JSON.parse(request.body));
    return Response.json({ ok: true, channel: 'CTEST', ts: '2.0002' });
  });
  assert.deepEqual(await transport.post({
    id: 'test-large-report', channelId: 'CTEST',
    text: '## Results\n\n**Passed** [details](https://example.com/?a=1&b=2)\n\n`<!channel>`\n\n' + tail,
  }), { ts: '2.0002' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].markdown_text, undefined);
  assert.equal(requests[0].mrkdwn, false);
  assert.equal(requests[0].parse, 'none');
  assert.equal(requests[0].link_names, false);
  assert.equal(requests[0].text, 'Results\n\nPassed details (https://example.com/?a=1&amp;b=2)\n\n&lt;!channel&gt;\n\n' + tail);
});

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

test('post separates thread rejection, retry, definite refusal and uncertain acknowledgement', async t => {
  const key = 'NORI_TEST_REPORT_BOT_POST';
  process.env[key] = 'synthetic';
  t.after(() => { delete process.env[key]; });
  const channel = { workspaceId: 'TTEST', botTokenEnvVar: key };
  const report = { id: 'r', channelId: 'CTEST', thread: null, text: 'Done.', createdAt: Date.now() };
  const send = (respond, thread = report.thread) =>
    createSlackReportTransport(channel, async () => respond()).post({ ...report, thread });
  assert.deepEqual(await send(() => Response.json({ ok: false, error: 'thread_not_found' }), '1.0001'), { threadRejected: true });
  assert.deepEqual(await send(() => new Response('', { status: 429, headers: { 'retry-after': '15' } })), { retryAfter: 15 });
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

test('artifact lookup requires the actual file ID, bot identity and exact parent thread', async t => {
  const key = 'NORI_TEST_FILE_LOOKUP';
  process.env[key] = 'synthetic';
  t.after(() => { delete process.env[key]; });
  const transport = createSlackReportTransport({ workspaceId: 'T1', botTokenEnvVar: key }, async (url, request) => {
    if (url.endsWith('/auth.test')) return Response.json({ ok: true, team_id: 'T1', user_id: 'U1' });
    assert.equal(request.body.get('ts'), '11.01');
    assert.equal(request.body.get('channel'), 'C1');
    const m = { ts: '12.01', thread_ts: '11.01', user: 'U1', files: [{ id: 'F1' }] };
    return Response.json({ ok: true, messages: [{ ...m, user: 'U2' }, { ...m, thread_ts: '11.02' },
      { ...m, files: [] }, { ...m, ts: '12.02' }] });
  });
  const query = { channelId: 'C1', thread: '11.01', createdAt: 1000 };
  assert.deepEqual(await transport.lookup({ ...query, fileId: 'F1' }), { ts: '12.02' });
  assert.deepEqual(await transport.lookup({ ...query, fileId: 'F2' }), {});
});

test('managed reports and raw file uploads reject synthetic credentials before the first Slack request', async () => {
  const logs = [];
  let requests = 0;
  const transport = createSlackReportTransport({}, async () => { requests++; }, line => logs.push(line));
  const text = 'ghp_' + 'x'.repeat(36);
  assert.deepEqual(await transport.post({ text }), { rejected: 'credential_withheld' });
  await assert.rejects(transport.stageFile({ name: 'notes.txt', buffer: Buffer.from(text) }), /credential_withheld/);
  assert.equal(requests, 0);
  assert.deepEqual(logs, ['rein_credential_event outbound', 'rein_credential_event outbound']);
});
