// Native dispatch proof for stop words from admitted Slack participants. Synthetic facts; no network or model calls.
import assert from 'node:assert/strict';
import { buildChannelInboundEventContext } from '../../vendor/openclaw/src/plugin-sdk/channel-inbound.js';
import { createPluginRecord, createPluginRegistry, createPluginRuntimeMock,
  disposePluginRegistryInstances, initializeGlobalHookRunner, resetPluginRuntimeStateForTest,
  setActivePluginRegistry } from '../../vendor/openclaw/src/plugin-sdk/plugin-test-runtime.js';
import { withPluginRuntimeRegistryScope } from '../../vendor/openclaw/src/plugins/runtime/gateway-request-scope.js';
import { createOpenClawTestState } from '../../vendor/openclaw/src/test-utils/openclaw-test-state.js';
import { dispatchReplyFromConfig } from '../../vendor/openclaw/src/auto-reply/reply/dispatch-from-config.js';
import { withFullRuntimeReplyConfig } from '../../vendor/openclaw/src/auto-reply/reply/get-reply-fast-path.js';
import { createReplyDispatcher } from '../../vendor/openclaw/src/auto-reply/reply/reply-dispatcher.js';
import { isAbortRequestText } from '../../vendor/openclaw/src/plugin-sdk/command-primitives-runtime.js';
import { abortAgentHarnessRun, resolveActiveEmbeddedRunSessionId } from '../../vendor/openclaw/src/plugin-sdk/agent-harness-runtime.js';
import { slackBroadcast } from '../../plugins/rein-router/group-broadcasts.mjs';
import { createRunStop } from '../../plugins/rein-run-stop/run-stop.mjs';
import { existsSync } from 'node:fs';

// The reply-operation factory moved to the session controller in OpenClaw v2026.11; support both pins.
const legacyRegistry = new URL('../../vendor/openclaw/src/auto-reply/reply/reply-run-registry.ts', import.meta.url);
const { createReplyOperation } = existsSync(legacyRegistry)
  ? await import('../../vendor/openclaw/src/auto-reply/reply/reply-run-registry.js')
  : await import('../../vendor/openclaw/src/sessions/session-controller.js');

const OWNER = 'UOWNER01', MEMBER = 'UMEMBER01', BOT = 'UBOTFIX01';
const state = await createOpenClawTestState({ label: 'run-stop', env: { OPENCLAW_TEST_FAST: '0' } });
const registry = createPluginRegistry({ logger: { info() {}, warn() {}, error() {}, debug() {} },
  runtime: createPluginRuntimeMock(), activateGlobalSideEffects: false });
const pending: Array<() => void> = [];
let passed = false;
const settle = <T>(promise: Promise<T>, ms: number) => Promise.race([
  promise.then(value => ({ settled: true as const, value })),
  new Promise<{ settled: false }>(resolve => setTimeout(() => resolve({ settled: false }), ms)),
]);
try {
  // Mirrors production: text commands enabled, only the owner is command-authorized.
  const cfg = withFullRuntimeReplyConfig({ channels: { slack: { botToken: 'xoxb-synthetic-stop' } },
    commands: { text: true, allowFrom: { slack: [OWNER] }, ownerAllowFrom: [`slack:${OWNER}`] },
    agents: { defaults: { workspace: state.workspaceDir, skipBootstrap: true, model: { primary: 'mock-openai/synthetic' },
      models: { 'mock-openai/synthetic': { agentRuntime: { id: 'openclaw' } } } } },
    plugins: { enabled: true, allow: ['run-stop-proof'], entries: { 'run-stop-proof': { enabled: true } } } });
  await state.writeConfig(cfg);
  const plugin = createPluginRecord({ id: 'run-stop-proof', origin: 'bundled',
    source: state.path('run-stop-proof/index.ts'), status: 'loaded' });
  const api = registry.createApi(plugin, { config: cfg });
  registry.registry.plugins.push(plugin);
  let enabled = false, hookCalls = 0;
  const cancelled: string[] = [];
  const observations: Record<string, unknown>[] = [];
  const stop = createRunStop({ isAbortRequestText: text => isAbortRequestText(text),
    resolveActiveSessionId: key => resolveActiveEmbeddedRunSessionId(key),
    abortRun: sessionId => abortAgentHarnessRun(sessionId),
    // The task thread answers slowly, like the shared state worker, to prove the abort waits for the hook.
    listTasks: async key => key.endsWith(':thread:1000.000')
      ? (await new Promise(resolve => setTimeout(resolve, 600)), [{ id: 'task-running', status: 'running', runtime: 'subagent' },
        { id: 'task-done', status: 'succeeded', runtime: 'subagent' }, { id: 'task-cron', status: 'running', runtime: 'cron' }])
      : [],
    cancelTask: async (_key, taskId) => { cancelled.push(taskId); return { cancelled: true }; },
    log: observation => observations.push(observation) });
  api.on('before_dispatch', slackBroadcast, { priority: 1100 });
  api.on('before_dispatch', async (event, ctx) => { hookCalls++; return enabled ? stop.beforeDispatch(event, ctx) : undefined; },
    { priority: 1000 });
  setActivePluginRegistry(registry.registry);
  initializeGlobalHookRunner(registry.registry);

  let thread = 0;
  async function stopDuringActiveRun(params: { sender: string; text: string; active?: boolean; direct?: boolean; waitMs?: number; expectAbort?: boolean }) {
    thread++;
    const threadTs = `${1000 + thread}.000`;
    const sessionKey = params.direct ? `agent:main:slack:direct:${params.sender.toLowerCase()}:${thread}`
      : `agent:main:slack:channel:cfixture1:thread:${threadTs}`;
    const active = createReplyOperation({ sessionKey, sessionId: `active-${thread}`, resetTriggered: false });
    active.setPhase('running');
    if (params.active === false) active.complete();
    const caller = new AbortController();
    const finals: string[] = [];
    let workers = 0;
    const ctx = buildChannelInboundEventContext({ channel: 'slack', accountId: 'default',
      messageId: `${1000 + thread}.500`, from: params.direct ? `slack:${params.sender}` : 'slack:channel:CFIXTURE1',
      sender: { id: params.sender },
      conversation: params.direct ? { kind: 'direct', id: 'DFIXTURE1', nativeChannelId: 'DFIXTURE1', spaceId: 'TFIXTURE1' }
        : { kind: 'channel', id: 'CFIXTURE1', nativeChannelId: 'CFIXTURE1', spaceId: 'TFIXTURE1', threadId: threadTs,
          label: '#fixture' },
      route: { agentId: 'main', accountId: 'default', routeSessionKey: sessionKey },
      reply: { to: 'channel:CFIXTURE1', nativeChannelId: 'CFIXTURE1', messageThreadId: threadTs },
      // Slack prepare strips the bot mention into commandBody; rawBody keeps it.
      message: { rawBody: `<@${BOT}> ${params.text}`, commandBody: params.text },
      access: { mentions: { canDetectMention: true, wasMentioned: true, requireMention: true } } });
    const dispatcher = createReplyDispatcher({ deliver: async payload => { finals.push(String(payload.text ?? '')); } });
    const started = Date.now();
    const hooksBefore = hookCalls;
    let abortedAfterMs: number | undefined;
    const abortedSignal = new Promise<void>(resolve => {
      if (active.abortSignal.aborted) { abortedAfterMs = 0; resolve(); return; }
      active.abortSignal.addEventListener('abort', () => { abortedAfterMs = Date.now() - started; resolve(); }, { once: true });
    });
    const dispatch = withPluginRuntimeRegistryScope(registry.registry, () => dispatchReplyFromConfig({
      ctx, cfg, dispatcher, replyOptions: { abortSignal: caller.signal },
      replyResolver: async () => { workers++; return { text: 'model answered the stop message' }; } }));
    let outcome: { settled: boolean };
    if (params.expectAbort === false) {
      // A negative case only needs to reach the hook stage while the run is active, then show no abort.
      // Waiting the full positive window here would only add idle time that starves parallel suites.
      const reached = (async () => { while (hookCalls === hooksBefore) await new Promise(r => setTimeout(r, 25)); })();
      await settle(Promise.race([reached, dispatch]), 20000);
      outcome = await settle(dispatch, 1500);
      await settle(abortedSignal, 1);
    } else {
      outcome = await settle(dispatch, params.waitMs ?? 5000);
      if (params.active !== false) await settle(abortedSignal, 3000);
    }
    const release = () => { caller.abort(); active.complete(); };
    if (outcome.settled) { release(); dispatcher.markComplete(); await dispatcher.waitForIdle(); }
    else pending.push(release);
    return { sessionKey, settled: outcome.settled, aborted: active.abortSignal.aborted, abortedAfterMs, finals,
      workers, dispatch, release };
  }

  // Warm native session lifecycle so timings below measure dispatch, not first-use setup.
  const warm = await stopDuringActiveRun({ sender: MEMBER, text: 'hello', active: false, waitMs: 60000 });
  assert.equal(warm.settled, true);

  // 1. Reproduce #309: an admitted, non-command participant's "stop" does not abort.
  const hooksBeforeBaseline = hookCalls;
  const before = await stopDuringActiveRun({ sender: MEMBER, text: 'stop', expectAbort: false });
  assert.equal(before.aborted, false, 'native fast abort rejects a sender outside commands.allowFrom');
  assert.equal(hookCalls, hooksBeforeBaseline + 1, 'the stop reached before_dispatch during the active run, with nothing to handle it');
  assert.equal(before.finals.includes('⚙️ Agent was aborted.'), false);
  before.release();
  await before.dispatch.catch(() => undefined);
  console.log(`PASS: reproduced: participant stop during an active run left it running (dispatch settled=${before.settled}, worker calls=${before.workers})`);

  // 2. The owner keeps the native path; the plugin hook is never consulted.
  enabled = true;
  const hooksBeforeOwner = hookCalls;
  const owner = await stopDuringActiveRun({ sender: OWNER, text: 'stop' });
  assert.equal(owner.aborted, true, 'native fast abort stops the owner run');
  assert.equal(owner.workers, 0);
  assert.equal(hookCalls, hooksBeforeOwner, 'command-authorized stop never reaches before_dispatch');
  console.log(`PASS: owner stop uses native fast abort (${owner.abortedAfterMs} ms) without the plugin hook.`);

  // 3. With the plugin, participant stop words abort the run promptly, with no model turn.
  for (const text of ['stop', '停止', 'Stop!', 'please stop']) {
    const after = await stopDuringActiveRun({ sender: MEMBER, text });
    assert.equal(after.settled, true, `${text}: dispatch completes without waiting for the active run`);
    assert.equal(after.aborted, true, `${text}: active run aborted`);
    assert.ok((after.abortedAfterMs ?? Infinity) < 2500, `${text}: aborted within seconds`);
    assert.equal(after.workers, 0, `${text}: no model turn answers the stop message`);
    assert.deepEqual(after.finals, ['⚙️ Stopping the current run.'], `${text}: acknowledgement delivered before the abort`);
    console.log(`PASS: participant "${text}" aborted the active run in ${after.abortedAfterMs} ms with no worker call.`);
  }
  assert.deepEqual(observations.filter(o => o.phase === 'run').map(o => o.aborted), [true, true, true, true]);
  assert.ok(observations.every(o => o.senderId === MEMBER));

  // 4. Child agent tasks of the stopped conversation are cancelled; terminal and cron ones are untouched.
  //    Their read takes 600 ms, longer than any delay before the abort used to be.
  thread = -1; // next thread is 1000.000, which owns the synthetic tasks
  observations.length = 0;
  const withTasks = await stopDuringActiveRun({ sender: MEMBER, text: 'stop' });
  assert.equal(withTasks.aborted, true);
  assert.deepEqual(cancelled, ['task-running']);
  assert.deepEqual(withTasks.finals, ['⚙️ Stopping the current run. Stopped 1 background task.']);
  console.log('PASS: open child agent tasks of the same conversation are cancelled after a slow read; the acknowledgement still arrives.');

  // 5. Ordinary participant text still reaches the native active-run path untouched.
  thread = 10;
  const ordinary = await stopDuringActiveRun({ sender: MEMBER, text: 'stop the deployment after lunch', expectAbort: false });
  assert.equal(ordinary.aborted, false, 'non-trigger text never aborts');
  assert.equal(ordinary.finals.includes('⚙️ Agent was aborted.'), false);
  ordinary.release();
  await ordinary.dispatch.catch(() => undefined);
  console.log('PASS: non-trigger text containing "stop" is left to native dispatch.');

  // 6. A DM stop is left to native authorization: a DM can share the main session with other runs.
  const hooksBeforeDm = hookCalls;
  const dm = await stopDuringActiveRun({ sender: MEMBER, text: 'stop', direct: true, expectAbort: false });
  assert.equal(dm.aborted, false, 'the plugin never stops from a DM');
  assert.ok(hookCalls > hooksBeforeDm, 'the DM did reach before_dispatch and was declined');
  dm.release();
  await dm.dispatch.catch(() => undefined);
  console.log('PASS: a participant DM stop is declined by the plugin.');
  // Even a direct bot mention in the thread must not turn a broadcast into a stop or a model request.
  const beforeBroadcasts = hookCalls;
  for (const text of ['<!everyone> notice', '<!channel> stop']) {
    const notice = await stopDuringActiveRun({ sender: MEMBER, text, active: false, waitMs: 15000 });
    assert.equal(notice.settled, true);
    assert.equal(notice.workers, 0);
    assert.deepEqual(notice.finals, []);
    assert.equal(hookCalls, beforeBroadcasts);
  }
  passed = true;
} finally {
  for (const release of pending) release();
  await disposePluginRegistryInstances(registry.registry);
  resetPluginRuntimeStateForTest();
  await state.cleanup();
  // Released synthetic runs leave native lifecycle timers behind; do not idle on them after passing.
  if (passed) process.exit(0);
}
