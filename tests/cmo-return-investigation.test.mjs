import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createSqliteWorkerBackend } from '../plugins/rein-acp/flow-store-backend.mjs';
import { createSqliteFlowStore } from '../plugins/rein-acp/flow-store-sqlite.mjs';
import { createNativeRunControl } from '../plugins/rein-acp/run-control.mjs';
import { createReturnInvestigator } from '../plugins/rein-acp/return-investigation.mjs';
import { createEditorialRuntime, validatePluginConfig } from '../plugins/rein-cmo/runtime.mjs';
import { withStore } from '../plugins/rein-cmo/state.mjs';
import { runAction } from '../plugins/rein-cmo/store.mjs';
import { moveReturn, prepareReturn, saveReturnSummary } from '../plugins/rein-cmo/thread-returns.mjs';

const actor = { role: 'operator', id: 'fixture' };
function fixture(t, runId, minutes = 10) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-delayed-'));
  const dbPath = join(dir, 'editorial', 'queue.sqlite');
  const scope = { agentId: 'main', channelId: 'CFIXTURE1', workspaceId: 'TFIXTURE1', accountId: 'ops' };
  const source = { ...scope, sessionKey: 'agent:main:slack:channel:cfixture1', sessionId: 'fixture-session',
    chatId: scope.channelId, senderId: 'UFIXTURE1', runId: 'parent' };
  const entry = { sessionId: source.sessionId, lifecycleRevision: 'v1' };
  const route = { channel: 'slack', accountId: scope.accountId, to: 'channel:CFIXTURE1', threadId: '1000.123' };
  const config = { dbPath, cronBindingsPath: join(dir, 'bindings'), slackMemberChannels: [scope], returnTimeoutMinutes: minutes };
  const state = { now: Date.now(), member: true, wait: { status: 'pending', livenessState: 'working' }, wakes: [], warnings: [] };
  const store = createSqliteFlowStore({ stateDir: dir, backendModuleUrl: new URL('../plugins/rein-acp/flow-store-backend.mjs', import.meta.url),
    openSqliteWorkerStore: async ({ databasePath }) => createSqliteWorkerBackend(null, { databasePath }) });
  const runControl = createNativeRunControl({ ledger: store.spawns, subagent: { waitForRun: async () => state.wait } });
  const investigator = createReturnInvestigator({ flowStore: store, runControl });
  const act = (action, args = {}, as = actor) => runAction(dbPath, action, args, as);
  act('start_run', { runId, job: 'delegation' }, { role: 'cmo', id: 'slack:' + scope.workspaceId + ':' + source.senderId });
  prepareReturn(dbPath, runId, source, route, scope.workspaceId, entry, true);
  moveReturn(dbPath, runId, 'foreground', 'waiting');
  const changedAt = withStore(dbPath, true, db => db.prepare('SELECT changedAt FROM thread_returns WHERE runId=?').get(runId)).changedAt;
  state.now = Date.parse(changedAt);
  const runtime = createEditorialRuntime({ currentConfig: () => config, now: () => state.now,
    getInvestigator: () => state.noInvestigator ? undefined : investigator, runAction, warn: text => state.warnings.push(text), authorizeSlack: async () => state.member,
    session: { listSessionEntries: () => [{ sessionKey: source.sessionKey, entry }] },
    system: { captureSessionEventTarget: async () => 'target', enqueueSessionEvent(message, opts) {
      assert.deepEqual(opts.deliveryContext, route);
      const prompt = runtime.returnPrompt({ currentUserMessage: message }, { ...source, inputProvenance: { kind: 'internal_system', sourceTool: 'plugin' } });
      state.wakes.push(prompt.prependContext); return { settled: Promise.resolve({ status: 'completed', delivered: true }) };
    } } });
  t.after(async () => { await store.close(); rmSync(dir, { recursive: true, force: true }); });
  return { act, dbPath, state, entry, source, config, runtime, store };
}

test('overdue native CMO work creates one real owner-scoped investigation, reports once, and recovers final copy', async t => {
  const id = 'cmo-member-fixture';
  const { act, dbPath, runtime, source, state, store } = fixture(t, id);
  await runtime.recoverReturns();
  assert.deepEqual(await store.list(source.sessionKey), []);
  // The foreground wait can update the delivery row much later than worker admission.
  withStore(dbPath, false, db => db.prepare("UPDATE thread_returns SET changedAt='2099-01-01'").run());
  state.now += 10 * 60000;
  await runtime.recoverReturns();
  await runtime.recoverReturns();
  const [flow] = await store.list(source.sessionKey);
  assert.equal(flow.controllerId, 'rein/cmo-return-investigation');
  assert.equal(flow.stateJson.observation.condition, 'active');
  assert.equal(flow.status, 'waiting');
  assert.equal((await store.spawns.find(source.sessionKey, id, 'main')).runId, id);
  assert.deepEqual(await store.list('another-session'), []);
  assert.equal(state.wakes.length, 1);
  assert.match(state.wakes[0], /仍在运行/);
  assert.equal(act('delegation_result', { runId: id }).threadReturn.state, 'waiting');
  act('create_draft', { kind: 'original', body: 'Recovered draft', audience: 'Developers', cta: 'Read',
    sourceUrl: 'https://example.org/public' }, { role: 'cmo', id: 'cmo-run:' + id });
  state.wait = { runId: id, status: 'ok', endedAt: Date.now() };
  await runtime.recoverReturns();
  await runtime.recoverReturns();
  assert.equal(state.wakes.length, 2);
  assert.match(state.wakes[1], /Recovered draft/);
  assert.equal(act('delegation_result', { runId: id }).run.outcome, 'success');
  assert.equal(act('delegation_result', { runId: id }).threadReturn.state, 'host_delivered');
  assert.equal((await store.get(source.sessionKey, flow.flowId)).status, 'succeeded');
  assert.deepEqual(state.warnings, []);
});

test('recovered native findings cannot overwrite a checkpointed sibling preview', async t => {
  const id = 'cmo-member-preview';
  const { act, dbPath, runtime, state } = fixture(t, id);
  act('create_draft', { kind: 'original', body: 'Saved original.', audience: 'Developers', cta: 'Read',
    sourceUrl: 'https://example.org/public' }, { role: 'cmo', id: 'cmo-run:' + id });
  saveReturnSummary(dbPath, id, JSON.stringify({ outcome: 'blocked_with_partial_output',
    deliverable: '[Unsaved draft / Do not post]\nUnsaved original.', execution_summary: ['Checked the drafts.'],
    blockers: ['The source is missing.'], next_action: 'Provide the source.' }));
  state.now += 11 * 60000;
  state.wait = { runId: id, status: 'ok', endedAt: Date.now(),
    terminalReply: { disposition: 'visible', text: 'Research finding from the recovered task.' } };
  await runtime.recoverReturns();
  assert.equal(state.wakes.length, 1);
  for (const text of ['Saved original.', 'Unsaved original.', 'Research finding', 'The source is missing.'])
    assert.ok(state.wakes[0].includes(text), text);
  assert.equal(act('delegation_result', { runId: id }).run.outcome, 'failed');
});

test('a scoped blocked run is fenced; lost receipt does not auto-repost; foreign generation cannot inspect', async t => {
  const id = 'cmo-member-blocked';
  const { act, runtime, state, config, dbPath, source, entry, store } = fixture(t, id, 1);
  assert.throws(() => validatePluginConfig({ ...config, returnTimeoutMinutes: -1 }));
  state.now += 60001;
  state.wait = { status: 'pending', livenessState: 'blocked' };
  await runtime.recoverReturns();
  assert.equal(act('delegation_result', { runId: id }).run.errorCode, 'stalled_editorial_cutoff');
  assert.match(state.wakes[0], /已停止它继续改稿/);
  assert.throws(() => act('create_draft', {}, { role: 'cmo', id: 'cmo-run:' + id }), { code: 'editorial_run_ended' });
  withStore(dbPath, false, db => db.prepare("UPDATE thread_returns SET state='unconfirmed', changedAt='2000-01-01'").run());
  await runtime.recoverReturns();
  assert.equal(state.wakes.length, 1);
  assert.equal(act('delegation_result', { runId: id }).threadReturn.state, 'investigated_unconfirmed');
  const other = 'other-run';
  prepareReturn(dbPath, other, source, { threadId: '1000.123' }, 'TFIXTURE1', entry, true);
  moveReturn(dbPath, other, 'foreground', 'waiting');
  entry.sessionId = 'changed';
  await runtime.recoverReturns();
  assert.equal((await store.list(source.sessionKey)).length, 1);
  assert.equal(state.wakes.length, 1);
});

test('settlement sent by a live worker closes its pending investigation without another message', async t => {
  const id = 'cmo-member-reply';
  const { act, dbPath, runtime, state, source, store } = fixture(t, id);
  state.now += 11 * 60000;
  await runtime.recoverReturns();
  assert.equal(act('status').runs[0].investigation.condition, 'active');
  act('finish_run', { runId: id, outcome: 'success' });
  assert.equal(moveReturn(dbPath, id, 'waiting', 'host_delivered'), true);
  await runtime.recoverReturns();
  assert.equal((await store.list(source.sessionKey))[0].status, 'succeeded');
  assert.equal(act('status').runs[0].investigation.condition, 'result_recovered');
  assert.equal(act('delegation_result', { runId: id }).threadReturn.state, 'host_delivered');
  assert.equal(state.wakes.length, 1);
});

test('recorded member question survives a blocked worker and is returned instead of a failure', async t => {
  const id = 'cmo-member-question';
  const { act, runtime, state } = fixture(t, id);
  const question = '请提供一个已经公开的项目链接。';
  act('needs_input', { question }, { role: 'cmo', id: 'cmo-run:' + id });
  state.now += 11 * 60000;
  state.wait = { status: 'pending', livenessState: 'blocked' };
  await runtime.recoverReturns();
  assert.equal(act('delegation_result', { runId: id }).run.outcome, 'needs_input');
  assert.equal(act('status').runs[0].investigation.condition, 'needs_input');
  assert.match(state.wakes[0], /请提供一个已经公开的项目链接/);
});

test('a missing investigator cannot silence the timeout preview or consume final settlement', async t => {
  const id = 'cmo-member-partial';
  const { act, runtime, state } = fixture(t, id);
  state.noInvestigator = true;
  act('create_draft', { kind: 'original', body: 'Preserved before timeout.', audience: 'Developers', cta: 'Read',
    sourceUrl: 'https://example.org/public' }, { role: 'cmo', id: 'cmo-run:' + id });
  state.now += 11 * 60000;
  await runtime.recoverReturns();
  await runtime.recoverReturns();
  assert.equal(state.wakes.length, 1);
  assert.match(state.wakes[0], /Preserved before timeout[\s\S]*处理经过[\s\S]*超时[\s\S]*下一步/);
  assert.equal(act('delegation_result', { runId: id }).threadReturn.state, 'waiting');
  act('finish_run', { runId: id, outcome: 'success' });
  await runtime.recoverReturns();
  assert.equal(state.wakes.length, 2);
  assert.match(state.wakes[1], /Preserved before timeout/);
});
