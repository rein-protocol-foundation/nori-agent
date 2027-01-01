import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateTrackingConfig, desiredStatus, openTrackingStore, trackTask } from '../scripts/task-tracking.mjs';
import { createTrackingClient } from '../scripts/task-tracking-client.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'nori-tracking-'));
  const config = validateTrackingConfig({ version: 1, nativeSync: true, stateDir: directory,
    actor: { mode: 'nori' }, github: { repository: 'example/repo', actorId: '123', tokenEnv: 'GH_TOKEN' },
    linear: { teamId: id(1), actorId: id(2), tokenEnv: 'LINEAR_TOKEN', auth: 'api-key' },
    statuses: { todo: { linearStateId: id(3), githubState: 'open' },
      doing: { linearStateId: id(4), githubState: 'open' }, done: { linearStateId: id(5), githubState: 'closed', githubReason: 'completed' },
      cancelled: { linearStateId: id(6), githubState: 'closed', githubReason: 'not_planned' } },
    tasks: [{ id: 'task-1', githubIssue: 1, linearIssue: id(7), audienceApproved: true }], pollAttempts: 2, pollIntervalMs: 0 });
  let observed = { linear: { state: id(3), revision: '1' }, github: { state: 'open', reason: null, revision: '1' } };
  let writes = [], mirror = true, throwAfterWrite = false;
  let initial;
  const client = { authorize: async () => {}, read: async (_, { baseline } = {}) => {
    if (!baseline) initial = structuredClone(observed);
    const activity = {};
    for (const key of ['linear', 'github']) {
      const changes = initial[key].state === observed[key].state ? [] : [{ ...observed[key], from: initial[key].state }];
      activity[key] = { head: null, complete: true, changes };
    }
    return { ...structuredClone(observed), activity };
  },
    write: async (_task, source, desired) => {
      writes.push(source);
      observed[source] = { ...desired[source], revision: '2' };
      if (mirror) { const other = source === 'linear' ? 'github' : 'linear'; observed[other] = { ...desired[other], revision: '2' }; }
      if (throwAfterWrite) throw Error('secret server body must not be retained');
    } };
  const store = openTrackingStore(directory);
  return { config, client, store, writes, get observed() { return observed; }, set observed(v) { observed = v; },
    set mirror(v) { mirror = v; }, set throwAfterWrite(v) { throwAfterWrite = v; },
    run: extra => trackTask({ config, client, store, action: 'set', taskId: 'task-1', status: 'done', operationId: 'op-1', ...extra }),
    close() { store.close(); rmSync(directory, { recursive: true, force: true }); } };
}

test('one source mutation waits for actual native mirror; repeated intent never writes twice', async () => {
  const f = fixture();
  try {
    const result = await f.run();
    assert.equal(result.status, 'synchronized'); assert.deepEqual(f.writes, ['linear']);
    assert.equal((await f.run()).status, 'synchronized'); assert.equal(f.writes.length, 1);
    await assert.rejects(f.run({ status: 'cancelled' }), /operation_id_reused/);
  } finally { f.close(); }
});

test('source Github closure is also supported, without a second mirror writer', async () => {
  const f = fixture();
  try { assert.equal((await f.run({ source: 'github' })).status, 'synchronized'); assert.deepEqual(f.writes, ['github']); }
  finally { f.close(); }
});

test('non-bijective open state requires Linear selection; no invented detailed Github status', async () => {
  const f = fixture();
  try {
    await assert.rejects(f.run({ source: 'github', status: 'doing' }), /ambiguous_github_status/);
    assert.equal(f.writes.length, 0);
    const result = await f.run({ status: 'doing' });
    assert.equal(result.desired.github.state, 'open'); assert.equal(result.status, 'synchronized');
  } finally { f.close(); }
});

test('native sync delay remains pending, durable after reopen; reconcile does not write', async () => {
  const f = fixture(); f.mirror = false;
  try {
    assert.equal((await f.run()).status, 'sync_pending');
    await assert.rejects(f.run({ operationId: 'op-2' }), /pending_operation_exists/);
    f.store.close();
    const reopened = openTrackingStore(f.config.stateDir);
    try {
      f.observed.github = { state: 'closed', reason: 'completed', revision: '2' };
      const result = await trackTask({ config: f.config, client: f.client, store: reopened, action: 'reconcile', taskId: 'task-1', operationId: 'op-1' });
      assert.equal(result.status, 'synchronized'); assert.equal(f.writes.length, 1);
    } finally { reopened.close(); }
  } finally { rmSync(f.config.stateDir, { recursive: true, force: true }); }
});

test('timeout after effect is uncertain; subsequent reconciliation confirms without replay', async () => {
  const f = fixture(); f.throwAfterWrite = true;
  try {
    const result = await f.run(); assert.equal(result.status, 'write_unknown');
    assert.equal(result.error, 'tracking_write_unconfirmed');
    assert.equal((await f.run()).status, 'synchronized'); assert.equal(f.writes.length, 1);
  } finally { f.close(); }
});

test('concurrent remote change is reported, never silently overwritten or rolled back', async () => {
  const f = fixture(); f.mirror = false;
  try {
    await f.run(); f.observed.github = { state: 'closed', reason: 'not_planned', revision: '9' };
    assert.equal((await f.run({ action: 'retry' })).status, 'conflict'); assert.equal(f.writes.length, 1);
  } finally { f.close(); }
});

test('pre-effect failure permits explicit bounded retry but duplicate set only observes', async () => {
  const f = fixture(); const original = f.client.write; let attempts = 0;
  f.client.write = async (...args) => { if (++attempts === 1) throw Error('tracking_linear_transport_unavailable'); return original(...args); };
  try {
    assert.equal((await f.run()).status, 'write_unknown');
    assert.equal((await f.run()).status, 'sync_pending'); assert.equal(attempts, 1);
    assert.equal((await f.run({ action: 'retry' })).status, 'synchronized'); assert.equal(attempts, 2);
  } finally { f.close(); }
});

test('failed observation does not claim synchronization', async () => {
  const f = fixture();
  try {
    const read = f.client.read; let count = 0;
    f.client.read = async (...args) => { if (++count >= 3) throw Error('network'); return read(...args); };
    assert.equal((await f.run()).status, 'observation_unavailable');
  } finally { f.close(); }
});

test('changed account/team/mapping cannot replay a prior receipt', async () => {
  const f = fixture(); f.mirror = false;
  try { await f.run(); f.config.actor = { mode: 'delegated', principalId: 'other', grantId: 'g', expiresAt: '2099-01-01' };
    await assert.rejects(f.run({ action: 'reconcile' }), /receipt_scope_mismatch/); }
  finally { f.close(); }
});

test('configuration demands approved audience, native integration, unique external pair and explicit identities', () => {
  const f = fixture();
  try {
    for (const change of [{ nativeSync: false }, { actor: {} }, { tasks: [{ ...f.config.tasks[0], audienceApproved: false }] },
      { tasks: [f.config.tasks[0], { ...f.config.tasks[0], id: 'other' }] }, { pollAttempts: 100 }])
      assert.throws(() => validateTrackingConfig({ ...f.config, ...change }), /tracking_/);
  } finally { f.close(); }
});

test('store excludes simultaneous writers and uses private file modes', async () => {
  const f = fixture();
  try {
    assert.throws(() => openTrackingStore(f.config.stateDir), /store_locked/);
    await f.run(); assert.equal(statSync(join(f.config.stateDir, 'receipts.json')).mode & 0o777, 0o600);
  } finally { f.close(); }
});

const issueLink = 'https://github.com/example/repo/issues/1';
const attachments = (...urls) => ({ nodes: urls.map(url => ({ url })), pageInfo: { hasNextPage: false } });

function apiFixture(config, change = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    let data;
    if (url.endsWith('/user')) data = { id: 123 };
    else if (url.includes('api.github.com')) data = { number: 1, repository_url: 'https://api.github.com/repos/example/repo', state: 'open', state_reason: null, updated_at: '1', ...change.github };
    else {
      const body = JSON.parse(init.body);
      const issue = { id: id(7), team: { id: id(1) }, attachments: attachments(issueLink),
        state: { id: id(3) }, updatedAt: '1', ...change.linear };
      if (body.query.includes('TrackingActor')) data = { data: { viewer: { id: id(2) }, issue } };
      else if (body.query.includes('mutation')) data = change.mutation ?? { data: { issueUpdate: { success: true } } };
      else data = { data: { issue } };
    }
    return { ok: true, json: async () => data };
  };
  return { calls, client: createTrackingClient(config, { fetchImpl, env: { GH_TOKEN: 'github-secret', LINEAR_TOKEN: 'linear-secret' } }) };
}

test('adapter checks actual principal and pair; writes only status without copying private content', async () => {
  const f = fixture();
  try {
    const { client, calls } = apiFixture(f.config);
    await client.authorize(); await client.read(f.config.tasks[0]);
    await client.write(f.config.tasks[0], 'github', desiredStatus(f.config, 'done'));
    const body = JSON.parse(calls.at(-1).init.body);
    assert.deepEqual(body, { state: 'closed', state_reason: 'completed' });
    assert.ok(calls.every(c => c.init.redirect === 'error'));
    const badActor = apiFixture({ ...f.config, github: { ...f.config.github, actorId: '999' } });
    await assert.rejects(badActor.client.write(f.config.tasks[0], 'github', desiredStatus(f.config, 'done')), /actor_mismatch/);
    assert.equal(badActor.calls.filter(c => c.init.method === 'PATCH').length, 0);
    for (const change of [{ github: { pull_request: {} } }, { linear: { attachments: { nodes: [] } } }, { linear: { team: { id: id(999) } } }])
      await assert.rejects(apiFixture(f.config, change).client.read(f.config.tasks[0]), /pair_mismatch/);
  } finally { f.close(); }
});

test('GraphQL 200 with errors or success:false is not success; expired delegation never networks', async () => {
  const f = fixture();
  try {
    for (const mutation of [{ errors: [{ message: 'credential-containing error' }], data: { issueUpdate: { success: true } } },
      { data: { issueUpdate: { success: false } } }]) {
      const { client } = apiFixture(f.config, { mutation });
      await assert.rejects(client.write(f.config.tasks[0], 'linear', desiredStatus(f.config, 'done')), /tracking_linear_/);
    }
    const expired = apiFixture({ ...f.config, actor: { mode: 'delegated', expiresAt: '2000-01-01' } });
    await assert.rejects(expired.client.authorize(), /delegation_expired/); assert.equal(expired.calls.length, 0);
  } finally { f.close(); }
});

test('coarse GitHub reopen accepts the observed detailed active state without selecting it', async () => {
  const f = fixture();
  try {
    f.observed = { linear: { state: id(5), revision: '3' }, github: { state: 'closed', reason: 'completed', revision: '3' } };
    f.client.write = async (_task, source, desired) => {
      assert.equal(source, 'github');
      f.observed = { linear: { state: id(4), revision: '4' }, github: { ...desired.github, revision: '4' } };
    };
    const result = await f.run({ source: 'github', status: undefined, projection: 'open' });
    assert.equal(result.status, 'synchronized');
    assert.equal(result.observed.linear.state, id(4));
    assert.equal(result.attribution.costAttribution, 'unknown');
    assert.equal(result.attribution.credentialAccounts.github, '123');
    assert.equal(result.attribution.executor, 'Nori');
  } finally { f.close(); }
});

test('recovery retains the original uncertain effect after restart', async () => {
  const f = fixture();
  try {
    f.throwAfterWrite = true;
    assert.equal((await f.run()).status, 'write_unknown');
    f.store.close();
    const next = openTrackingStore(f.config.stateDir);
    try {
      await trackTask({ config: f.config, client: f.client, store: next, taskId: 'task-1', action: 'reconcile', operationId: 'op-1' });
      assert.equal(next.records['op-1'].status, 'synchronized');
      assert.ok(next.records['op-1'].history.some(event => event.status === 'write_unknown' && event.error));
      assert.equal(f.writes.length, 1);
    } finally { next.close(); }
  } finally { f.close(); }
});

test('delegation rechecks grant after account lookup before sending a write', async () => {
  const f = fixture();
  try {
    const config = { ...f.config, actor: { mode: 'delegated', expiresAt: '2099-01-01', writeSources: ['github'] } };
    let requests = 0;
    const client = createTrackingClient(config, {
      env: { GH_TOKEN: 'synthetic', LINEAR_TOKEN: 'synthetic' },
      checkAuthority() { if (requests === 2) throw Error('tracking_authority_changed'); },
      fetchImpl: async url => {
        requests++;
        return { ok: true, json: async () => url.endsWith('/user') ? { id: 123 } : { data: { viewer: { id: id(2) } } } };
      },
    });
    await assert.rejects(client.write(config.tasks[0], 'linear', desiredStatus(config, 'done')), /source_denied/);
    await assert.rejects(client.write(config.tasks[0], 'github', desiredStatus(config, 'done')), /authority_changed/);
    assert.equal(requests, 2);
  } finally { f.close(); }
});

test('a new operation preserves preexisting drift between the paired issues', async () => {
  const f = fixture();
  try {
    f.observed.github = { state: 'closed', reason: 'not_planned', revision: 'human-change' };
    assert.equal((await f.run()).status, 'conflict');
    assert.equal(f.writes.length, 0);
  } finally { f.close(); }
});

test('process death releases the writer lock and preserves the uncertain receipt', async () => {
  const { spawn } = await import('node:child_process');
  const { once } = await import('node:events');
  const directory = mkdtempSync(join(tmpdir(), 'nori-tracking-crash-'));
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import {openTrackingStore} from './scripts/task-tracking.mjs';
    const store = openTrackingStore(process.argv[1]);
    store.save({operationId:'remote-call', status:'write_unknown'});
    process.stdout.write('prepared\\n');
    process.on('SIGTERM', () => { store.close(); process.exit(0); });
    setInterval(() => {}, 30000);
  `, directory], { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(child, 'exit');
  try {
    let output = '';
    for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
      output += chunk.toString();
      if (output.includes('prepared\n')) break;
    }
    assert.ok(output.includes('prepared\n'), 'writer exited before preparation');
    assert.throws(() => openTrackingStore(directory), /store_locked/);
    child.kill('SIGKILL');
    await exit;
    const recovered = openTrackingStore(directory);
    try { assert.equal(recovered.records['remote-call'].status, 'write_unknown'); }
    finally { recovered.close(); }
  } finally { child.kill(); rmSync(directory, { recursive: true, force: true }); }
});

// The two provider writes overlap. The losing close reason is visible only in
// GitHub's timeline, even though updatedAt and both final snapshots agree.
function syncedPair(t) {
  const f = fixture();
  t.after(() => f.close());
  const at = '2025-03-01T12:00:01Z';
  const closed = (key, stateReason) => ({ __typename: 'ClosedEvent', id: key, createdAt: at, stateReason });
  const transition = (key, from, to) => ({ id: key, createdAt: at, fromStateId: id(from), toStateId: id(to) });
  const api = { github: [closed('a', 'NOT_PLANNED'), closed('b', 'COMPLETED')],
    linear: [transition('c', 3, 5)], writes: 0, closed, transition };
  const fetchImpl = async (url, init) => {
    const { query, variables } = JSON.parse(init.body ?? '{}');
    const changed = api.writes > 0;
    const updatedAt = changed ? at : '2025-03-01T12:00:00Z';
    const result = value => ({ ok: true, json: async () => value });
    if (url.endsWith('/user')) return result({ id: 123 });
    if (query?.includes('TrackingIssueHistory') || (query?.includes('TrackingActor') && variables?.id)) {
      api.queries ??= [];
      api.queries.push(query);
    }
    if (query?.includes('TrackingActor')) return result({ data: { viewer: { id: id(2) },
      issue: { id: id(7), team: { id: id(1) }, attachments: api.atWrite ?? attachments(issueLink) } } });
    if (query?.includes('mutation')) {
      api.writes++;
      return result({ data: { issueUpdate: { success: true } } });
    }
    const link = 'https://github.com/example/repo/issues/1';
    if (url === 'https://api.github.com/graphql') {
      api.onHistory?.();
      if (api.outage) return { ok: false, status: 503 };
      const timelineItems = api.page?.(variables) ?? { nodes: changed ? api.github : [], pageInfo: { hasPreviousPage: false } };
      return result({ data: { repository: { issue: { url: link, number: 1, updatedAt: api.githubRevision ?? updatedAt,
        state: changed ? 'CLOSED' : 'OPEN', stateReason: changed ? 'COMPLETED' : null, timelineItems } } } });
    }
    if (url.startsWith('https://api.github.com/')) return result({ number: 1, updated_at: updatedAt,
      repository_url: 'https://api.github.com/repos/example/repo', state: changed ? 'closed' : 'open', state_reason: changed ? 'completed' : null });
    return result({ data: { issue: { id: id(7), team: { id: id(1) }, state: { id: changed ? id(5) : id(3) },
      updatedAt, attachments: api.links ? api.links() : attachments(link),
      history: api.linearPage?.(variables) ?? { nodes: changed ? api.linear : [], pageInfo: { hasNextPage: false } } } } });
  };
  Object.assign(f.client, createTrackingClient(f.config, { fetchImpl, env: { GH_TOKEN: 'github', LINEAR_TOKEN: 'linear' },
    checkAuthority() { if (api.revoked) throw Error('tracking_authority_changed'); } }));
  return { ...f, api };
}

test('same-second competing closures survive convergence even with delayed Linear history', async t => {
  const { run, api } = syncedPair(t);
  api.linear = [];
  const receipt = await run();
  assert.equal(receipt.status, 'conflict');
  assert.equal(receipt.observed.github.reason, 'completed');
  assert.match(JSON.stringify(receipt.observed), /not_planned/);
  assert.equal((await run()).status, 'conflict');
  assert.equal((await run({ action: 'retry' })).status, 'conflict');
  assert.equal(api.writes, 1);
});

test('late evidence is checked on every poll, including after apparent convergence', async t => {
  const { run, api } = syncedPair(t);
  const both = api.github;
  api.github = both.slice(1);
  let polls = 0;
  api.onHistory = () => { if (api.writes && ++polls === 2) api.github = both; };
  assert.equal((await run()).status, 'conflict');
  assert.equal(polls, 2);
  assert.equal(api.writes, 1);
});

test('missing Linear history stays uncertain until a duplicate intent sees both transitions', async t => {
  const { run, api } = syncedPair(t);
  api.github.shift();
  api.linear = [];
  assert.equal((await run()).status, 'observation_unavailable');
  api.linear = [api.transition('d', 6, 5), api.transition('c', 3, 6)];
  assert.equal((await run()).status, 'conflict');
  assert.equal(api.writes, 1);
});

test('a fresh reconcile confirms delayed matching history without repeating either write', async t => {
  const { run, api } = syncedPair(t);
  api.github = [];
  assert.equal((await run()).status, 'observation_unavailable');
  api.github.push(api.closed('b', 'COMPLETED'));
  assert.equal((await run({ action: 'reconcile' })).status, 'synchronized');
  assert.equal(api.writes, 1);
});

test('history pages stop at the original event, even when entries share its timestamp', async t => {
  const { run, api } = syncedPair(t);
  const old = { __typename: 'ReopenedEvent', id: 'old', createdAt: api.github[0].createdAt };
  const visited = [];
  api.page = ({ cursor }) => {
    visited.push(cursor);
    if (!api.writes) return { nodes: [old], pageInfo: { hasPreviousPage: true, startCursor: 'unused' } };
    if (!cursor) return { nodes: api.github.slice(1), pageInfo: { hasPreviousPage: true, startCursor: 'older' } };
    return { nodes: [old, api.github[0]], pageInfo: { hasPreviousPage: false } };
  };
  assert.equal((await run()).status, 'conflict');
  assert.deepEqual(visited, [undefined, undefined, undefined, 'older']);
});

test('lost anchor, null close reason, broken chain and repeated cursor cannot certify success', async t => {
  for (const kind of ['missing', 'null', 'gap', 'cursor']) {
    const { run, api } = syncedPair(t);
    api.github.shift();
    if (kind === 'null') api.github[0].stateReason = null;
    if (kind === 'gap') api.linear = [api.transition('c', 6, 5)];
    if (kind === 'missing') api.page = () => ({ nodes: api.writes ? api.github : [
      { __typename: 'ReopenedEvent', id: 'gone', createdAt: api.github[0].createdAt }], pageInfo: { hasPreviousPage: false } });
    if (kind === 'cursor') api.page = ({ cursor }) => ({ nodes: api.writes ? [api.closed(cursor ?? 'one', 'COMPLETED')] : [],
      pageInfo: { hasPreviousPage: !!api.writes, startCursor: 'older' } });
    assert.equal((await run()).status, 'observation_unavailable', kind);
    assert.equal((await run({ action: 'retry' })).status, 'observation_unavailable', kind);
    assert.equal(api.writes, 1);
  }
});

test('missing baseline blocks a new mutation and revocation during history cannot commit success', async t => {
  const f = syncedPair(t);
  f.api.page = () => ({ nodes: [] });
  await assert.rejects(f.run(), /history_baseline_unavailable/);
  assert.equal(f.api.writes, 0);
  const g = syncedPair(t);
  g.api.onHistory = () => { if (g.api.writes) g.api.revoked = true; };
  await assert.rejects(g.run(), /authority_changed/);
  assert.equal(g.store.records['op-1'].status, 'write_unknown');
});

test('legacy pending receipt cannot retry or claim success, explicit retirement releases only that intent', async t => {
  const f = fixture();
  t.after(() => f.close());
  f.mirror = false;
  await f.run();
  const old = structuredClone(f.store.records['op-1']);
  delete old.before.activity;
  f.store.save(old);
  await assert.rejects(f.run({ action: 'retire' }), /review_required/);
  f.observed.github = { state: 'closed', reason: 'completed', revision: '3' };
  assert.equal((await f.run({ action: 'retry' })).status, 'observation_unavailable');
  await assert.rejects(f.run({ operationId: 'fresh' }), /pending_operation_exists/);
  assert.equal((await f.run({ action: 'retire' })).status, 'unverified');
  assert.equal((await f.run()).status, 'unverified');
  assert.equal((await f.run({ operationId: 'fresh' })).status, 'synchronized');
  assert.equal(f.store.records['op-1'].status, 'unverified');
  assert.equal(f.writes.length, 1);
});

test('a legacy terminal snapshot is retained without certifying or resending it', async t => {
  const f = fixture();
  t.after(() => f.close());
  await f.run();
  const old = structuredClone(f.store.records['op-1']);
  delete old.before.activity;
  f.store.save(old);
  const previous = structuredClone(f.store.records);
  assert.equal((await f.run()).status, 'unverified');
  assert.deepEqual(structuredClone(f.store.records), previous);
  assert.equal(f.writes.length, 1);
});

test('a changed row at the same baseline ID cannot disappear into the anchor', async t => {
  const { api, run } = syncedPair(t);
  api.page = () => ({ nodes: api.writes ? api.github : [
    { __typename: 'ReopenedEvent', id: 'a', createdAt: api.github[0].createdAt }], pageInfo: { hasPreviousPage: false } });
  assert.equal((await run()).status, 'observation_unavailable');
});

test('history outage before writing does not authorize a retry across a competing edit', async t => {
  const { api, run } = syncedPair(t);
  let reads = 0;
  api.page = () => ({ nodes: ++reads === 1 ? [] : reads === 2 ? null : api.github, pageInfo: { hasPreviousPage: false } });
  assert.equal((await run()).status, 'observation_unavailable');
  assert.equal((await run({ action: 'retry' })).status, 'conflict');
  assert.equal(api.writes, 0);
});

test('Linear scans past non-state entries and checks older pages for overwritten transitions', async t => {
  const { api, run } = syncedPair(t);
  const extra = { id: 'other', createdAt: api.github[0].createdAt, fromStateId: null, toStateId: null };
  api.github.shift();
  api.linearPage = ({ cursor }) => {
    if (!api.writes) return { nodes: [], pageInfo: { hasNextPage: false } };
    if (!cursor) return { nodes: [extra, api.transition('later', 6, 5)], pageInfo: { hasNextPage: true, endCursor: 'earlier' } };
    return { nodes: [api.transition('first', 3, 6)], pageInfo: { hasNextPage: false } };
  };
  const result = await run();
  assert.equal(result.status, 'conflict');
  assert.deepEqual(result.observed.activity.linear.changes.map(c => c.state), [id(6), id(5)]);
});

test('exhausted history window returns uncertainty even when every visible close agrees', async t => {
  const { api, run, config } = syncedPair(t);
  let pages = 0;
  api.page = () => api.writes ? { nodes: [api.closed('close-' + ++pages, 'COMPLETED')],
    pageInfo: { hasPreviousPage: true, startCursor: 'page-' + pages } } : { nodes: [], pageInfo: { hasPreviousPage: false } };
  assert.equal((await run()).status, 'observation_unavailable');
  assert.equal(pages, config.pollAttempts * 3);
  assert.equal(api.writes, 1);
});

test('late Linear history older than its own baseline does not block the first write', async t => {
  const { run, api } = syncedPair(t);
  api.github.shift();
  const earlier = { ...api.transition('old', 4, 3), createdAt: '2025-03-01T11:59:59Z' };
  let reads = 0;
  api.linearPage = () => ({ nodes: ++reads === 1 ? [] : [...(api.writes ? api.linear : []), earlier],
    pageInfo: { hasNextPage: false } });
  const result = await run();
  assert.equal(result.status, 'synchronized');
  assert.equal(api.writes, 1);
  assert.equal(result.observed.activity.linear.changes.length, 1);
});

test('late GitHub rows use the GitHub baseline and keep competing closures at equal time', async t => {
  const { run, api } = syncedPair(t);
  api.githubRevision = '2025-03-01T12:00:01Z';
  const earlier = { ...api.closed('older', 'NOT_PLANNED'), createdAt: '2025-03-01T12:00:00Z' };
  let reads = 0;
  api.page = () => ({ nodes: ++reads === 1 ? [] : [earlier, ...(api.writes ? api.github : [])],
    pageInfo: { hasPreviousPage: false } });
  const result = await run();
  assert.equal(api.writes, 1);
  assert.equal(result.status, 'conflict');
  assert.deepEqual(result.observed.activity.github.changes.map(c => c.reason), ['not_planned', 'completed']);
});

test('an outage breaks consecutive tracker confirmation and cannot rearm a source write', async t => {
  const f = fixture();
  t.after(() => f.close());
  f.config.pollAttempts = 1;
  assert.ok((await f.run()).confirming);
  const read = f.client.read;
  f.client.read = async () => { throw Error('offline'); };
  const unavailable = await f.run();
  assert.equal(unavailable.confirming, undefined);
  assert.equal(unavailable.sourceObserved, true);
  f.client.read = read;
  assert.equal((await f.run()).status, 'sync_pending');
  f.observed = structuredClone(unavailable.before);
  assert.equal((await f.run({ action: 'retry' })).status, 'conflict');
  assert.equal(f.writes.length, 1);
});

test('an unavailable retry preflight cannot carry confirmation across a failed sample', async t => {
  const { run, config, api } = syncedPair(t);
  config.pollAttempts = 1;
  api.github.shift();
  assert.ok((await run()).confirming);
  api.outage = true;
  const gap = await run({ action: 'retry' });
  assert.equal(gap.status, 'observation_unavailable');
  assert.equal(gap.confirming, undefined);
  assert.equal(gap.sourceObserved, true);
  api.outage = false;
  assert.equal((await run()).status, 'sync_pending');
  assert.equal((await run()).status, 'synchronized');
  assert.equal(api.writes, 1);
});

test('a matching transition older than the baseline cannot verify a new change', async t => {
  const { run, api } = syncedPair(t);
  api.github.shift();
  api.linear[0].createdAt = '2025-03-01T11:59:59.999Z';
  assert.equal((await run()).status, 'observation_unavailable');
  assert.equal(api.writes, 1);
});

const uncertainLinks = {
  duplicate: attachments(issueLink, issueLink),
  repeatedSlash: attachments(issueLink, 'https://github.com/example//repo/issues/2'),
  alternate: attachments(issueLink, 'https://GitHub.com/example/repo/%69ssues/2#event'),
  second: attachments(issueLink, issueLink + '2'),
  unrelatedRepository: attachments(issueLink, 'https://github.com/other/repo/issues/9'),
  truncated: { ...attachments(issueLink), pageInfo: { hasNextPage: true } },
  missingPage: { nodes: [{ url: issueLink }] },
  malformedPage: { ...attachments(issueLink), pageInfo: { hasNextPage: 'false' } },
  malformedNode: attachments(issueLink, null),
};

for (const [name, links] of Object.entries(uncertainLinks)) {
  test('changed Linear attachments deny set and retry before either can write: ' + name, async t => {
    const { api, run, store } = syncedPair(t);
    let reads = 0;
    api.links = () => ++reads === 1 ? attachments(issueLink) : links;
    await assert.rejects(run(), /tracking_pair_mismatch/);
    assert.equal(store.records['op-1'].status, 'prepared');
    await assert.rejects(run({ action: 'retry' }), /tracking_pair_mismatch/);
    assert.equal(api.writes, 0);
  });
}

test('inspect and direct status writes require complete, unique evidence for both sources', async t => {
  const f = fixture();
  t.after(() => f.close());
  for (const links of Object.values(uncertainLinks)) {
    const { client, calls } = apiFixture(f.config, { linear: { attachments: links } });
    const task = f.config.tasks[0];
    await assert.rejects(client.read(task), /tracking_pair_mismatch/);
    for (const source of ['linear', 'github'])
      await assert.rejects(client.write(task, source, desiredStatus(f.config, 'done')), /tracking_pair_mismatch/);
    assert.ok(calls.every(c => c.init.method !== 'PATCH' && !c.init.body?.includes('mutation')));
  }
});

test('an unrelated attachment and a pull request leave the single canonical issue usable', async t => {
  const { api, run } = syncedPair(t);
  api.github.shift();
  api.links = () => attachments('https://example.org/reference', issueLink, 'https://github.com/example/repo/pull/1');
  assert.equal((await run()).status, 'synchronized');
  assert.equal(api.writes, 1);
});

test('GitHub issue lists and creation forms are references during status tracking', async t => {
  const { api, run } = syncedPair(t);
  api.github.shift();
  const root = 'https://github.com/example/repo/issues/';
  api.atWrite = attachments(issueLink, root, root + 'new?template=bug.yml', root + 'new/choose');
  api.links = () => api.atWrite;
  assert.equal((await run()).status, 'synchronized');
  assert.equal(api.writes, 1);
});

test('ambiguous post-write readback cannot settle or replay a write after a later history page', async t => {
  const { api, run, store } = syncedPair(t);
  api.github.shift();
  let page = 0;
  api.links = () => api.writes && ++page > 1 ? uncertainLinks.second : attachments(issueLink);
  api.linearPage = ({ cursor }) => api.writes && !cursor
    ? { nodes: api.linear, pageInfo: { hasNextPage: true, endCursor: 'older' } }
    : { nodes: [], pageInfo: { hasNextPage: false } };
  await assert.rejects(run(), /tracking_pair_mismatch/);
  assert.equal(store.records['op-1'].status, 'write_unknown');
  await assert.rejects(run({ action: 'reconcile' }), /tracking_pair_mismatch/);
  await assert.rejects(run({ action: 'retry' }), /tracking_pair_mismatch/);
  assert.equal(api.writes, 1);
});

test('final account check catches a second issue added after a valid preflight', async t => {
  const { api, run } = syncedPair(t);
  api.atWrite = uncertainLinks.second;
  const result = await run();
  assert.equal(result.error, 'tracking_pair_mismatch');
  assert.equal(api.writes, 0);
  assert.equal(api.queries.length, 3);
  for (const query of api.queries)
    assert.match(query, /attachments\(first:100\)\s*\{\s*nodes\s*\{\s*url\s*\}\s*pageInfo\s*\{\s*hasNextPage/);
});
