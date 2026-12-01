import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { formatCronAlert } from '../plugins/rein-cron-alert-format/index.mjs';

const channelId = 'C_FIXTURE_ALERTS';
const historyLink = '[查看运行记录 ↗](https://nori-admin.rein-protocol.org/slack/automations)';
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

test('plugin registers a presentation hook without cancelling delivery', () => {
  let hook;
  plugin.register({ pluginConfig: { channelId }, on: (name, handler) => {
    assert.equal(name, 'message_sending'); hook = handler;
  } });
  assert.deepEqual(Object.keys(hook(event, context)), ['content']);
});
