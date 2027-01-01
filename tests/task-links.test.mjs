import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs, { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { taskReview } from '../scripts/task-review.mjs';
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

function signedReport(f, extraItems = []) {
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
    }, ...extraItems],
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

function reviewFixture(t) {
  const f = fixture(t);
  const { config, task } = f;
  const { reportId, review } = signedReport(f, [{
    id: 'stable', expected: 'Unchanged output', environment: 'fixture', requiredEvidence: ['readback'],
    check: { kind: 'file-text-equals', path: f.raw('stable', 'unchanged'), expected: 'unchanged' },
  }]);
  const attach = round => {
    const nativeTaskId = 'work-' + round;
    f.associate('link-run', { nativeTaskId, getNativeTask: () => f.native(nativeTaskId) });
    f.parse(f.accept('record', '--report', reportId, '--round', String(round)));
    f.associate('link-report', { reportId, round, nativeTaskId });
  };
  f.raw('product-state', 'new result\n');
  attach(1);
  const approval = config.taskLinks.review = {
    task: task.id, reportId, round: 1, stage: 'awaiting_review', publicApproved: true, summary: 'Export available',
  };
  const issue = { id: task.linearIssue, team: { id: config.linear.teamId }, updatedAt: '1', archivedAt: null, trashed: false,
    state: { id: config.statuses.awaiting_acceptance.linearStateId, type: 'started' },
    attachments: { nodes: [{ url: 'https://github.com/example/nori-agent/issues/1' }], pageInfo: { hasNextPage: false } },
    comments: { nodes: [], pageInfo: { hasNextPage: false } } };
  const github = { repository_url: 'https://api.github.com/repos/example/nori-agent', number: 1, state: 'open', updated_at: '1' };
  const remote = { writes: [], reads: 0, calls: 0 };
  const save = () => f.json('config.json', config);
  const fetchImpl = async (url, options) => {
    remote.calls++;
    const json = data => ({ ok: true, json: async () => structuredClone(data) });
    if (url.startsWith('https://api.github.com/')) {
      assert.equal(options.method, 'GET');
      return json(url.endsWith('/user') ? { id: config.github.actorId } : github);
    }
    assert.equal(url, 'https://api.linear.app/graphql');
    const { query, variables } = JSON.parse(options.body);
    const user = { id: config.linear.actorId };
    if (query.includes('TrackingActor')) return json({ data: { viewer: user } });
    if (query.includes('TrackingIssue')) {
      assert.equal(variables.id, task.linearIssue);
      remote.onRead?.(++remote.reads);
      return json({ data: { issue } });
    }
    assert.match(query, /commentCreate/);
    const { id, body, issueId } = variables.input;
    assert.equal(issueId, task.linearIssue);
    remote.writes.push(variables.input);
    if (!remote.drop) issue.comments.nodes.push({ id, body, user });
    if (remote.timeout || remote.drop) throw Error('lost response');
    return json({ data: { commentCreate: { success: true, comment: { id } } } });
  };
  const run = (apply = true) => taskReview({ path: save(), taskId: task.id, apply, fetchImpl,
    env: { NORI_GITHUB_TOKEN: 'fixture', NORI_LINEAR_TOKEN: 'fixture' } });
  return { ...f, reportId, review, attach, approval, issue, github, remote, save, run };
}

test('Linear review accepts only explicit null or false trash flags with complete history', async t => {
  const { run, issue, remote } = reviewFixture(t);
  for (const trashed of [false, null]) {
    issue.trashed = trashed;
    assert.equal((await run(false)).projection, 'awaiting_acceptance');
  }
  const denied = () => assert.rejects(run(), /tracking_review_history_unavailable/);
  delete issue.trashed;
  await denied();
  for (const trashed of [true, 0, '', 'false', 'null', {}, []]) {
    issue.trashed = trashed;
    await denied();
  }
  issue.trashed = null;
  issue.archivedAt = '2026-12-31T12:00:00Z';
  await denied();
  issue.archivedAt = null;
  for (const connection of [issue.attachments, issue.comments]) {
    for (const pageInfo of [{ hasNextPage: true }, { hasNextPage: null }, {}, null]) {
      connection.pageInfo = pageInfo;
      await denied();
    }
    connection.pageInfo = { hasNextPage: false };
  }
  assert.equal(remote.writes.length, 0);
});

test('original Linear pair retains both signed rounds and observes only supported GitHub closure', async t => {
  const { run, remote, approval, review, accept, parse, reportId, issue, github, attach, raw } = reviewFixture(t);
  assert.equal((await run(false)).comment, 'absent');
  assert.equal(remote.writes.length, 0);
  remote.timeout = true;
  assert.equal((await run()).comment, 'verified');
  assert.equal((await run()).comment, 'verified');
  approval.stage = 'accepted';
  await assert.rejects(run(), /stage_changed/);
  review('1', 'return', { note: 'Private feedback', affected: ['readback'] });
  Object.assign(approval, { stage: 'returned', summary: 'Date format needs correction' });
  assert.equal((await run()).comment, 'verified');
  raw('stable', 'changed after first round');
  parse(accept('rerun', '--report', reportId, '--from', '1', '--change', 'Private change'));
  await assert.rejects(run(), /newer round/);
  attach(2);
  const packet = parse(accept('show', '--report', reportId, '--round', '2', '--format', 'json'));
  assert.deepEqual(packet.items.map(i => i.evaluatedRound), [2, 1]);
  Object.assign(approval, { round: 2, stage: 'awaiting_review', summary: 'Date format corrected and checked' });
  const first = issue.comments.nodes[0];
  first.body += ' edit';
  await assert.rejects(run(), /prior_comment_changed/);
  first.body = remote.writes[0].body;
  assert.equal((await run()).comment, 'verified');
  review('2', 'accept', { note: 'Private signoff' });
  Object.assign(approval, { stage: 'accepted', summary: 'Corrected dates confirmed' });
  assert.equal((await run()).projection, 'awaiting_acceptance');
  issue.state = { id: '00000000-0000-4000-8000-000000000006', type: 'completed' };
  assert.equal((await run(false)).projection, 'other');
  Object.assign(github, { state: 'closed', state_reason: 'not_planned' });
  assert.equal((await run(false)).projection, 'other');
  github.state_reason = 'completed';
  const result = await run(false);
  assert.equal(result.projection, 'completed');
  assert.deepEqual(remote.writes.map(w => w.body.split('\n')[0]), [
    'Round 1 — Ready for review', 'Round 1 — Returned for correction',
    'Round 2 — Fix retested, ready for review', 'Round 2 — Accepted by reviewer',
  ]);
  assert.match(remote.writes[1].body, /Date format needs correction/);
  assert.doesNotMatch(JSON.stringify([result, remote.writes]), new RegExp(reportId + '|Private|SSH|work-|product-state|readback'));
});

test('review requires current audience, private storage, unambiguous pair and unchanged approval', async t => {
  const { task, config, approval, issue, remote, run, save } = reviewFixture(t);
  task.nativeOwnerKeys = [];
  await assert.rejects(run(), /runs_required/);
  task.nativeOwnerKeys = [primaryOwner];
  approval.publicApproved = false;
  await assert.rejects(run(), /approval_required/);
  approval.publicApproved = true;
  chmodSync(config.taskLinks.acceptanceStore, 0o750);
  await assert.rejects(run(), /owner-only/);
  chmodSync(config.taskLinks.acceptanceStore, 0o700);
  assert.equal(remote.calls, 0);
  for (const suffix of ['2', 'new/choose']) {
    issue.attachments.nodes.push({ url: 'https://github.com/example/nori-agent/issues/' + suffix });
    await assert.rejects(run(), /history_unavailable/);
    issue.attachments.nodes.pop();
  }
  issue.comments.pageInfo.hasNextPage = true;
  await assert.rejects(run(), /history_unavailable/);
  issue.comments.pageInfo.hasNextPage = false;
  remote.onRead = n => { if (n === 2) issue.updatedAt = '2'; };
  await assert.rejects(run(), /pair_changed/);
  remote.onRead = () => { approval.publicApproved = false; save(); };
  await assert.rejects(run(), /authority_changed/);
  assert.equal(remote.writes.length, 0);
});

test('competing and restarted reviews never replay an uncertain comment', async t => {
  const { remote, run, approval } = reviewFixture(t);
  remote.drop = true;
  const outcomes = await Promise.allSettled([run(), run()]);
  assert.ok(outcomes.some(r => r.value?.comment === 'unconfirmed'));
  assert.equal((await run()).comment, 'unconfirmed');
  approval.summary = 'Changed summary';
  await assert.rejects(run(), /summary_changed/);
  assert.equal(remote.writes.length, 1);
});

test('a late return cannot turn an unrelated earlier rerun into a verified retest', async t => {
  const { run, parse, accept, review, reportId, attach, remote, approval } = reviewFixture(t);
  await run();
  parse(accept('rerun', '--report', reportId, '--from', '1', '--affected', 'stable', '--change', 'Unrelated'));
  review('1', 'return', { note: 'Private correction', affected: ['readback'] });
  attach(2);
  approval.round = 2;
  await assert.rejects(run(), /retest_invalid/);
  assert.equal(remote.writes.length, 1);
});

test('a changed private reviewer assignment cannot authorize publication', async t => {
  const { run, config, reportId, remote } = reviewFixture(t);
  const path = join(config.taskLinks.acceptanceStore, reportId, 'plan.json');
  const plan = JSON.parse(readFileSync(path));
  plan.reviewerSsh.principal = 'changed-reviewer';
  chmodSync(path, 0o600);
  writeFileSync(path, JSON.stringify(plan));
  await assert.rejects(run(), /metadata differs/);
  assert.equal(remote.calls, 0);
});
