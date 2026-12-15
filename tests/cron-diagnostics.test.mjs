import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCronDiagnosisReplies, inspectCronJobs } from '../plugins/rein-acp/cron-diagnostics.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';

test('read-only diagnostic matches the specific operator job, store and failed run after recovery', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cron-diagnosis-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const database = join(dir, 'state.sqlite'), db = new DatabaseSync(database);
  db.exec(`CREATE TABLE cron_jobs(store_key,job_id,name,agent_id,owner_agent_id,job_json,enabled);
    CREATE TABLE cron_run_receipts(store_key,job_id,receipt_id,status,started_at_ms,finished_at_ms,error_text);
    CREATE TABLE task_runs(task_kind,source_id,detail_json);
    INSERT INTO cron_jobs VALUES ('store','i','daily','main',NULL,'{"sessionTarget":"isolated","payload":{"kind":"command","argv":["python","receipt.py","--token","SECRET"],"env":{"PRIVATE":"hidden"}}}',1),
      ('store','p','other','main',NULL,'{"owner":{"accountId":"a"},"sessionTarget":"isolated"}',1);
    INSERT INTO cron_run_receipts VALUES ('store','i','a','error',101,102,'command exited with code 1'),
      ('store','i','b','ok',110,120,NULL), ('other','i','z','error',120,130,'timeout');
    INSERT INTO task_runs VALUES ('automation_run','i','{"storeKey":"store","runAtMs":101,"diagnostics":{"entries":[{"severity":"error","message":"private unexpected EOF"}]}}'),
      ('automation_run','i','{"storeKey":"other","runAtMs":101,"error":"permission denied"}');`);
  db.close();
  const [job, hidden] = inspectCronJobs({ database, store: 'store', agentId: 'main' }, ['daily','other']);
  assert.equal(job.latest.status, 'ok');
  assert.deepEqual(job.latestFailure.recordedReasons, ['command exited with code 1','model or upstream connection ended mid-response']);
  assert.deepEqual(hidden, { name: 'other', status: 'unavailable' });
  assert.doesNotMatch(JSON.stringify(job), /private|receipt.py|SECRET/);
  const [detail, other] = inspectCronJobs({ database, store: 'store', agentId: 'main' }, ['daily', 'other'],
    text => text.replace('SECRET', '***').replace('code 1', 'redacted'));
  assert.equal(detail.implementation.instruction, 'python receipt.py --token ***');
  assert.deepEqual(detail.recentRuns.map(run => run.status), ['ok', 'error']);
  assert.equal(detail.recentRuns[1].error, 'command exited with redacted');
  assert.doesNotMatch(JSON.stringify(detail), /private|SECRET|hidden/);
  assert.deepEqual(other, hidden);
});

test('all current members of the configured private channel can inspect operator jobs and receipts', async () => {
  const channel = 'CDEVELOP1', senderId = 'UOWNER01';
  const config = { channel: { channelId: 'CTEST001', accountId: 'default', agentId: 'main' },
    additionalChannelIds: [channel], cronDiagnosticsChannelId: channel };
  let reads = 0;
  for (const action of ['cron_diagnosis', 'cron_inspect']) for (const [chatId, owners, member, succeeds, enabled = true] of [
    [channel, ['slack:' + senderId], true, true], ['CTEST001', ['slack:' + senderId], true, false],
    [channel, [], true, true], [channel, [], true, false, false], [channel, ['slack:' + senderId], false, false],
  ]) {
    const cronReplies = createCronDiagnosisReplies();
    const runtime = createTaskLoop({ config, cronReplies, authorize: async () => member, inspectCron: (jobs, detailed) => { assert.equal(detailed, action === 'cron_inspect'); reads++; return jobs.map(name => ({ name, latest: null })); } });
    const src = { trigger: 'user', agentId: 'main', accountId: 'default', channel: 'slack', chatId, senderId,
      runId: 'r', sessionId: 's', sessionKey: 'agent:main:slack:channel:' + chatId.toLowerCase() + ':thread:100.01' };
    const args = { action, jobs: ['daily'] };
    await runtime.beforeAgentRun({}, src);
    const gate = await runtime.beforeToolCall({ toolName: 'rein_task', params: args }, { ...src, toolCallId: 'call',
      requester: { channel: 'slack', accountId: 'default', senderId } });
    const tool = runtime.toolFactory.create({ ...src, requesterSenderId: senderId, deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:' + chatId }, assertInvocationCurrent() {},
      getRuntimeConfig: () => ({ commands: { ownerAllowFrom: owners }, plugins: { entries: { 'rein-acp': { config: enabled ? config : {} } } } }) });
    if (succeeds) {
      const inspected = await tool.execute('call', args);
      assert.equal(inspected.details.status, 'inspected');
      runtime.agentEnd({}, src);
      const final = cronReplies.replyPayloadSending({ runId: src.runId, kind: 'final', payload: { text: '查询已完成' } },
        { ...src, channelId: 'slack' });
      if (action === 'cron_inspect') assert.equal(final, undefined);
      else assert.match(final.payload.text, /daily · 尚无已完成的运行记录/);
    }
    else if (!gate?.block) await assert.rejects(tool.execute('call', args));
  }
  assert.equal(reads, 4);
});

test('the ordinary final Slack message retains authorized receipts across completion checks', () => {
  let now = 1000;
  const replies = createCronDiagnosisReplies({ clock: () => now });
  const source = { runId: 'r', sessionKey: 'thread', senderId: 'owner', accountId: 'default' };
  const job = { name: 'daily', latest: { status: 'error', startedAt: '2026-12-01T15:30:00.008Z' },
    latestFailure: { startedAt: '2026-12-01T15:30:00.008Z', recordedReasons: ['command exited with code 1'] } };
  replies.record(source, [job]);
  const event = { kind: 'final', runId: 'r', payload: { text: '查询已完成', mediaUrl: 'fixture.png' } };
  const ctx = { ...source, channelId: 'slack' };
  const result = replies.replyPayloadSending(event, ctx);
  assert.match(result.payload.text, /daily.*07:30:00 PST.*error.*command exited with code 1.*查询已完成/s);
  assert.equal(result.payload.mediaUrl, event.payload.mediaUrl);
  assert.equal(replies.replyPayloadSending({ ...event, ...result }, ctx), undefined);
  for (const mismatch of [{ sessionKey: 'other' }, { senderId: 'other' }, { accountId: 'other' }, { channelId: 'discord' }])
    assert.equal(replies.replyPayloadSending(event, { ...ctx, ...mismatch }), undefined);
  assert.equal(replies.replyPayloadSending({ ...event, runId: 'later' }, ctx), undefined);
  assert.equal(replies.replyPayloadSending({ ...event, kind: 'block' }, ctx), undefined);
  assert.equal(replies.replyPayloadSending({ ...event, payload: { text: 'NO_REPLY' } }, ctx), undefined);
  replies.record(source, [{ ...job, latest: { status: 'ok', startedAt: '2026-12-02T15:30:00Z' } },
    { name: 'other', status: 'unavailable' }]);
  assert.match(replies.replyPayloadSending(event, ctx).payload.text, /状态 ok.*最近失败.*command exited with code 1.*other/s);
  replies.agentEnd({ messages: [{ role: 'user', __openclaw: { transport: { messageId: 'm' } } },
    { role: 'toolResult', toolName: 'rein_task', __openclaw: { runId: 'r' }, details: { status: 'inspected' } }] }, source);
  const withoutRun = { ...event, runId: undefined }, original = { ...ctx, runId: undefined, messageId: 'm' };
  assert.match(replies.replyPayloadSending(withoutRun, original).payload.text, /开始时间/);
  assert.equal(replies.replyPayloadSending(withoutRun, { ...original, messageId: 'later' }), undefined);
  assert.equal(replies.replyPayloadSending(withoutRun, { ...original, senderId: 'other' }), undefined);
  now += 3_600_000;
  assert.equal(replies.replyPayloadSending(event, ctx), undefined);
});
