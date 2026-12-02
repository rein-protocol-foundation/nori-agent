import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cronDiagnosisPresentation, inspectCronJobs } from '../plugins/rein-acp/cron-diagnostics.mjs';
import { createTaskLoop } from '../plugins/rein-acp/task-loop.mjs';

test('read-only diagnostic matches the specific operator job, store and failed run after recovery', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cron-diagnosis-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const database = join(dir, 'state.sqlite'), db = new DatabaseSync(database);
  db.exec(`CREATE TABLE cron_jobs(store_key,job_id,name,agent_id,owner_agent_id,job_json,enabled);
    CREATE TABLE cron_run_receipts(store_key,job_id,receipt_id,status,started_at_ms,finished_at_ms,error_text);
    CREATE TABLE task_runs(task_kind,source_id,detail_json);
    INSERT INTO cron_jobs VALUES ('store','i','daily','main',NULL,'{"sessionTarget":"isolated"}',1),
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
  assert.doesNotMatch(JSON.stringify(job), /private/);
});

test('only a current named owner in the configured private channel can inspect cron receipts', async () => {
  const channel = 'CDEVELOP1', senderId = 'UOWNER01';
  const config = { channel: { channelId: 'CTEST001', accountId: 'default', agentId: 'main' },
    additionalChannelIds: [channel], cronDiagnosticsChannelId: channel };
  let reads = 0;
  for (const [chatId, owners, member, succeeds] of [
    [channel, ['slack:' + senderId], true, true], ['CTEST001', ['slack:' + senderId], true, false],
    [channel, ['*'], true, false], [channel, ['slack:' + senderId], false, false],
  ]) {
    const runtime = createTaskLoop({ config, authorize: async () => member, inspectCron: jobs => { reads++; return jobs; } });
    const src = { trigger: 'user', agentId: 'main', accountId: 'default', channel: 'slack', chatId, senderId,
      runId: 'r', sessionId: 's', sessionKey: 'agent:main:slack:channel:' + chatId.toLowerCase() + ':thread:100.01' };
    const args = { action: 'cron_diagnosis', jobs: ['daily'] };
    await runtime.beforeAgentRun({}, src);
    const gate = await runtime.beforeToolCall({ toolName: 'rein_task', params: args }, { ...src, toolCallId: 'call',
      requester: { channel: 'slack', accountId: 'default', senderId } });
    const tool = runtime.toolFactory.create({ ...src, requesterSenderId: senderId, deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:' + chatId }, assertInvocationCurrent() {},
      getRuntimeConfig: () => ({ commands: { ownerAllowFrom: owners }, plugins: { entries: { 'rein-acp': { config } } } }) });
    if (succeeds) {
      const inspected = await tool.execute('call', args);
      assert.equal(inspected.details.status, 'inspected');
      assert.equal(inspected.details.diagnosisRunId, src.runId);
      assert.doesNotMatch(inspected.content[0].text, /diagnosisRunId/);
    }
    else if (!gate?.block) await assert.rejects(tool.execute('call', args));
  }
  assert.equal(reads, 1);
});

test('the selected Slack final carries the inspected receipt after a completion check', () => {
  const job = { name: 'daily', latest: { status: 'error', startedAt: '2026-12-01T15:30:00.008Z' },
    latestFailure: { status: 'error', startedAt: '2026-12-01T15:30:00.008Z', recordedReasons: ['command exited with code 1'] } };
  const receipt = { ok: true, status: 'inspected', diagnosisRunId: 'r', jobs: [job] };
  const dispatched = { role: 'toolResult', toolName: 'dispatch_action', details: {
    tool: { id: 'openclaw:rein-acp:rein_task' }, result: { details: receipt } } };
  const messages = [{ role: 'user' }, dispatched, { role: 'assistant' },
    { role: 'custom', customType: 'openclaw.plan-completion-check' }, { role: 'assistant' }];
  const event = { runId: 'r', supportsFinalPresentation: true, messages, lastAssistantMessage: '查询已完成' };
  const presentation = cronDiagnosisPresentation(event);
  assert.equal(presentation.action, undefined); // Additional work and native revision/stop still run.
  assert.equal(presentation.finalPresentation.blocks.length, 1);
  assert.match(presentation.finalPresentation.blocks[0].text, /daily.*07:30:00 PST.*error.*command exited with code 1/s);
  assert.equal(cronDiagnosisPresentation({ ...event, runId: 'later' }), undefined);
  assert.equal(cronDiagnosisPresentation({ ...event, messages: [...messages, { role: 'user' }] }), undefined);
  assert.equal(cronDiagnosisPresentation({ ...event, supportsFinalPresentation: false }), undefined);
  const direct = { role: 'toolResult', toolName: 'rein_task', details: receipt };
  assert.deepEqual(cronDiagnosisPresentation({ ...event, messages: [messages[0], direct] }), presentation);
  assert.equal(cronDiagnosisPresentation({ ...event, messages: [{ ...direct, toolName: 'other' }] }), undefined);
  assert.equal(cronDiagnosisPresentation({ ...event, messages: [{ ...direct, isError: true }] }), undefined);
  const recovered = { ...job, latest: { status: 'ok', startedAt: '2026-12-02T15:30:00Z' } };
  const multiple = cronDiagnosisPresentation({ ...event, messages: [messages[0], direct, { ...direct, details: {
    ...receipt, jobs: [recovered, { name: 'unknown', status: 'unavailable' }, { name: 'new', latest: null }] } }] });
  assert.equal(multiple.finalPresentation.blocks.length, 3);
  assert.match(multiple.finalPresentation.blocks[0].text, /ok.*最近失败.*command exited with code 1/s);
});
