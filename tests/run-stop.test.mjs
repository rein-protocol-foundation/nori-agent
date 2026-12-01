import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRunStop, formatRunStopReply, stopRequestText, ABORT_FALLBACK_MS }
  from '../plugins/rein-run-stop/run-stop.mjs';

// Mirrors the native trigger list closely enough for unit tests; the native fixture uses the real one.
const TRIGGERS = new Set(['stop', '停止', 'please stop', 'abort', '/stop']);
const isAbortRequestText = text => TRIGGERS.has(text.toLowerCase().replace(/[.!?！？。]+$/u, ''));

function harness({ active = 'session-1', tasks = [], cancel = async () => ({ cancelled: true }), ...rest } = {}) {
  const calls = { aborted: [], cancelled: [], deferred: [], logs: [] };
  const state = { active };
  const stop = createRunStop({ isAbortRequestText,
    resolveActiveSessionId: () => state.active ?? undefined,
    abortRun: sessionId => { calls.aborted.push(sessionId); return true; },
    listTasks: async () => tasks,
    cancelTask: async (key, id) => { calls.cancelled.push(id); return cancel(key, id); },
    defer: (run, ms) => calls.deferred.push({ run, ms }),
    log: observation => calls.logs.push(observation), ...rest });
  return { stop, calls, state };
}
const slackCtx = { channelId: 'slack', sessionKey: 'agent:main:slack:channel:c1:thread:1.0', senderId: 'UMEMBER01', messageId: '2.0' };
const stopEvent = content => ({ content, isGroup: true });

test('Slack mention markup is removed before the native trigger check', () => {
  assert.equal(stopRequestText('<@U0C5G9Y8HLG> stop'), 'stop');
  assert.equal(stopRequestText('<@U0C5G9Y8HLG|nori>   停止  '), '停止');
  assert.equal(stopRequestText('<!here> please stop'), 'please stop');
  assert.equal(stopRequestText(undefined), '');
});

test('participant stop is handled without a model turn; the abort waits for the acknowledgement', async () => {
  const { stop, calls } = harness();
  const result = await stop.beforeDispatch(stopEvent('<@UBOT> stop'), slackCtx);
  assert.deepEqual(result, { handled: true, text: '⚙️ Stopping the current run.' });
  assert.deepEqual(calls.aborted, [], 'no abort before the acknowledgement is queued');
  assert.equal(calls.deferred.length, 1);
  assert.equal(calls.deferred[0].ms, ABORT_FALLBACK_MS);
  // The sent acknowledgement for the same session triggers the abort; the fallback is then a no-op.
  stop.messageSent({ content: 'other reply' }, { sessionKey: slackCtx.sessionKey });
  stop.messageSent({ content: result.text }, { sessionKey: 'agent:main:slack:channel:c1:thread:9.0' });
  assert.deepEqual(calls.aborted, []);
  stop.messageSent({ content: result.text }, { sessionKey: slackCtx.sessionKey });
  assert.deepEqual(calls.aborted, ['session-1']);
  calls.deferred[0].run();
  assert.deepEqual(calls.aborted, ['session-1'], 'each stop aborts once');
  const run = calls.logs.find(o => o.phase === 'run');
  assert.equal(run.trigger, 'acknowledged');
  assert.equal(run.aborted, true);
  assert.equal(run.senderId, 'UMEMBER01');
});

test('the fallback aborts when no acknowledgement is observed, and skips a run that already ended', async () => {
  const first = harness();
  await first.stop.beforeDispatch(stopEvent('stop'), slackCtx);
  first.calls.deferred[0].run();
  assert.deepEqual(first.calls.aborted, ['session-1']);
  assert.equal(first.calls.logs.find(o => o.phase === 'run').trigger, 'fallback');
  const ended = harness();
  await ended.stop.beforeDispatch(stopEvent('stop'), slackCtx);
  ended.state.active = null;
  ended.calls.deferred[0].run();
  assert.deepEqual(ended.calls.aborted, []);
  assert.equal(ended.calls.logs.find(o => o.phase === 'run').activeRun, false);
});

test('the abort is armed only after slow task reads finish', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { stop, calls } = harness({ listTasks: async () => { await gate; return []; } });
  const pending = stop.beforeDispatch(stopEvent('stop'), slackCtx);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.deferred.length, 0, 'no timer while the hook is still working');
  release();
  await pending;
  assert.equal(calls.deferred.length, 1);
});

test('open child agent tasks of the conversation are cancelled; terminal, cron and CLI tasks are not', async () => {
  const { stop, calls } = harness({ active: null, tasks: [
    { id: 't-run', status: 'running', runtime: 'subagent' }, { id: 't-acp', status: 'queued', runtime: 'acp' },
    { id: 't-cron', status: 'running', runtime: 'cron' }, { id: 't-cli', status: 'running', runtime: 'cli' },
    { id: 't-done', status: 'succeeded', runtime: 'subagent' }, { id: 't-lost', status: 'lost', runtime: 'acp' }] });
  const result = await stop.beforeDispatch(stopEvent('停止'), slackCtx);
  assert.deepEqual(calls.cancelled, ['t-run', 't-acp']);
  assert.equal(calls.deferred.length, 0, 'no active run means nothing to abort');
  assert.equal(result.text, '⚙️ Nothing was running in this thread. Stopped 2 background tasks.');
});

test('incomplete task cancellation is reported so the participant can retry', async () => {
  const { stop } = harness({ tasks: [{ id: 'a', status: 'running' }, { id: 'b', status: 'running' }],
    cancel: async (_key, id) => (id === 'a' ? { cancelled: true } : { cancelled: false }) });
  const result = await stop.beforeDispatch(stopEvent('stop'), slackCtx);
  assert.equal(result.text, '⚙️ Stopping the current run. Stopped 1 background task. Cancellation was incomplete for 1 background task. Send stop again.');
  const failingList = harness({ active: null, listTasks: async () => { throw new Error('store'); } });
  assert.equal((await failingList.stop.beforeDispatch(stopEvent('stop'), slackCtx)).text,
    '⚙️ Nothing is running in this thread. Cancellation was incomplete for 1 background task. Send stop again.');
});

test('a stop word with nothing running is still consumed, not answered by the model', async () => {
  const { stop, calls } = harness({ active: null });
  assert.deepEqual(await stop.beforeDispatch(stopEvent('stop'), slackCtx), { handled: true, text: '⚙️ Nothing is running in this thread.' });
  assert.equal(calls.deferred.length, 0);
});

test('DMs, other text, other channels and turns without a sender or session pass through', async () => {
  const { stop, calls } = harness();
  assert.equal(await stop.beforeDispatch({ content: 'stop', isGroup: false }, slackCtx), undefined, 'a DM may share the main session');
  assert.equal(await stop.beforeDispatch({ content: 'stop' }, slackCtx), undefined);
  assert.equal(await stop.beforeDispatch(stopEvent('stop the deployment after lunch'), slackCtx), undefined);
  assert.equal(await stop.beforeDispatch(stopEvent('stop'), { ...slackCtx, channelId: 'discord' }), undefined);
  assert.equal(await stop.beforeDispatch(stopEvent('stop'), { ...slackCtx, senderId: undefined }), undefined);
  assert.equal(await stop.beforeDispatch(stopEvent('stop'), { ...slackCtx, sessionKey: undefined }), undefined);
  assert.deepEqual(calls.deferred, []);
  assert.deepEqual(calls.cancelled, []);
  const discord = harness({ channels: ['slack', 'discord'] });
  assert.equal((await discord.stop.beforeDispatch(stopEvent('stop'), { ...slackCtx, channelId: 'discord' }))?.handled, true);
});

test('a throwing abort is logged as not aborted instead of escaping the timer', async () => {
  const { stop, calls } = harness({ abortRun: () => { throw new Error('gone'); } });
  await stop.beforeDispatch(stopEvent('stop'), slackCtx);
  assert.doesNotThrow(() => calls.deferred[0].run());
  assert.equal(calls.logs.find(o => o.phase === 'run').aborted, false);
});

test('reply wording', () => {
  assert.equal(formatRunStopReply({ activeRun: true, stoppedTasks: 0, failedTasks: 0 }), '⚙️ Stopping the current run.');
  assert.equal(formatRunStopReply({ activeRun: true, stoppedTasks: 1, failedTasks: 0 }), '⚙️ Stopping the current run. Stopped 1 background task.');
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
  assert.match(entry, /api\.on\('before_dispatch', stop\.beforeDispatch, \{ priority: 1000 \}\)/);
  assert.match(entry, /api\.on\('message_sent', stop\.messageSent\)/);
  for (const sdk of ['plugin-entry', 'command-primitives-runtime', 'agent-harness-runtime'])
    assert.match(entry, new RegExp(`from 'openclaw/plugin-sdk/${sdk}'`), `public SDK only: ${sdk}`);
});

test('native dispatch: participant stop aborts an active Slack run; owner keeps native fast abort', { timeout: 180000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'run-stop-'));
  try {
    const home = join(scratch, 'home'), state = join(scratch, 'state');
    for (const dir of [home, state]) mkdirSync(dir, { mode: 0o700 });
    const result = spawnSync(process.execPath, ['--import', './scripts/tsx.mjs',
      fileURLToPath(new URL('./fixtures/run-stop-native.ts', import.meta.url))], {
      cwd: fileURLToPath(new URL('../vendor/openclaw', import.meta.url)),
      env: { PATH: process.env.PATH, HOME: home, OPENCLAW_STATE_DIR: state,
        OPENCLAW_CONFIG_PATH: join(state, 'absent.json'), TSX_DISABLE_CACHE: '1' },
      encoding: 'utf8', timeout: 170000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ''}`);
    assert.match(result.stdout, /PASS: reproduced: participant stop during an active run left it running/);
    assert.match(result.stdout, /PASS: owner stop uses native fast abort/);
    for (const word of ['stop', '停止', 'Stop!', 'please stop'])
      assert.ok(result.stdout.includes(`PASS: participant "${word}" aborted the active run`), word);
    assert.match(result.stdout, /PASS: open child agent tasks of the same conversation are cancelled after a slow read; the acknowledgement still arrives/);
    assert.match(result.stdout, /PASS: a participant DM stop is declined by the plugin/);
    assert.match(result.stdout, /PASS: non-trigger text containing "stop" is left to native dispatch/);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});
