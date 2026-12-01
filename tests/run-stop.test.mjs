import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRunStop, formatRunStopReply, stopRequestText, ACKNOWLEDGEMENT_LEAD_MS }
  from '../plugins/rein-run-stop/run-stop.mjs';

// Mirrors the native trigger list closely enough for unit tests; the native fixture uses the real one.
const TRIGGERS = new Set(['stop', '停止', 'please stop', 'abort', '/stop']);
const isAbortRequestText = text => TRIGGERS.has(text.toLowerCase().replace(/[.!?！？。]+$/u, ''));

function harness({ active = 'session-1', tasks = [], cancel = async () => ({ cancelled: true }), ...rest } = {}) {
  const calls = { aborted: [], cancelled: [], deferred: [], logs: [] };
  const stop = createRunStop({ isAbortRequestText,
    resolveActiveSessionId: () => active ?? undefined,
    abortRun: sessionId => { calls.aborted.push(sessionId); return true; },
    listTasks: async () => tasks,
    cancelTask: async (key, id) => { calls.cancelled.push(id); return cancel(key, id); },
    defer: (run, ms) => calls.deferred.push({ run, ms }),
    log: observation => calls.logs.push(observation), ...rest });
  return { stop, calls };
}
const slackCtx = { channelId: 'slack', sessionKey: 'agent:main:slack:channel:c1:thread:1.0', senderId: 'UMEMBER01', messageId: '2.0' };

test('Slack mention markup is removed before the native trigger check', () => {
  assert.equal(stopRequestText('<@U0C5G9Y8HLG> stop'), 'stop');
  assert.equal(stopRequestText('<@U0C5G9Y8HLG|nori>   停止  '), '停止');
  assert.equal(stopRequestText('<!here> please stop'), 'please stop');
  assert.equal(stopRequestText(undefined), '');
});

test('participant stop is handled with no model turn and the run abort follows the acknowledgement', async () => {
  const { stop, calls } = harness();
  const result = await stop({ content: '<@UBOT> stop' }, slackCtx);
  assert.deepEqual(result, { handled: true, text: '⚙️ Agent was aborted.' });
  assert.deepEqual(calls.aborted, [], 'abort waits until the acknowledgement is queued');
  assert.equal(calls.deferred.length, 1);
  assert.equal(calls.deferred[0].ms, ACKNOWLEDGEMENT_LEAD_MS);
  calls.deferred[0].run();
  assert.deepEqual(calls.aborted, ['session-1']);
  assert.deepEqual(calls.logs.map(o => o.phase), ['request', 'run']);
  assert.equal(calls.logs[1].aborted, true);
  assert.equal(calls.logs[1].senderId, 'UMEMBER01');
});

test('open background tasks of the conversation are cancelled; terminal ones are left alone', async () => {
  const { stop, calls } = harness({ active: null, tasks: [
    { id: 't-run', status: 'running' }, { id: 't-queued', status: 'queued' },
    { id: 't-done', status: 'succeeded' }, { id: 't-lost', status: 'lost' }] });
  const result = await stop({ content: '停止' }, slackCtx);
  assert.deepEqual(calls.cancelled, ['t-run', 't-queued']);
  assert.equal(calls.deferred.length, 0, 'no active run means nothing to abort');
  assert.equal(result.text, '⚙️ Agent was aborted. Stopped 2 background tasks.');
});

test('incomplete task cancellation is reported so the participant can retry', async () => {
  const { stop } = harness({ tasks: [{ id: 'a', status: 'running' }, { id: 'b', status: 'running' }],
    cancel: async (_key, id) => (id === 'a' ? { cancelled: true } : { cancelled: false }) });
  const result = await stop({ content: 'stop' }, slackCtx);
  assert.equal(result.text, '⚙️ Agent was aborted. Stopped 1 background task. Cancellation was incomplete for 1 background task. Send stop again.');
  const failingList = harness({ active: null, listTasks: async () => { throw new Error('store'); } });
  assert.equal((await failingList.stop({ content: 'stop' }, slackCtx)).text,
    '⚙️ Nothing is running in this thread. Cancellation was incomplete for 1 background task. Send stop again.');
});

test('a stop word with nothing running is still consumed, not answered by the model', async () => {
  const { stop, calls } = harness({ active: null });
  assert.deepEqual(await stop({ content: 'stop' }, slackCtx), { handled: true, text: '⚙️ Nothing is running in this thread.' });
  assert.equal(calls.deferred.length, 0);
});

test('other text, other channels and turns without a sender or session pass through', async () => {
  const { stop, calls } = harness();
  assert.equal(await stop({ content: 'stop the deployment after lunch' }, slackCtx), undefined);
  assert.equal(await stop({ content: 'stop' }, { ...slackCtx, channelId: 'discord' }), undefined);
  assert.equal(await stop({ content: 'stop' }, { ...slackCtx, senderId: undefined }), undefined);
  assert.equal(await stop({ content: 'stop' }, { ...slackCtx, sessionKey: undefined }), undefined);
  assert.deepEqual(calls.deferred, []);
  const discord = harness({ channels: ['slack', 'discord'] });
  assert.equal((await discord.stop({ content: 'stop' }, { ...slackCtx, channelId: 'discord' }))?.handled, true);
});

test('a throwing abort is logged as not aborted instead of escaping the timer', async () => {
  const { stop, calls } = harness({ abortRun: () => { throw new Error('gone'); } });
  await stop({ content: 'stop' }, slackCtx);
  assert.doesNotThrow(() => calls.deferred[0].run());
  assert.equal(calls.logs.at(-1).aborted, false);
});

test('reply wording', () => {
  assert.equal(formatRunStopReply({ activeRun: true, stoppedTasks: 0, failedTasks: 0 }), '⚙️ Agent was aborted.');
  assert.equal(formatRunStopReply({ activeRun: false, stoppedTasks: 1, failedTasks: 0 }), '⚙️ Agent was aborted. Stopped 1 background task.');
});

test('manifest and package declare an opt-in startup plugin with the shipped files', () => {
  const read = path => JSON.parse(readFileSync(new URL(`../plugins/rein-run-stop/${path}`, import.meta.url), 'utf8'));
  const manifest = read('openclaw.plugin.json'), pkg = read('package.json');
  assert.equal(manifest.id, 'rein-run-stop');
  assert.equal(manifest.enabledByDefault, false);
  assert.equal(manifest.activation.onStartup, true);
  assert.deepEqual(pkg.openclaw.extensions, ['./index.ts']);
  assert.deepEqual(pkg.files.sort(), ['index.ts', 'openclaw.plugin.json', 'run-stop.mjs']);
  const entry = readFileSync(new URL('../plugins/rein-run-stop/index.ts', import.meta.url), 'utf8');
  assert.match(entry, /api\.on\('before_dispatch', stop, \{ priority: 1000 \}\)/);
  for (const sdk of ['plugin-entry', 'command-primitives-runtime', 'agent-harness-runtime'])
    assert.match(entry, new RegExp(`from 'openclaw/plugin-sdk/${sdk}'`), `public SDK only: ${sdk}`);
});

test('native dispatch: participant stop aborts an active Slack run; owner keeps native fast abort', { timeout: 120000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'run-stop-'));
  try {
    const home = join(scratch, 'home'), state = join(scratch, 'state');
    for (const dir of [home, state]) mkdirSync(dir, { mode: 0o700 });
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs',
      fileURLToPath(new URL('./fixtures/run-stop-native.ts', import.meta.url))], {
      cwd: fileURLToPath(new URL('../vendor/openclaw', import.meta.url)),
      env: { PATH: process.env.PATH, HOME: home, OPENCLAW_STATE_DIR: state,
        OPENCLAW_CONFIG_PATH: join(state, 'absent.json'), TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 115000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
    assert.match(result.stdout, /PASS: reproduced: participant stop during an active run left it running/);
    assert.match(result.stdout, /PASS: owner stop uses native fast abort/);
    for (const word of ['stop', '停止', 'Stop!', 'please stop'])
      assert.ok(result.stdout.includes(`PASS: participant "${word}" aborted the active run`), word);
    assert.match(result.stdout, /PASS: open background tasks of the same conversation are cancelled/);
    assert.match(result.stdout, /PASS: non-trigger text containing "stop" is left to native dispatch/);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});
