import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import plugin, { createJobLookup, formatCronAlert } from '../plugins/rein-cron-alert-format/index.mjs';

const channelId = 'C_FIXTURE_ALERTS';
const historyLink = '[查看运行记录 ↗](https://nori-admin.rein-protocol.org/slack/automations)';
const findHint = '打开后在左上角切换到该任务所属的智能体，再在列表中找到上面的任务名。';
const context = { channelId: 'slack' };
const event = {
  to: channelId,
  content: 'Automation "fixture-review" failed 1 times\nCause: command exited with code 23\nRun started: 2026-11-07 06:48 UTC',
};

test('native failure formatting preserves reason and converts UTC across the local date boundary', () => {
  const { content } = formatCronAlert(event, context, channelId);
  assert.match(content, /定时任务失败/);
  assert.match(content, /连续失败 1 次/);
  assert.match(content, /command exited with code 23/);
  assert.match(content, /11\/06.*22:48/);
  assert.ok(content.split('\n').includes(historyLink));
});

test('recovery and test notices retain distinct status and labels', () => {
  const { content } = formatCronAlert({ ...event, to: `channel:${channelId}`,
    content: 'Automation "TEST-fixture" recovered\nThe latest run completed successfully.',
  }, context, channelId);
  assert.match(content, /测试通知 · 已恢复/);
  assert.match(content, /故障已解除/);
  assert.ok(content.split('\n').includes(historyLink));
  assert.doesNotMatch(content, /连续失败/);
});

test('2026.10+ native failure text is formatted: first failure, repeat failures and skips', () => {
  const first = formatCronAlert({ ...event,
    content: 'Automation "fixture-review" failed\nCause: server_error\nThe AI service is having trouble. Wait a moment and run the automation again, or choose another provider.',
  }, context, channelId).content;
  assert.match(first, /定时任务失败/);
  assert.match(first, /连续失败 1 次/);
  assert.match(first, /失败原因/);
  const repeated = formatCronAlert({ ...event,
    content: 'Automation "fixture-review" failed 3 times in a row\nCheck automation history for details.',
  }, context, channelId).content;
  assert.match(repeated, /连续失败 3 次/);
  assert.doesNotMatch(repeated, /in a row/);
  const skipped = formatCronAlert({ ...event,
    content: 'Automation "TEST-fixture" skipped 2 times in a row\nCheck automation history for details.',
  }, context, channelId).content;
  assert.match(skipped, /测试通知 · 已跳过/);
  assert.match(skipped, /连续跳过 2 次/);
  const skipCause = formatCronAlert({ ...event, content: 'Automation "fixture-review" skipped\nCause: overlap' }, context, channelId).content;
  assert.match(skipCause, /跳过原因/);
  assert.doesNotMatch(skipCause, /失败原因/);
  const bare = formatCronAlert({ ...event, content: 'Automation "fixture-review" failed' }, context, channelId).content;
  assert.match(bare, /连续失败 1 次/);
  assert.ok(bare.split('\n').includes(historyLink));
});

test('delivery-failure notices keep native text', () => {
  assert.equal(formatCronAlert({ ...event,
    content: 'Automation "fixture-review" delivery failed\nCheck automation history for details.' }, context, channelId), undefined);
});

test('other destinations, transports and ordinary messages pass through unchanged', () => {
  assert.equal(formatCronAlert(event, { channelId: 'discord' }, channelId), undefined);
  assert.equal(formatCronAlert({ ...event, to: 'C_OTHER' }, context, channelId), undefined);
  assert.equal(formatCronAlert({ ...event, content: 'An ordinary message' }, context, channelId), undefined);
});

test('dynamic task and reason text escape Slack mentions and emphasis', () => {
  const { content } = formatCronAlert({ ...event,
    content: 'Automation "<!channel> *fixture*" failed 2 times\nCause: <@U_FIXTURE> `error`\nRun started: invalid-date',
  }, context, channelId);
  assert.doesNotMatch(content, /<!channel>|<@U_FIXTURE>/);
  assert.match(content, /&lt;!channel&gt;/);
  assert.match(content, /开始时间：invalid-date/);
});

test('unknown jobs keep the list link with a hint for finding the task', () => {
  const lines = formatCronAlert(event, context, channelId).content.split('\n');
  assert.equal(lines[lines.indexOf(historyLink) + 1], findHint);
});

test('a known job links straight to its automation and names its agent', () => {
  const job = { id: 'd41bff78-7c5a-48cc-9fbe-576c59eea960', agentId: 'cmo-nori' };
  const { content } = formatCronAlert(event, context, channelId, name => name === 'fixture-review' ? job : null);
  const lines = content.split('\n');
  assert.ok(lines.includes(`[查看运行记录 ↗](https://nori-admin.rein-protocol.org/slack/automations?job=${job.id})`));
  assert.ok(!lines.includes(findHint));
  assert.match(content, /来源：Cron 调度器 · 智能体 cmo-nori/);
});

test('a native inspection link for this dashboard wins over the lookup', () => {
  const inspect = 'https://nori-admin.rein-protocol.org/slack/automations?job=native&run=cron%3Anative%3A1';
  const { content } = formatCronAlert({ ...event, content: event.content + '\nInspect: ' + inspect }, context, channelId,
    () => ({ id: 'other', agentId: 'main' }));
  assert.ok(content.split('\n').includes(`[查看运行记录 ↗](${inspect})`));
  assert.doesNotMatch(content, /Inspect:/);
  const foreign = formatCronAlert({ ...event, content: event.content + '\nInspect: https://elsewhere.example/automations?job=x' },
    context, channelId, () => ({ id: 'j1', agentId: 'main' })).content;
  assert.match(foreign, /automations\?job=j1\)/);
});

test('job lookup reads the native store read-only and links only unambiguous names', t => {
  const folder = mkdtempSync(join(tmpdir(), 'cron-alert-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const database = join(folder, 'openclaw.sqlite');
  const db = new DatabaseSync(database);
  db.exec(`CREATE TABLE cron_jobs(store_key, job_id, name, agent_id);
    INSERT INTO cron_jobs VALUES ('s', 'j1', 'CMO Nori · discovery', 'cmo-nori');
    INSERT INTO cron_jobs VALUES ('s', 'j2', 'dup', 'main'), ('s', 'j3', 'dup', 'main');`);
  db.close();
  const find = createJobLookup(database);
  assert.deepEqual(find('CMO Nori · discovery'), { id: 'j1', agentId: 'cmo-nori' });
  assert.equal(find('dup'), null);
  assert.equal(find('missing'), null);
  assert.equal(createJobLookup(join(folder, 'absent.sqlite'))('CMO Nori · discovery'), null);
});

test('plugin registers a presentation hook without cancelling delivery', t => {
  const folder = mkdtempSync(join(tmpdir(), 'cron-alert-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'state'));
  const db = new DatabaseSync(join(folder, 'state', 'openclaw.sqlite'));
  db.exec(`CREATE TABLE cron_jobs(store_key, job_id, name, agent_id);
    INSERT INTO cron_jobs VALUES ('s', 'j1', 'fixture-review', 'main');`);
  db.close();
  let hook;
  plugin.register({ pluginConfig: { channelId }, runtime: { state: { resolveStateDir: () => folder } },
    on: (name, handler) => { assert.equal(name, 'message_sending'); hook = handler; } });
  const result = hook(event, context);
  assert.deepEqual(Object.keys(result), ['content']);
  assert.match(result.content, /automations\?job=j1\)/);
});

test('native alert projects a safe reason only for the matching failed run', t => {
  const folder = mkdtempSync(join(tmpdir(), 'cron-reason-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const database = join(folder, 'openclaw.sqlite');
  const db = new DatabaseSync(database);
  db.exec('CREATE TABLE cron_jobs(job_id, name, agent_id, state_json)');
  db.prepare('INSERT INTO cron_jobs VALUES (?,?,?,?)').run('j', 'fixture-review', 'main', JSON.stringify({
    lastRunAtMs: Date.parse('2026-11-07T06:48:00.008Z'), lastRunStatus: 'error',
    lastDiagnosticSummary: 'private-data <!channel> Lark requires im:resource:upload',
  }));
  db.close();
  const format = content => formatCronAlert({ ...event, content }, context, channelId, createJobLookup(database)).content;
  const matched = format(event.content.replace('2026-11-07 06:48 UTC', '2026-11-06 22:48 PST'));
  assert.match(matched, /im:resource:upload/);
  assert.match(matched, /run=cron%3Aj%3A/);
  assert.doesNotMatch(matched, /private-data|<!channel>/);
  assert.doesNotMatch(format(event.content.replace('06:48', '06:49')), /im:resource:upload/);
  assert.doesNotMatch(format(event.content.replace('failed', 'skipped')), /im:resource:upload/);
});
