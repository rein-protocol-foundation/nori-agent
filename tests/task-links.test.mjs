import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs, { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { taskLinks } from '../scripts/task-links.mjs';
import { validateTrackingConfig } from '../scripts/task-tracking.mjs';

const acceptance = fileURLToPath(new URL('../workspace/skills/nori-acceptance/scripts/acceptance.mjs', import.meta.url));
const links = fileURLToPath(new URL('../scripts/task-links.mjs', import.meta.url));
const trackingExample = new URL('../config/task-tracking.example.json', import.meta.url);
const primaryOwner = 'agent:fixture:primary';
const secondaryOwner = 'agent:fixture:secondary';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'nori-task-links-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = JSON.parse(readFileSync(trackingExample));
  config.stateDir = join(dir, 'tracking');
  config.taskLinks = {
    stateDir: join(dir, 'task-links'),
    gatewayConfig: join(dir, 'openclaw.json'),
    gatewayState: join(dir, 'openclaw'),
    gatewayUrl: 'ws://127.0.0.1:18789',
    acceptanceStore: join(dir, 'acceptance'),
  };
  const [task] = config.tasks;
  task.nativeOwnerKeys = [primaryOwner];
  const env = { HOME: dir, PATH: '/usr/bin:/bin', TMPDIR: dir };
  const run = (...args) => spawnSync(process.execPath, args, { cwd: dir, env, timeout: 15000 });
  const ok = result => {
    assert.ifError(result.error);
    assert.equal(result.status, 0, String(result.stderr));
    return result.stdout;
  };
  const parse = result => JSON.parse(ok(result));
  const raw = (name, data) => {
    const path = join(dir, name);
    writeFileSync(path, data, { mode: 0o600 });
    return path;
  };
  const json = (name, data) => raw(name, JSON.stringify(data));
  const argumentsFor = (command, ...args) => [
    links, command, '--config', json('task-operator.json', config), '--task', task.id, ...args,
  ];
  const session = (command, ...args) => run(...argumentsFor(command, ...args));
  const background = args => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: dir, env, stdio: 'ignore' });
    child.on('error', reject);
    child.on('close', resolve);
  });
  const associate = (command, options = {}) => taskLinks({
    config: validateTrackingConfig(config), taskId: task.id, command, ...options,
  });
  const accept = (...args) => run(acceptance, ...args, '--store', config.taskLinks.acceptanceStore);
  const native = (id, owner = primaryOwner) => ({
    taskId: id, runId: `run-${id}`, ownerKey: owner, sessionKey: owner, runtime: 'subagent',
    status: 'completed', prompt: 'private prompt', terminalSummary: 'private result',
  });
  return { dir, config, task, env, run, ok, parse, raw, json, session, background, argumentsFor, associate, accept, native };
}

test('native run links survive restarts and use the current approved requester and owner scope', t => {
  const f = fixture(t);
  const link = (id, reader) => f.associate('link-run', { nativeTaskId: id, getNativeTask: reader });
  assert.throws(() => link('primary', () => ({ ...f.native('primary'), runId: undefined })), /native_run_unconfirmed/);
  assert.throws(() => link('primary', () => ({ ...f.native('primary'), sessionKey: secondaryOwner })), /native_task_outside_scope/);
  assert.throws(() => link('primary', () => f.native('other')), /native_run_unconfirmed/);
  assert.deepEqual(link('primary', (_, id) => f.native(id)), {
    nativeTaskId: 'primary', nativeRunId: 'run-primary',
  });
  link('primary', () => ({ ...f.native('primary'), status: 'running' }));
  assert.throws(() => link('secondary', () => f.native('secondary', secondaryOwner)), /native_task_outside_scope/);
  f.task.nativeOwnerKeys.push(secondaryOwner);
  link('secondary', () => f.native('secondary', secondaryOwner));
  const shown = f.parse(f.session('show'));
  assert.equal(shown.bound, true);
  assert.equal(shown.issues.linearIssue, f.task.linearIssue);
  assert.deepEqual(shown.runs.map(run => [run.nativeTaskId, run.nativeRunId, run.statusAtLink]), [
    ['primary', 'run-primary', 'completed'], ['secondary', 'run-secondary', 'completed'],
  ]);
  assert.doesNotMatch(JSON.stringify(shown), /private prompt|private result|agent:fixture/);
  assert.equal(statSync(f.config.taskLinks.stateDir).mode & 0o777, 0o700);
  assert.equal(statSync(join(f.config.taskLinks.stateDir, 'task-links.sqlite')).mode & 0o777, 0o600);

  f.task.nativeOwnerKeys = [secondaryOwner];
  assert.deepEqual(f.parse(f.session('show')).runs.map(run => run.nativeTaskId), ['secondary']);
  f.config.actor.outputAudience = 'different-audience';
  assert.throws(() => f.associate('show'), /binding_scope_changed/);
  delete f.config.actor.outputAudience;
  const originalIssue = f.task.githubIssue;
  f.task.githubIssue = 99;
  assert.throws(() => f.associate('show'), /binding_scope_changed/);
  f.task.githubIssue = originalIssue;
  f.task.id = 'another-business-task';
  assert.throws(() => f.associate('show'), /issue_already_bound/);
  f.task.linearIssue = '00000000-0000-4000-8000-000000000009';
  f.task.githubIssue = 99;
  assert.throws(() => link('secondary', () => f.native('secondary', secondaryOwner)), /native_run_already_bound/);
  f.config.taskLinks.gatewayUrl = 'ws://external.example:18789';
  assert.throws(() => f.associate('show'), /local_gateway_required/);
});

function signedReport(f) {
  const key = join(f.dir, 'reviewer-key');
  f.ok(spawnSync('/usr/bin/ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key], { cwd: f.dir, env: f.env }));
  const privateState = f.raw('product-state', 'old result\n');
  const plan = {
    objective: 'Read back the accepted product result.',
    links: { task: f.task.id, linear: f.task.linearIssue, github: `${f.config.github.repository}#${f.task.githubIssue}` },
    reviewerSsh: { principal: 'fixture-reviewer', publicKey: readFileSync(key + '.pub', 'utf8') },
    requester: 'fixture',
    resourceOwner: 'fixture',
    items: [{
      id: 'readback', expected: 'The result is recorded.', environment: 'local-synthetic', requiredEvidence: ['readback'],
      check: { kind: 'file-text-equals', path: privateState, expected: 'new result\n' },
    }],
  };
  const start = value => f.parse(f.accept('start', '--plan', f.json('plan.json', value))).reportId;
  const reportId = start(plan);
  function review(round, decision, feedback) {
    const packet = f.raw(`packet-${round}.json`, f.ok(f.accept('show', '--report', reportId, '--round', round, '--format', 'packet')));
    const receipt = join(f.dir, `receipt-${round}.json`);
    f.parse(f.run(acceptance, 'review', '--packet', packet, '--decision', decision, '--receipt', receipt,
      '--feedback', f.json('feedback.json', feedback), '--signing-key', key));
    f.parse(f.accept('ingest-review', '--report', reportId, '--receipt', receipt));
  }
  return { start, plan, reportId, review };
}

test('private Task links resolve real acceptance rounds and current signed reviewer decisions', async t => {
  const f = fixture(t);
  f.associate('link-run', { nativeTaskId: 'fixture', getNativeTask: () => f.native('fixture') });
  const { start, plan, reportId, review } = signedReport(f);
  const attach = (round, id = reportId) => f.argumentsFor('link-report', '--report', id, '--round', round, '--native-task', 'fixture');
  const unrecorded = f.run(...attach('1'));
  assert.equal(unrecorded.status, 1);
  assert.match(String(unrecorded.stderr), /report_round_unrecorded/);

  f.parse(f.accept('record', '--report', reportId, '--round', '1'));
  // attach writes the shared operator config. Finish that write before either
  // process reads it so the test races only the two link-report operations.
  const args = attach('1');
  const duplicate = await Promise.all([f.background(args), f.background(args)]);
  assert.deepEqual(duplicate, [0, 0]);
  const statuses = () => f.parse(f.session('show')).acceptance.map(row => [row.round, row.executionStatus, row.reviewStatus]);
  assert.deepEqual(statuses(), [[1, 'pending_acceptance', 'awaiting_review']]);

  review('1', 'return', { note: 'Fixture reviewer returned the prior result.', affected: ['readback'] });
  assert.deepEqual(statuses(), [[1, 'pending_acceptance', 'returned']]);
  f.raw('product-state', 'new result\n');
  f.parse(f.accept('rerun', '--report', reportId, '--from', '1', '--change', 'fixture update'));
  f.parse(f.accept('record', '--report', reportId, '--round', '2'));
  f.parse(f.run(...attach('2')));
  assert.deepEqual(statuses(), [[1, 'pending_acceptance', 'returned'], [2, 'passed', 'awaiting_review']]);
  review('2', 'accept', { note: 'Fixture reviewer verified the updated result.' });
  assert.deepEqual(statuses(), [[1, 'pending_acceptance', 'returned'], [2, 'passed', 'accepted']]);
  const visible = f.parse(f.session('show'));
  assert.doesNotMatch(JSON.stringify(visible), /Fixture reviewer|new result|BEGIN SSH SIGNATURE/);

  const wrong = start({ ...plan, links: { ...plan.links, github: 'unauthorized/repository#1' } });
  f.parse(f.accept('record', '--report', wrong, '--round', '1'));
  const invalid = f.run(...attach('1', wrong));
  assert.equal(invalid.status, 1);
  assert.match(String(invalid.stderr), /report_pair_mismatch/);

  const moved = join(f.dir, 'acceptance-away');
  renameSync(f.config.taskLinks.acceptanceStore, moved);
  assert.deepEqual(statuses(), [[1, 'unavailable', 'unavailable'], [2, 'unavailable', 'unavailable']]);
  renameSync(moved, f.config.taskLinks.acceptanceStore);

  const weakConfig = f.json('weak.json', f.config);
  chmodSync(weakConfig, 0o640);
  const weak = f.run(links, 'show', '--config', weakConfig, '--task', f.task.id);
  assert.equal(weak.status, 1);
  assert.match(String(weak.stderr), /unsafe_config/);
});

test('trace requires a positive round and never initializes the registry', t => {
  const f = fixture(t);
  const reportId = '00000000-0000-4000-8000-000000000009';
  for (const round of ['0', '-1', '1.5', '1e1', '9007199254740992']) {
    const result = f.session('trace', '--report', reportId, `--round=${round}`);
    assert.match(String(result.stderr), /task_links_report_round_required/);
  }
  assert.equal(f.session('trace', '--report', reportId, '--round', '1').status, 1);
  assert.equal(existsSync(f.config.taskLinks.stateDir), false);
});

test('trace follows exact signed rounds across two returns and filters before reading evidence', t => {
  const f = fixture(t);
  const { reportId, review, start, plan } = signedReport(f);
  f.task.nativeOwnerKeys.push(secondaryOwner);
  for (const id of ['last', 'first', 'middle']) {
    f.associate('link-run', { nativeTaskId: id, getNativeTask: () => ({
      ...f.native(id), sessionKey: id === 'middle' ? secondaryOwner : primaryOwner,
      status: id === 'first' ? 'running' : 'completed',
    }) });
  }
  for (const round of ['1', '2']) {
    f.parse(f.accept('record', '--report', reportId, '--round', round));
    review(round, 'return', { note: 'Private correction', affected: ['readback'] });
    f.parse(f.accept('rerun', '--report', reportId, '--from', round, '--change', 'Private fix'));
  }
  f.raw('product-state', 'new result\n');
  f.parse(f.accept('record', '--report', reportId, '--round', '3'));
  for (const [round, nativeTaskId] of [[3, 'last'], [1, 'first'], [2, 'middle']]) {
    f.associate('link-report', { reportId, round, nativeTaskId });
  }
  const other = start(plan);
  f.parse(f.accept('record', '--report', other, '--round', '1'));
  f.associate('link-report', { reportId: other, round: 1 });
  const trace = (round, id = reportId) => f.parse(f.session('trace', '--report', id, '--round', String(round)));
  const db = join(f.config.taskLinks.stateDir, 'task-links.sqlite');
  const before = readFileSync(db);
  assert.equal(trace(3).reviewStatus, 'awaiting_review');
  review('3', 'accept', { note: 'Private approval' });
  const first = trace(1);
  assert.deepEqual(first.history, []);
  assert.deepEqual(first.run, { nativeTaskId: 'first', nativeRunId: 'run-first', runtime: 'subagent', statusAtLink: 'running' });
  const second = trace(2);
  assert.equal(second.run.nativeRunId, 'run-middle');
  const last = trace(3);
  assert.equal(last.run.nativeRunId, 'run-last');
  assert.equal(last.reviewStatus, 'accepted');
  assert.equal(last.executionStatus, 'passed');
  assert.deepEqual(last.history.map(row => [row.round, row.reviewStatus, row.run.nativeRunId]),
    [[2, 'returned', 'run-middle'], [1, 'returned', 'run-first']]);
  assert.doesNotMatch(JSON.stringify(last), /Private|agent:fixture|SSH SIGNATURE|product-state|nori-task-links|owner|requester/);
  const unlinked = trace(1, other);
  assert.equal(unlinked.evidenceValid, true);
  assert.equal(unlinked.run, null);
  assert.deepEqual(readFileSync(db), before);

  const store = realpathSync(f.config.taskLinks.acceptanceStore);
  const packet = join(store, other, 'round-1.json');
  chmodSync(packet, 0o600);
  writeFileSync(packet, Buffer.concat([readFileSync(packet), Buffer.from(' ')]));
  assert.deepEqual(trace(1, other), { ...unlinked, evidenceValid: false,
    executionStatus: 'unavailable', reviewStatus: 'unavailable' });

  const query = (round, options) => f.associate('trace', { reportId, round, ...options });
  let checks = 0;
  assert.throws(() => query(1, { checkAuthority() {
    if (++checks === 2) throw Error('authority_changed');
  } }), /authority_changed/);
  f.task.nativeOwnerKeys = [primaryOwner];
  const opened = t.mock.method(fs, 'openSync');
  syncBuiltinESMExports();
  try {
    assert.throws(() => query(2), /round_not_visible/);
    assert.throws(() => query(4), /round_not_visible/);
    const bodies = () => opened.mock.calls.map(call => call.arguments[0]).filter(path => path.startsWith(store));
    assert.deepEqual(bodies(), []);
    assert.deepEqual(query(1), first);
    assert.deepEqual(bodies(), ['plan.json', 'round-1.json', 'round-1-feedback.json'].map(name => join(store, reportId, name)));
    assert.deepEqual(query(3).history, second.history);
    assert.ok(bodies().every(path => path.startsWith(join(store, reportId)) && !path.includes('round-2')));
  } finally {
    opened.mock.restore();
    syncBuiltinESMExports();
  }
  f.task.githubIssue++;
  assert.throws(() => query(1), /binding_scope_changed/);
});

test('trace bounds history to ten prior links and suppresses a run if its packet changes', t => {
  const f = fixture(t);
  const { reportId } = signedReport(f);
  f.associate('link-run', { nativeTaskId: 'fixture', getNativeTask: () => f.native('fixture') });
  for (let round = 1; round <= 12; round++) {
    if (round > 1) {
      f.parse(f.accept('rerun', '--report', reportId, '--from', String(round - 1),
        '--affected', 'readback', '--change', 'fixture update'));
    }
    f.parse(f.accept('record', '--report', reportId, '--round', String(round)));
    f.associate('link-report', { reportId, round, nativeTaskId: 'fixture' });
  }
  const packet = join(f.config.taskLinks.acceptanceStore, reportId, 'round-12.json');
  chmodSync(packet, 0o600);
  writeFileSync(packet, Buffer.concat([readFileSync(packet), Buffer.from(' ')]));
  const result = f.associate('trace', { reportId, round: 12 });
  assert.equal(result.evidenceValid, false);
  assert.equal(result.run, null);
  assert.equal(result.reviewStatus, 'unavailable');
  assert.deepEqual(result.history.map(row => row.round), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  assert.ok(result.history.every(row => row.evidenceValid && row.run.nativeRunId === 'run-fixture'));
});

function gatewayFixture(t) {
  const f = fixture(t);
  const task = { ...f.native('sample'), prompt: 'stdout-secret-哨兵' };
  // Replace only the gateway process inside a fresh CLI. Keep both streams as bytes.
  const preload = new URL('./fixtures/task-link-gateway.mjs', import.meta.url).href;
  f.env.GATEWAY_TASK = JSON.stringify({ task });
  const link = scenario => {
    f.env.SCENARIO = JSON.stringify(scenario);
    const result = f.run('--import', preload, ...f.argumentsFor('link-run', '--native-task', 'sample'));
    assert.ifError(result.error);
    const registry = f.config.taskLinks.stateDir;
    assert.deepEqual(fs.readdirSync(registry), ['task-links.sqlite']);
    for (const bytes of [result.stdout, result.stderr, readFileSync(join(registry, 'task-links.sqlite'))]) {
      assert.doesNotMatch(String(bytes), /stdout-secret|stderr-secret|error-secret|agent:fixture|private result|openclaw\.mjs/);
      assert.equal(bytes.includes(f.dir), false);
    }
    return result;
  };
  return { ...f, link };
}

for (const [name, scenario, reason] of [
  ['invalid UTF-8 inside a JSON string', { data: 'invalid' }, 'response_invalid'],
  ['overflow with a complete JSON prefix', { code: 'ENOBUFS' }, 'task_unavailable'],
  ['nonzero exit with valid JSON', { status: 2 }, 'task_unavailable'],
  ['truncated JSON', { data: 'partial' }, 'response_invalid'],
]) {
  test('gateway rejects ' + name + ' with diagnostics off by default', t => {
    const f = gatewayFixture(t);
    const result = f.link(scenario);
    assert.equal(result.status, 1);
    assert.equal(String(result.stdout), '');
    assert.equal(String(result.stderr), 'task_links_native_' + reason + '\n');
    assert.equal(f.associate('show').bound, false);
  });
}

test('gateway diagnostics prioritize process failures and never store or echo either stream', t => {
  const f = gatewayFixture(t);
  f.config.taskLinks.diagnostics = true;
  const ids = new Set();
  for (const [scenario, category] of [
    [{ code: 'ETIMEDOUT', signal: 'SIGTERM', status: 1, data: 'invalid' }, 'timeout'],
    [{ code: 'ENOBUFS', signal: 'SIGTERM', data: 'partial' }, 'overflow'],
    [{ code: 'ENOBUFS' }, 'overflow'],
    [{ code: 'ENOENT', signal: 'SIGTERM' }, 'spawn_error'],
    [{ code: 'EINVAL', throws: true }, 'spawn_error'],
    [{ signal: 'SIGTERM', status: 1 }, 'signal'],
    [{ status: 1, data: 'invalid' }, 'nonzero_exit'],
    [{ status: 2 }, 'nonzero_exit'],
    [{ data: 'invalid' }, 'binary'],
    [{ data: 'nul' }, 'binary'],
    [{ data: 'partial' }, 'invalid_json'],
  ]) {
    const result = f.link(scenario);
    assert.equal(result.status, 1, category);
    assert.equal(String(result.stdout), '');
    const [message, diagnostic, ...rest] = String(result.stderr).split('\n');
    assert.deepEqual(rest, ['']);
    if (scenario.throws) assert.equal(message, 'task_links_unavailable');
    else assert.equal(message, ['binary', 'invalid_json'].includes(category)
      ? 'task_links_native_response_invalid' : 'task_links_native_task_unavailable');
    const record = JSON.parse(diagnostic);
    const { id } = record;
    assert.deepEqual(record, { category, id, elapsedMs: 37 });
    assert.match(id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    assert.ok(!ids.has(id));
    assert.equal(readFileSync(join(f.config.taskLinks.stateDir, 'task-links.sqlite')).includes(id), false);
    ids.add(id);
    assert.equal(f.associate('show').bound, false);
  }
  const success = f.link({});
  assert.deepEqual(f.parse(success), { nativeTaskId: 'sample', nativeRunId: 'run-sample' });
  assert.equal(String(success.stderr), '');
  const before = f.associate('show');
  delete f.config.taskLinks.diagnostics;
  assert.deepEqual(f.link({}).stdout, success.stdout);
  assert.equal(String(f.link({ status: 1 }).stderr), 'task_links_native_task_unavailable\n');
  assert.deepEqual(f.associate('show'), before);
});
