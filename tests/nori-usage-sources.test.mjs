import { beginUsage } from '../plugins/rein-cmo/direct-usage.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, chmodSync, cpSync, rmSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import test from 'node:test';
import { collectNoriUsageSources, coverageSummary, exportNoriUsage, refreshNoriUsage, safeFailure } from '../scripts/nori-usage-sources.mjs';
import { calendarDayBounds, collectMagpieUsage } from '../scripts/daily-agent-receipt.mjs';

const bounds = calendarDayBounds({ date: '2026-11-05' });
const time = '2026-11-05T10:00:00.000Z';
const now = new Date('2026-11-06T12:00:00Z');
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'nori-sources-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function event(id, provider = 'bailian', extra = {}) {
  return { type: 'message', id, timestamp: time, parentId: null,
    message: { role: 'assistant', provider, model: 'qwen3.8-flash', timestamp: Date.parse(time),
      content: [{ type: 'text', text: 'SENSITIVE-BODY' }], usage: { input: 10, output: 2, cacheRead: 5, cacheWrite: 1 }, ...extra } };
}
function profile(root, agents) {
  mkdirSync(join(root, 'state'), { recursive: true });
  const registry = new DatabaseSync(join(root, 'state/openclaw.sqlite'));
  registry.exec('CREATE TABLE agent_databases(agent_id TEXT,path TEXT)');
  for (const [id, entries] of Object.entries(agents)) {
    const directory = join(root, 'agents', id, 'agent'); mkdirSync(directory, { recursive: true });
    const file = join(directory, 'openclaw-agent.sqlite');
    registry.prepare('INSERT INTO agent_databases VALUES (?,?)').run(id, `agents/${id}/agent/openclaw-agent.sqlite`);
    const database = new DatabaseSync(file);
    database.exec('CREATE TABLE transcript_events(session_id TEXT,seq INTEGER,event_json TEXT,created_at INTEGER,event_zstd BLOB,event_utf8_bytes INTEGER,navigation_json TEXT)');
    entries.forEach((item, i) => {
      const body = JSON.stringify(item.event ?? item), bytes = Buffer.from(body);
      database.prepare('INSERT INTO transcript_events VALUES (?,?,?,?,?,?,?)').run('stable-session', i + 1,
        item.compressed ? null : body, Date.parse(time), item.compressed ? zstdCompressSync(bytes) : null,
        item.compressed ? bytes.length : null, item.compressed ? '{"version":1}' : null);
    });
    database.close();
  }
  registry.close();
}
function nativeService() {
  const reported = new Map(), requests = [], gateway = [];
  const fetchImpl = async (url, options = {}) => {
    url = new URL(url); requests.push({ url, ...options });
    assert.equal(url.pathname, '/v1/magpie/usage/requests');
    if (options.method === 'POST') {
      let accepted = 0, skipped = 0;
      for (const row of JSON.parse(options.body)) {
        assert.equal('cost' in row, false); assert.equal('priced' in row, false);
        if (reported.has(row.rid)) skipped++;
        else { reported.set(row.rid, { ...row, source: 'reported', priced: !['auto', 'Unknown model'].includes(row.model), cost: row.model === 'auto' ? 0 : 0.42 }); accepted++; }
      }
      return new Response(JSON.stringify({ accepted, skipped }));
    }
    const [start, end] = url.searchParams.get('period').split('..');
    const all = url.searchParams.get('via') === 'through' ? gateway : [...reported.values()].filter(row => {
      const date = new Date(row.t).toISOString().slice(0, 10);
      return date >= start && date <= end;
    });
    const offset = Number(url.searchParams.get('offset'));
    return new Response(JSON.stringify({ rows: all.slice(offset, offset + 500), total: all.length, offset }));
  };
  return { reported, requests, gateway, fetchImpl };
}

test('a profile can pin a second registered database for the same agent without trusting sibling files', async t => {
  const base = realpathSync(fixture(t)), root = join(base, 'slack'), other = join(base, 'custom');
  profile(root, { cmo: [event('shared'), event('default')] });
  profile(other, { cmo: [event('shared'), event('custom')], sibling: [event('unrelated')] });
  const file = join(other, 'agents/cmo/agent/openclaw-agent.sqlite');
  const registry = new DatabaseSync(join(root, 'state/openclaw.sqlite'));
  t.after(() => registry.close());
  registry.prepare('INSERT INTO agent_databases VALUES (?,?)').run('cmo', file);
  const source = { id: 'slack', root };
  const collect = () => collectNoriUsageSources({ config: { profiles: [source] }, bounds, readNativePrices: false });
  assert.equal((await collect()).coverage.complete, false);
  source.externalAgentDatabases = { cmo: file };
  const result = await collect();
  assert.equal(result.coverage.complete, true);
  assert.equal(result.rows.length, 3);
  assert.equal(result.coverage.sources[0].duplicates, 1);
  const update = registry.prepare('UPDATE agent_databases SET agent_id=?, path=? WHERE rowid=2');
  update.run('another', file);
  assert.equal((await collect()).coverage.complete, false);
  const sibling = join(other, 'agents/sibling/agent/openclaw-agent.sqlite');
  update.run('cmo', sibling);
  assert.equal((await collect()).coverage.complete, false);
  const link = join(other, 'alias.sqlite');
  symlinkSync(sibling, link);
  source.externalAgentDatabases.cmo = link;
  update.run('cmo', link);
  assert.equal((await collect()).coverage.complete, false);
});

test('all dynamic agent DBs, compressed events and historical branches count; gateway routes and copied profiles dedupe', async t => {
  const root = fixture(t), original = join(root, 'slack'), copy = join(root, 'copy');
  profile(original, { main: [event('e1'), { event: event('e2'), compressed: true }, event('gateway', 'rein-magpie')],
    'new-agent': [event('e3', 'bailian', { responseId: 'provider-response-3' })] });
  cpSync(original, copy, { recursive: true });
  const config = { profiles: [{ id: 'slack', root: original }, { id: 'copied-profile', root: copy }],
    gatewayProviderIds: ['rein-magpie'], providerAliases: { bailian: 'bailian-token-plan' } };
  const result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 3); assert.equal(result.coverage.complete, true);
  assert.equal(result.rows.reduce((n, row) => n + row.in + row.out + row.cache_read + row.cache_write, 0), 54);
  assert.equal(result.coverage.sources[0].agents, 2);
  assert.equal(result.coverage.sources[1].duplicates, 3);
  assert.equal(result.coverage.sources[0].excludedGateway, 1);
  assert.ok(result.rows.every(row => row.provider === 'bailian-token-plan'));
  assert.doesNotMatch(JSON.stringify(result), /SENSITIVE-BODY|provider-response-3|stable-session|openclaw-agent.sqlite/);
  assert.ok(result.rows.every(row => /^nori-usage:[a-f0-9]{64}$/.test(row.rid)));
});

test('shared stable identity with conflicting accounting flags incomplete and blocks refresh without writes', async t => {
  const root = fixture(t), first = join(root, 'first'), second = join(root, 'second');
  profile(first, { main: [event('same-id')] });
  profile(second, { main: [event('same-id', 'bailian', { usage: { input: 99, output: 2 } })] });
  const config = { profiles: [{ id: 'first', root: first }, { id: 'second', root: second }] };
  const result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  // Do not retain the first disputed copy as a known charge.
  assert.equal(result.rows.length, 0); assert.equal(result.coverage.identityConflicts, 1); assert.equal(result.coverage.complete, false);
  const native = nativeService();
  await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl }), /Incomplete owned usage coverage/);
  assert.equal(native.requests.filter(request => request.method === 'POST').length, 0);
});

test('same body/tokens with distinct event IDs remains distinct; known response match suppresses gateway overlap', async t => {
  const root = fixture(t); profile(root, { main: [event('first'), event('second'), event('third', 'bailian', { responseId: 'already-gateway' })] });
  const result = await collectNoriUsageSources({ config: { profiles: [{ id: 'slack', root }] }, bounds,
    gatewayResponseIds: [{ provider: 'bailian', responseId: 'already-gateway' }], readNativePrices: false });
  assert.equal(result.rows.length, 2); assert.equal(result.coverage.sources[0].excludedGateway, 1);
});

test('missing roots, corrupt compressed payloads and no configured scopes never claim complete coverage', async t => {
  const root = fixture(t); profile(root, { main: [{ event: event('broken'), compressed: true }] });
  const database = new DatabaseSync(join(root, 'agents/main/agent/openclaw-agent.sqlite'));
  database.exec("UPDATE transcript_events SET event_zstd=x'010203'"); database.close();
  for (const config of [{}, { profiles: [{ id: 'missing', root: join(root, 'missing') }] }, { profiles: [{ id: 'broken', root }] }]) {
    const result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
    assert.equal(result.coverage.complete, false);
  }
});

function codexJournal(root, file, { cwd, thread = 'owned-thread', originator = 'acpx', model = 'gpt-5.4-mini', events = [], withContext = true } = {}) {
  mkdirSync(join(root, 'sessions/2026/11/05'), { recursive: true });
  const header = { type: 'session_meta', timestamp: time, payload: { cwd, id: thread, originator, model_provider: 'pilot-openai', source: originator === 'acpx' ? 'vscode' : 'cli' } };
  const context = { type: 'turn_context', timestamp: time, payload: { turn_id: 'turn-1', model } };
  writeFileSync(join(root, 'sessions/2026/11/05', file), [header, ...(withContext ? [context] : []), ...events].map(value => JSON.stringify(value)).join('\n') + '\n');
}
const counters = (input, cached, output) => ({ input_tokens: input, cached_input_tokens: cached, output_tokens: output, cache_write_input_tokens: 0, reasoning_output_tokens: 1 });
const record = (response, usage) => ({ type: 'token_usage_record', timestamp: time, payload: { response_id: response, turn_id: 'turn-1', usage } });
const cumulative = (usage, timestamp = time) => ({ type: 'event_msg', timestamp, payload: { type: 'token_count', info: { total_token_usage: usage, last_token_usage: counters(9999, 0, 999) } } });

test('owned acpx Codex per-call records beat repeated cumulative snapshots, dedupe copied files and exclude standalone CLI', async t => {
  const root = fixture(t);
  const observations = [record('response-a', counters(100, 80, 10)), cumulative(counters(100, 80, 10)),
    record('response-b', counters(50, 20, 5)), cumulative({ ...counters(150, 100, 15), reasoning_output_tokens: 2 })];
  codexJournal(root, 'a.jsonl', { events: observations }); codexJournal(root, 'copy.jsonl', { events: observations });
  codexJournal(root, 'desktop.jsonl', { thread: 'not-nori', originator: 'codex_cli_rs', events: [record('standalone', counters(999, 0, 99))] });
  codexJournal(root, 'guardian.jsonl', { thread: 'guardian', model: 'codex-auto-review', events: [record('guardian-response', counters(20, 5, 3))] });
  const config = { codexRoots: [{ id: 'acp-pilot', root, originators: ['acpx'], providerAliases: { 'pilot-openai': 'openai' } }] };
  const result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 3); assert.equal(result.coverage.complete, true);
  assert.equal(result.rows.filter(row => row.model === 'gpt-5.4-mini').reduce((n, row) => n + row.in, 0), 50);
  assert.equal(result.rows.filter(row => row.model === 'gpt-5.4-mini').reduce((n, row) => n + row.cache_read, 0), 100);
  assert.equal(result.coverage.sources[0].excludedUnowned, 1);
  assert.equal(result.rows.find(row => row.model === 'codex-auto-review').priced, false);
  assert.doesNotMatch(JSON.stringify(result), /response-a|response-b|guardian-response|not-nori|owned-thread/);
});

test('legacy Codex fallback uses cumulative deltas including a reset, never last_token_usage', async t => {
  const root = fixture(t);
  codexJournal(root, 'legacy.jsonl', { events: [cumulative(counters(10, 2, 1)), cumulative(counters(30, 5, 3), '2026-11-05T10:00:01Z'),
    cumulative(counters(4, 1, 1), '2026-11-05T10:00:02Z')] });
  const result = await collectNoriUsageSources({ config: { codexRoots: [{ id: 'acp', root }] }, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows.reduce((n, row) => n + row.in + row.cache_read, 0), 34);
  assert.equal(result.rows.reduce((n, row) => n + row.out, 0), 4);
});

test('protected aggregate export validates uid, freshness, interval and permissions without exposing transcript IDs', async t => {
  const root = fixture(t), source = join(root, 'profile'); profile(source, { main: [event('e')] });
  const exported = await exportNoriUsage({ config: { sourceId: 'owned-export', profiles: [{ id: 'slack', root: source }] }, bounds, fetchImpl: nativeService().fetchImpl, now });
  const path = join(root, 'export.json'); writeFileSync(path, JSON.stringify(exported), { mode: 0o600 });
  const input = { id: 'owned-export', path, expectedUid: process.getuid(), maxAgeHours: 1 };
  const result = await collectNoriUsageSources({ config: { imports: [input] }, bounds, now, readNativePrices: false });
  assert.equal(result.rows.length, 1); assert.equal(result.coverage.complete, true);
  for (const changed of [{ expectedUid: process.getuid() + 1 }, { maxAgeHours: 0.00001 }]) {
    const result = await collectNoriUsageSources({ config: { imports: [{ ...input, ...changed }] }, bounds,
      now: new Date(now.getTime() + 60_000), readNativePrices: false });
    assert.equal(result.coverage.complete, false); assert.equal(result.rows.length, 0);
  }
  chmodSync(path, 0o666);
  assert.equal((await collectNoriUsageSources({ config: { imports: [input] }, bounds, now, readNativePrices: false })).coverage.complete, false);
});

test('mirror/runtime placeholders are not inference; ambiguous nonzero ACP aggregates flag a gap', async t => {
  const root = fixture(t);
  profile(root, { main: [event('actual'), event('mirror', 'openclaw', { model: 'delivery-mirror' }),
    event('empty-acp', 'openclaw', { model: 'acp-runtime', usage: { input: 0, output: 0 } })] });
  let result = await collectNoriUsageSources({ config: { profiles: [{ id: 'slack', root }] }, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 1); assert.equal(result.coverage.sources[0].excludedPlaceholders, 2);
  assert.equal(result.coverage.complete, true);
  const db = new DatabaseSync(join(root, 'agents/main/agent/openclaw-agent.sqlite'));
  db.prepare('INSERT INTO transcript_events VALUES (?,?,?,?,?,?,?)').run('stable-session', 4,
    JSON.stringify(event('unknown-acp', 'openclaw', { model: 'acp-runtime' })), Date.parse(time), null, null, null); db.close();
  result = await collectNoriUsageSources({ config: { profiles: [{ id: 'slack', root }] }, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 1); assert.equal(result.coverage.complete, false);
});

test('OpenClaw transcript artifacts (automation results, command replies, gateway injections) are not inference', async t => {
  const root = fixture(t), zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
  profile(root, { main: [event('actual'),
    event('cron-result', 'openclaw', { model: 'automation-result', api: 'openclaw-transcript', usage: zero }),
    event('command-reply', 'openclaw', { model: 'command', api: 'openclaw-transcript', usage: zero }),
    event('injected', 'openclaw', { model: 'gateway-injected', api: 'openai-responses', usage: zero }),
    event('no-usage', 'openclaw', { model: 'automation-result', api: 'openclaw-transcript', usage: undefined })] });
  const config = { profiles: [{ id: 'slack', root }] };
  let result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.deepEqual(result.rows.map(row => row.provider), ['bailian']);
  assert.equal(result.coverage.sources[0].excludedPlaceholders, 4); assert.equal(result.coverage.complete, true);
  const db = new DatabaseSync(join(root, 'agents/main/agent/openclaw-agent.sqlite'));
  db.prepare('INSERT INTO transcript_events VALUES (?,?,?,?,?,?,?)').run('stable-session', 9,
    JSON.stringify(event('metered-artifact', 'openclaw', { model: 'automation-result', api: 'openclaw-transcript' })), Date.parse(time), null, null, null); db.close();
  result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 1); assert.equal(result.coverage.complete, false);
  assert.match(result.coverage.sources[0].reason, /OpenClaw transcript artifact/);
});

test('Codex mid-turn model changes keep captured/explicit per-call identities; isolated exports perform no native requests', async t => {
  const root = fixture(t);
  codexJournal(root, 'switch.jsonl', { events: [record('before-switch', counters(10, 2, 1)),
    { type: 'turn_context', timestamp: time, payload: { turn_id: 'turn-1', model: 'gpt-6.1-sol' } },
    record('after-switch', counters(20, 3, 2)),
    { ...record('explicit-model', counters(30, 4, 3)), payload: { ...record('explicit-model', counters(30, 4, 3)).payload, model: 'gpt-6-astra' } }] });
  const exported = await exportNoriUsage({ config: { sourceId: 'owned', codexRoots: [{ id: 'acp', root }] }, bounds,
    fetchImpl: () => { throw new Error('Exporter must never call Magpie'); } });
  assert.deepEqual(exported.rows.map(row => row.model), ['gpt-5.4-mini', 'gpt-6.1-sol', 'gpt-6-astra']);
  assert.equal(exported.coverage.complete, true);
});

test('partially retained modern records versus cumulative evidence cannot claim complete or import', async t => {
  const root = fixture(t);
  codexJournal(root, 'partial.jsonl', { events: [record('one', counters(100, 80, 10)), cumulative(counters(150, 100, 15))] });
  const config = { codexRoots: [{ id: 'acp', root }] }, native = nativeService();
  const result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.equal(result.coverage.complete, false);
  assert.match(result.coverage.sources[0].reason, /do not reconcile/);
  await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl }), /Incomplete owned usage coverage/);
  assert.equal(native.requests.some(request => request.method === 'POST'), false);
});

test('protected import refuses a symlink and validates interval coverage', async t => {
  const root = fixture(t), path = join(root, 'export.json');
  const value = { schemaVersion: 1, sourceId: 'acp', exportedAt: now.toISOString(), interval: { start: time, end: bounds.end }, rows: [], coverage: { complete: true } };
  writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
  const config = { imports: [{ id: 'acp', path, expectedUid: process.getuid(), maxAgeHours: 1 }] };
  assert.equal((await collectNoriUsageSources({ config, bounds, now, readNativePrices: false })).coverage.complete, false);
  value.interval.start = bounds.start; writeFileSync(path, JSON.stringify(value));
  const link = join(root, 'link.json'); symlinkSync(path, link); config.imports[0].path = link;
  assert.equal((await collectNoriUsageSources({ config, bounds, now, readNativePrices: false })).coverage.complete, false);
});

test('export CLI executes audited module from stdin with core imports only', t => {
  const root = fixture(t), configPath = join(root, 'export-config.json');
  codexJournal(root, 'owned.jsonl', { events: [record('one', counters(20, 5, 2))] });
  writeFileSync(configPath, JSON.stringify({ sourceId: 'acp', codexRoots: [{ id: 'acp', root }] }));
  const result = spawnSync(process.execPath, ['--input-type=module', '-', 'export', '--export-config', configPath,
    '--start', bounds.start, '--end', bounds.end], { input: readFileSync(new URL('../scripts/nori-usage-sources.mjs', import.meta.url)), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const exported = JSON.parse(result.stdout); assert.equal(exported.sourceId, 'acp'); assert.equal(exported.rows.length, 1);
  assert.doesNotMatch(result.stdout, /owned-thread|SENSITIVE|response_id/);
});

test('native loopback POST uses http without browser headers and keeps native authentication boundary intact', async t => {
  const root = fixture(t); profile(root, { main: [event('local')] });
  const reported = new Map(); let postCount = 0;
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    response.setHeader('content-type', 'application/json');
    if (request.method === 'POST') {
      assert.equal(request.headers['sec-fetch-mode'], undefined); postCount++;
      const chunks = []; request.on('data', chunk => chunks.push(chunk)); request.on('end', () => {
        for (const row of JSON.parse(Buffer.concat(chunks))) reported.set(row.rid, { ...row, source: 'reported', priced: true, cost: 0.5 });
        response.end(JSON.stringify({ accepted: 1, skipped: 0 }));
      });
    } else {
      const rows = url.searchParams.get('via') === 'reported' ? [...reported.values()] : [];
      response.end(JSON.stringify({ rows, total: rows.length, offset: 0 }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const result = await refreshNoriUsage({ config: { profiles: [{ id: 'slack', root }] }, bounds,
    magpieUrl: `http://127.0.0.1:${server.address().port}` });
  assert.equal(postCount, 1); assert.equal(result.rows[0].cost, 0.5);
});

function addArchiveTables(database) {
  database.exec(`CREATE TABLE session_transcript_archives(session_id TEXT,generation TEXT,encoding TEXT,archive_sha256 TEXT,created_at INTEGER,archive_blob BLOB);
    CREATE TABLE session_transcript_cold_archives(session_id TEXT,generation TEXT,archive_name TEXT,archive_sha256 TEXT,event_count INTEGER,raw_bytes INTEGER,archive_bytes INTEGER,last_seq INTEGER,archived_at INTEGER,storage TEXT,archive_blob BLOB)`);
}
const sha = value => createHash('sha256').update(value).digest('hex');
function resetArchive(database, sessionId, items, encoding = 'identity', corrupt = false) {
  const text = [{ type: 'session', id: sessionId, version: 3, timestamp: time }, ...items].map(value => JSON.stringify(value)).join('\n') + '\n';
  const bytes = encoding === 'zstd' ? zstdCompressSync(Buffer.from(text)) : Buffer.from(text);
  database.prepare('INSERT INTO session_transcript_archives VALUES (?,?,?,?,?,?)').run(sessionId, `generation-${sessionId}`,
    encoding, corrupt ? '0'.repeat(64) : sha(bytes), Date.parse(time), bytes);
}
function coldArchive(database, root, sessionId, items, storage, overrides = {}) {
  const events = items.map((item, index) => ({ seq: index + 1, event_json: JSON.stringify(item), created_at: Date.parse(time) }));
  const text = [{ kind: 'header', version: 1, sessionId, generation: `generation-${sessionId}` },
    ...events.map(row => ({ kind: 'event', row })), { kind: 'fts', row: { text: 'SENSITIVE-FTS' } }].map(item => JSON.stringify(item)).join('\n') + '\n';
  const bytes = zstdCompressSync(Buffer.from(text)), digest = sha(bytes), name = `${digest}.jsonl.zst`;
  if (storage === 'file') {
    const directory = join(root, 'agents/main/sessions/cold'); mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, name), bytes);
  }
  const value = { sessionId, generation: `generation-${sessionId}`, archive_name: name, archive_sha256: digest,
    event_count: events.length, raw_bytes: events.reduce((n, row) => n + Buffer.byteLength(row.event_json), 0) + Math.max(0, events.length - 1),
    archive_bytes: bytes.length, last_seq: events.length, archived_at: Date.parse(time), storage, archive_blob: storage === 'sqlite' ? bytes : null, ...overrides };
  database.prepare('INSERT INTO session_transcript_cold_archives VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(value.sessionId, value.generation,
    value.archive_name, value.archive_sha256, value.event_count, value.raw_bytes, value.archive_bytes, value.last_seq, value.archived_at, value.storage, value.archive_blob);
  return value;
}

test('read-only reset/deleted and cold sqlite/file archives preserve incurred usage and stable-identity deduplication', async t => {
  const root = fixture(t); profile(root, { main: [event('hot')] });
  const file = join(root, 'agents/main/agent/openclaw-agent.sqlite'), database = new DatabaseSync(file);
  addArchiveTables(database);
  resetArchive(database, 'reset-old', [event('reset-plain')]);
  resetArchive(database, 'reset-zstd', [event('reset-compressed')], 'zstd');
  coldArchive(database, root, 'cold-db', [event('cold-sqlite')], 'sqlite');
  coldArchive(database, root, 'cold-file', [event('cold-file')], 'file');
  // A concurrent/retained duplicate of a hot event must not add its cost twice.
  resetArchive(database, 'stable-session', [event('hot')]);
  database.close();
  const before = readFileSync(file);
  const result = await collectNoriUsageSources({ config: { profiles: [{ id: 'slack', root }] }, bounds, readNativePrices: false });
  assert.equal(result.coverage.complete, true); assert.equal(result.rows.length, 5);
  assert.equal(result.coverage.sources[0].archives, 5); assert.equal(result.coverage.sources[0].duplicates, 1);
  assert.deepEqual(readFileSync(file), before);
  assert.doesNotMatch(JSON.stringify(result), /SENSITIVE-BODY|SENSITIVE-FTS|cold-db|reset-old/);
});

test('corrupt digests, cold header/count/path mismatches and unsupported archive formats produce explicit gaps', async t => {
  for (const kind of ['digest', 'count', 'path', 'header', 'encoding']) {
    const root = join(fixture(t), kind); profile(root, { main: [event('hot')] });
    const database = new DatabaseSync(join(root, 'agents/main/agent/openclaw-agent.sqlite')); addArchiveTables(database);
    if (kind === 'digest') resetArchive(database, 'bad-digest', [event('archived')], 'identity', true);
    else if (kind === 'encoding') resetArchive(database, 'unsupported', [event('archived')], 'unsupported');
    else {
      coldArchive(database, root, 'bad-cold', [event('archived')], 'sqlite', kind === 'count' ? { event_count: 7 } :
        kind === 'path' ? { archive_name: '../outside.jsonl.zst' } : { generation: 'wrong-generation' });
    }
    database.close();
    const config = { profiles: [{ id: 'slack', root }] }, native = nativeService();
    const result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
    assert.equal(result.coverage.complete, false, kind);
    await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl }), /Incomplete owned usage coverage/);
    assert.equal(native.requests.some(request => request.method === 'POST'), false);
  }
});

test('repeated owned native reported RID is rejected before a POST or incomplete/negative accounting', async t => {
  const root = fixture(t); profile(root, { main: [event('owned')] });
  const config = { profiles: [{ id: 'slack', root }] };
  const row = (await collectNoriUsageSources({ config, bounds, readNativePrices: false })).rows[0];
  let posts = 0;
  const fetchImpl = async (url, options) => {
    if (options.method === 'POST') posts++;
    const rows = new URL(url).searchParams.get('via') === 'reported' ? [{ ...row, priced: true, cost: 1 }, { ...row, priced: true, cost: 1 }] : [];
    return new Response(JSON.stringify({ rows, total: rows.length, offset: 0 }));
  };
  await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl }), /Duplicate native reported usage identity/);
  await assert.rejects(collectNoriUsageSources({ config, bounds, fetchImpl }), /Duplicate native reported usage identity/);
  assert.equal(posts, 0);
});

test('unmetered direct inference flags a gap unless stable response/event has complete usage elsewhere', async t => {
  const root = fixture(t); profile(root, { main: [event('fragment', 'bailian', { responseId: 'same-response', usage: undefined }),
    event('complete', 'bailian', { responseId: 'same-response' }), event('routed', 'rein-magpie', { usage: undefined }),
    event('placeholder', 'openclaw', { model: 'delivery-mirror', usage: undefined })] });
  const config = { profiles: [{ id: 'slack', root }], gatewayProviderIds: ['rein-magpie'] };
  let result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 1); assert.equal(result.coverage.complete, true);
  const database = new DatabaseSync(join(root, 'agents/main/agent/openclaw-agent.sqlite'));
  database.prepare('INSERT INTO transcript_events VALUES (?,?,?,?,?,?,?)').run('stable-session', 5,
    JSON.stringify(event('unmetered-direct', 'bailian', { usage: undefined })), Date.parse(time), null, null, null); database.close();
  result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.equal(result.rows.length, 1); assert.equal(result.coverage.complete, false); assert.equal(result.coverage.sources[0].unmetered, 1);
  const native = nativeService();
  await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl }), /Incomplete owned usage coverage/);
  assert.equal(native.requests.some(request => request.method === 'POST'), false);
});

test('native refresh omits cost, prices unselected/guardian models natively and remains idempotent across collector restarts', async t => {
  const root = fixture(t); codexJournal(root, 'owned.jsonl', { events: [record('owned', counters(100, 50, 10))] });
  codexJournal(root, 'guardian.jsonl', { thread: 'guardian', model: 'codex-auto-review', events: [record('guardian', counters(20, 5, 3))] });
  const config = { codexRoots: [{ id: 'acp', root, providerAliases: { 'pilot-openai': 'openai' } }] };
  const native = nativeService();
  const preview = await collectNoriUsageSources({ config, bounds, fetchImpl: native.fetchImpl });
  assert.equal(preview.rows.every(row => !row.priced), true);
  assert.equal(native.requests.some(request => request.method === 'POST'), false);
  const first = await refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl });
  assert.equal(first.refresh.accepted, 2); assert.equal(first.rows.every(row => row.priced && row.cost === 0.42), true);
  const second = await refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl });
  assert.equal(second.refresh.accepted, 0); assert.equal(second.refresh.skipped, 2);
  assert.equal(native.reported.size, 2);
  assert.equal((await collectNoriUsageSources({ config, bounds, fetchImpl: native.fetchImpl })).rows.every(row => row.priced), true);
});

test('conflicting prior native RID blocks POST and unrelated reported usage never enters the receipt', async t => {
  const root = fixture(t); profile(root, { main: [event('owned')] });
  const config = { profiles: [{ id: 'slack', root }] }, native = nativeService();
  const expected = (await collectNoriUsageSources({ config, bounds, readNativePrices: false })).rows[0];
  native.reported.set(expected.rid, { ...expected, in: 999, source: 'reported', priced: true, cost: 1 });
  await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl }), /Conflicting native reported usage identity/);
  assert.equal(native.requests.some(request => request.method === 'POST'), false);
  native.reported.clear(); native.reported.set('not-owned', { ...expected, rid: 'not-owned', source: 'reported', priced: true, cost: 999 });
  const result = await collectNoriUsageSources({ config, bounds, fetchImpl: native.fetchImpl });
  assert.equal(result.rows.length, 1); assert.equal(result.rows[0].priced, false); assert.equal(result.rows[0].cost, 0);
});

test('receipt opt-in combines only native-owned supplement and gateway; served auto uses proven model', async t => {
  const root = fixture(t); profile(root, { main: [event('direct'), event('routed', 'rein-magpie')] });
  const config = { profiles: [{ id: 'slack', root }], gatewayProviderIds: ['rein-magpie'] }, native = nativeService();
  await refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl });
  native.gateway.push({ t: time, agent: 'openclaw', provider: 'bailian', model: 'auto', served: 'deepseek-v4.1-flash',
    in: 5, out: 2, cache_read: 0, cache_write: 0, priced: true, cost: 0.1, status: 200 });
  const result = await collectMagpieUsage({ date: bounds.date, sourcesConfig: config, fetchImpl: native.fetchImpl });
  assert.equal(result.totals.requests, 2); assert.equal(result.totals.estimatedCostUsd, 0.000003976);
  assert.equal(result.coverage.supplemental.complete, true);
  assert.equal(result.models.some(row => row.model === 'deepseek-v4.1-flash'), true);
  assert.doesNotMatch(JSON.stringify(result), /nori-usage:|SENSITIVE-BODY|stable-session/);
});

// #379: OpenClaw 2026.11 cold storage keeps each archived event as a transcript_events row with both
// payload columns NULL; the payload lives in the session's cold archive.
test('OpenClaw 2026.11 cold-storage stub rows are covered by their cold archive and counted once', async t => {
  const root = fixture(t); profile(root, { main: [event('hot')] });
  const database = new DatabaseSync(join(root, 'agents/main/agent/openclaw-agent.sqlite')); addArchiveTables(database);
  coldArchive(database, root, 'cold-session', [event('archived-1'), event('archived-2')], 'file');
  for (const seq of [1, 2]) database.prepare('INSERT INTO transcript_events VALUES (?,?,?,?,?,?,?)').run('cold-session', seq, null, Date.parse(time), null, null, null);
  database.close();
  const result = await collectNoriUsageSources({ config: { profiles: [{ id: 'slack', root }] }, bounds, readNativePrices: false });
  assert.equal(result.coverage.complete, true, JSON.stringify(result.coverage.sources));
  assert.equal(result.rows.length, 3, 'one hot event plus two archived events, stubs add nothing');
  assert.equal(result.coverage.sources[0].archives, 1);
});

test('cold-storage stubs without a readable cold archive are an explicit gap, and refresh says which source', async t => {
  const root = fixture(t); profile(root, { main: [event('hot')] });
  const database = new DatabaseSync(join(root, 'agents/main/agent/openclaw-agent.sqlite')); addArchiveTables(database);
  database.prepare('INSERT INTO transcript_events VALUES (?,?,?,?,?,?,?)').run('lost-session', 1, null, Date.parse(time), null, null, null);
  database.close();
  const config = { profiles: [{ id: 'slack', root }] }, native = nativeService();
  const result = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
  assert.equal(result.coverage.complete, false);
  assert.equal(result.coverage.sources[0].reason, 'Cold-storage transcript rows lack a readable cold archive');
  const error = await refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl }).then(() => assert.fail('must refuse'), e => e);
  assert.equal(native.requests.some(request => request.method === 'POST'), false);
  assert.equal(safeFailure(error), 'Nori usage export failed: Incomplete owned usage coverage; refresh refused [slack=partial (Cold-storage transcript rows lack a readable cold archive)].');
});

test('failure text names only fixed messages, source ids, statuses and reasons', () => {
  assert.equal(safeFailure(new Error('ENOENT: /home/ubuntu/secret.json')), 'Nori usage export failed; inspect source configuration and coverage.');
  assert.equal(coverageSummary({ sources: [{ id: 'ok', status: 'complete' }, { id: 'a/../b c', status: 'partial', reason: 'Invalid usage metadata' }] }),
    'a..bc=partial (Invalid usage metadata)');
});

test('standalone CLI is project scoped, priced per call and deduplicated against the gateway', async t => {
  const root = fixture(t), originator = 'codex_exec';
  const events = [record('a', counters(100, 80, 10)), record('b', counters(300000, 10000, 20))];
  codexJournal(root, 'my.jsonl', { cwd: '/work/nori/sub', originator, events, model: 'gpt-6.2-sol' });
  codexJournal(root, 'other.jsonl', { cwd: '/work/nori-other', originator, events: [record('c', counters(99, 9, 9))] });
  const config = { codexRoots: [{ id: 'standalone', root, projectRoot: '/work/nori', originators: [originator],
    providerAliases: { 'pilot-openai': 'openai' } }] };
  const native = nativeService();
  native.gateway.push({ t: time, response_id: 'a', agent: 'openclaw', provider: 'openai', model: 'gpt-6.2-sol',
    in: 20, out: 10, cache_read: 80, cache_write: 0, priced: true, cost: 10, status: 200 });
  const result = await collectMagpieUsage({ date: bounds.date, sourcesConfig: config, fetchImpl: native.fetchImpl });
  assert.equal(result.totals.totalTokens, 300130);
  assert.equal(result.totals.estimatedCostUsd, 1.162448);
  assert.equal(result.activities[0].agent, 'nori:standalone:cli');
  assert.equal(result.activities[0].totalTokens, 300020);
  assert.equal(result.coverage.supplemental.sources[0].excludedUnowned, 1);
  assert.doesNotMatch(JSON.stringify(result), /work\/nori/);
});

test('gateway rate aliases preserve provider and model labels, including served auto and Google model paths', async t => {
  const root = fixture(t);
  profile(root, { main: [] });
  const config = { profiles: [{ id: 'slack', root }], providerAliases: { 'custom-route': 'google' } };
  const native = nativeService();
  const routes = [
    ['gemini', 'gemini-3.8-flash', 0.75],
    ['chatgpt-api', 'gpt-6.2-sol', 2],
    ['google', 'models/gemini-3.8-flash', 0.75],
    ['antigravity', 'gemini-3.8-flash', 0.75],
    ['codex', 'gpt-6.2-astra', 8],
    ['custom-route', 'gemini-3.8-flash', 0.75],
  ];
  for (const [provider, served] of routes) {
    native.gateway.push({ t: time, agent: 'openclaw', provider, model: 'auto', served,
      in: 1000, out: 0, cache_read: 0, cache_write: 0, priced: true, cost: 99, status: 200 });
  }
  const receipt = () => collectMagpieUsage({ date: bounds.date, sourcesConfig: config, fetchImpl: native.fetchImpl });
  const summary = await receipt();
  for (const [provider, model, rate] of routes) {
    const item = summary.models.find(row => row.provider === provider && row.model === model);
    assert.equal(item.estimatedCostUsd, rate / 1000, provider);
  }
  assert.equal(summary.totals.estimatedCostUsd, 0.013);
  delete config.providerAliases;
  const unknown = await receipt();
  assert.equal(unknown.totals.unpricedRequests, 1);
  assert.equal(unknown.totals.knownCostUsd, 0.01225);
});

for (const journal of [false, true]) {
  test('missing native reasoning accepts explicit CMO evidence, journal=' + journal, async t => {
    const root = realpathSync(fixture(t)), dbPath = join(root, 'editorial.sqlite');
    const config = { cmoUsage: { path: dbPath + '.usage.sqlite', expectedUid: process.getuid() } };
    const model = 'gpt-6.2-sol';
    const usage = { input_tokens: 11, cached_input_tokens: 0, output_tokens: 100 };
    if (journal) {
      codexJournal(root, 'one.jsonl', { model, events: [record('same', usage)] });
      config.codexRoots = [{ id: 'owned', root, originators: ['acpx'], providerAliases: { 'pilot-openai': 'openai' } }];
    } else {
      profile(root, { main: [event('turn', 'openai', { responseId: 'same', model, usage: {
        input: 11, output: 100, cacheRead: 0, cacheWrite: 0 } })] });
      config.profiles = [{ id: 'main', root }];
    }
    beginUsage(dbPath, 'codex-visual', 'openai', model, Date.parse(bounds.start))(null, {
      id: 'same', usage: { ...usage, reasoning_output_tokens: 10 } });
    const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
    assert.equal(result.coverage.identityConflicts, 0);
    assert.deepEqual(result.rows.map(row => row.reasoning), [10]);
    assert.equal(result.operations, undefined);
  });
}

for (const journal of [true, false]) {
  for (const [input, total] of [[11, 111], [11, 112], [undefined, 111], [undefined, 112]]) {
    test(`native total cross-checks the CMO turn without output, journal=${journal}, input=${input}, total=${total}`, async t => {
      const root = realpathSync(fixture(t)), dbPath = join(root, 'editorial.sqlite');
      const config = { cmoUsage: { path: dbPath + '.usage.sqlite', expectedUid: process.getuid() } };
      const model = 'gpt-6.2-sol';
      if (journal) {
        codexJournal(root, 'one.jsonl', { model, events: [record('same', { input_tokens: input, total_tokens: total })] });
        config.codexRoots = [{ id: 'owned', root, originators: ['acpx'], providerAliases: { 'pilot-openai': 'openai' } }];
      } else {
        profile(root, { main: [event('turn', 'openai', { responseId: 'same', model, usage: { input, totalTokens: total } })] });
        config.profiles = [{ id: 'main', root }];
      }
      beginUsage(dbPath, 'codex-visual', 'openai', model, Date.parse(bounds.start))(null, {
        id: 'same', usage: { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0 } });
      const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
      if (total === 111) {
        assert.equal(result.coverage.complete, true);
        assert.deepEqual([...result.rows, ...(result.operations ?? [])].map(row => row.out), [100]);
      } else {
        assert.equal(result.coverage.identityConflicts, 1);
        assert.equal(result.coverage.complete, false);
        assert.deepEqual(result.rows, []);
        const { fetchImpl, requests } = nativeService();
        await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
        assert.ok(requests.every(r => r.method !== 'POST'));
      }
    });
  }
}

for (const total_tokens of [111, 112]) {
  test('a Codex cache subset without input constrains a matched CMO response, total=' + total_tokens, async t => {
    const root = realpathSync(fixture(t)), dbPath = join(root, 'editorial.sqlite');
    const model = 'gpt-6.2-sol';
    const config = {
      cmoUsage: { path: dbPath + '.usage.sqlite', expectedUid: process.getuid() },
      codexRoots: [{ id: 'owned', root, originators: ['acpx'], providerAliases: { 'pilot-openai': 'openai' } }],
    };
    const usage = { cached_input_tokens: 4, output_tokens: 100, total_tokens };
    codexJournal(root, 'one.jsonl', { model, events: [record('same', usage)] });
    beginUsage(dbPath, 'codex-visual', 'openai', model, Date.parse(bounds.start))(null, {
      id: 'same', usage: { input_tokens: 11, output_tokens: 100, cached_input_tokens: 4 } });
    const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
    assert.equal(result.coverage.complete, total_tokens === 111);
    assert.equal(result.coverage.identityConflicts, Number(total_tokens !== 111));
    assert.deepEqual(result.rows, []);
    assert.deepEqual((result.operations ?? []).map(r => [r.in, r.cache_read, r.out]), total_tokens === 111 ? [[7, 4, 100]] : []);
    const standalone = await collectNoriUsageSources({ config: { codexRoots: config.codexRoots }, bounds, now, readNativePrices: false });
    assert.equal(standalone.coverage.complete, false);
    assert.deepEqual(standalone.rows, []);
  });
}

// OpenClaw reports uncached input. Codex includes cache reads and writes in
// input_tokens. Neither format adds reasoning to output a second time.
function nativeFixture(t, journal, observations) {
  const root = realpathSync(fixture(t)), model = 'gpt-6.2-sol';
  if (journal) {
    codexJournal(root, 'calls.jsonl', { model, events: observations.map(({ id = 'same', ...usage }) => record(id, usage)) });
    return { codexRoots: [{ id: 'owned', root, originators: ['acpx'], providerAliases: { 'pilot-openai': 'openai' } }] };
  }
  profile(root, { main: observations.map(({ id = 'same', ...usage }, i) =>
    event(String(i), 'openai', { responseId: id, model, usage })) });
  return { profiles: [{ id: 'main', root }] };
}

async function checkNative(config, expected) {
  const { fetchImpl, requests } = nativeService();
  const options = { config, bounds, now, fetchImpl };
  const result = await collectNoriUsageSources({ ...options, readNativePrices: false });
  const receipt = await collectMagpieUsage({ date: bounds.date, sourcesConfig: config, fetchImpl, now });
  assert.equal(receipt.coverage.supplemental.complete, !!expected);
  assert.equal(result.coverage.complete, !!expected);
  if (expected) {
    assert.deepEqual(result.rows.map(r => [r.in, r.cache_read, r.cache_write, r.out, r.reasoning]), [expected]);
    assert.equal(receipt.totals.totalTokens, expected.slice(0, 4).reduce((n, x) => n + x));
    assert.equal((await refreshNoriUsage(options)).refresh.accepted, 1);
  } else {
    assert.deepEqual(result.rows, []);
    assert.equal(receipt.totals.estimatedCostUsd, null);
    assert.equal(receipt.totals.knownCostUsd, 0);
    await assert.rejects(refreshNoriUsage(options), /refresh refused/);
  }
  assert.equal(requests.filter(r => r.method === 'POST').length, expected ? 1 : 0);
}

for (const journal of [false, true]) {
  const name = journal ? 'Codex' : 'OpenClaw';
  const usage = (input, output, total, reasoning, cache = false) => journal
    ? { input_tokens: input, output_tokens: output, total_tokens: total, reasoning_output_tokens: reasoning,
        ...(cache && { cached_input_tokens: 6, cache_write_input_tokens: 1 }) }
    : { input, output, totalTokens: total, reasoning, ...(cache && { cacheRead: 6, cacheWrite: 1 }) };
  const prompt = journal ? 11 : 4;
  for (const [label, observation, expected] of [
    ['complete', usage(11, 100, 111, 4), [11, 0, 0, 100, 4]],
    ['explicit zero', usage(11, 0, 11, 0), [11, 0, 0, 0, 0]],
    ['zero input', usage(0, 100, 100, 0), [0, 0, 0, 100, 0]],
    ['all explicit zero', usage(0, 0, 0, 0), [0, 0, 0, 0, 0]],
    ['input only', usage(11, undefined, 111)],
    ['output only', usage(undefined, 100, 111, 4)],
    ['missing even if total matches input', usage(11, undefined, 11)],
    ['missing even without total', usage(undefined, 100)],
    ['reasoning only', usage(undefined, undefined, undefined, 4)],
    ['total only', usage(undefined, undefined, 111)],
    ['total mismatch', usage(11, 100, 112, 4)],
    ['reasoning exceeds output', usage(11, 100, 111, 101)],
    ['unsafe sum', usage(Number.MAX_SAFE_INTEGER, 1)],
    ['cache counted once', usage(prompt, 100, 111, 4, true), [4, 6, 1, 100, 4]],
    ['cache with zero output', usage(prompt, 0, 11, 0, true), [4, 6, 1, 0, 0]],
    ['cache counted twice', usage(prompt, 100, 118, 4, true)],
    ['cache omitted from total', usage(prompt, 100, 104, 4, true)],
    ['cached with excessive reasoning', usage(prompt, 100, 111, 101, true)],
  ]) test(name + ' standalone ' + label, t => checkNative(nativeFixture(t, journal, [observation]), expected));

  for (const reverse of [false, true]) {
    test(name + ' joins only compatible counters before applying defaults, reverse=' + reverse, async t => {
      const parts = [usage(prompt, undefined, 111), usage(undefined, 100, undefined, 4, true)];
      await checkNative(nativeFixture(t, journal, reverse ? parts.reverse() : parts), [4, 6, 1, 100, 4]);
    });
    test(name + ' conflicting sparse fragment removes disputed charge, reverse=' + reverse, async t => {
      const parts = [usage(11, 100, 111), usage(undefined, undefined, 112)];
      await checkNative(nativeFixture(t, journal, reverse ? parts.reverse() : parts));
    });
  }
  test(name + ' different identities cannot supply each other’s missing counters', t =>
    checkNative(nativeFixture(t, journal, [usage(11), { ...usage(undefined, 100), id: 'another' }])));
}

test('compatible OpenClaw and ACP records share one inclusive prompt, without counting cache twice', async t => {
  const config = {
    ...nativeFixture(t, false, [{ input: 4, cacheRead: 6, cacheWrite: 1, totalTokens: 111 }]),
    ...nativeFixture(t, true, [{ input_tokens: 11, output_tokens: 100, reasoning_output_tokens: 4 }]),
  };
  await checkNative(config, [4, 6, 1, 100, 4]);
});

test('OpenClaw aliases preserve reasoning and reject contradictory counters', async t => {
  const values = { inputTokens: 4, cache_read: 6, cache_write: 1, outputTokens: 100, reasoningTokens: 4, totalTokens: 111 };
  await checkNative(nativeFixture(t, false, [values]), [4, 6, 1, 100, 4]);
  for (const conflict of [{ reasoning: 0 }, { input: 0 }, { total_tokens: 110 }, { cacheWrite1h: 2 }]) {
    await checkNative(nativeFixture(t, false, [{ ...values, ...conflict }]));
  }
});

test('a gap leaves unrelated complete usage visible but blocks the entire import', async t => {
  const config = nativeFixture(t, false, [{ input: 11, totalTokens: 111 }, { id: 'other', input: 2, output: 1 }]);
  const native = nativeService();
  const result = await exportNoriUsage({ config: { ...config, sourceId: 'owned' }, bounds, now });
  assert.deepEqual(result.rows.map(row => [row.in, row.out]), [[2, 1]]);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.coverage.sources[0].records, 1);
  assert.doesNotMatch(JSON.stringify(result), /SENSITIVE-BODY|stable-session|responseId/);
  await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl: native.fetchImpl }), /refresh refused/);
  assert.ok(native.requests.every(r => r.method !== 'POST'));
});

for (const [kind, usage] of [
  ['missing output', { input_tokens: 11, total_tokens: 111 }],
  ['total mismatch', { ...counters(11, 4, 100), total_tokens: 112 }],
  ['excessive reasoning', { ...counters(11, 4, 100), reasoning_output_tokens: 101 }],
]) test('legacy Codex checkpoint rejects ' + kind + ' before deriving a delta', async t => {
  const root = fixture(t);
  codexJournal(root, 'legacy.jsonl', { events: [cumulative(usage)] });
  await checkNative({ codexRoots: [{ id: 'acp', root }] });
});

test('an identified Codex call without usage cannot silently disappear', async t => {
  const root = fixture(t);
  codexJournal(root, 'one.jsonl', { events: [record('same', undefined)] });
  await checkNative({ codexRoots: [{ id: 'acp', root }] });
});

test('profile usage cannot override trusted dimensions or inject fields into the export', async t => {
  const config = nativeFixture(t, false, [{ input: 2, output: 3, model: 'PRIVATE', agent: 'PRIVATE',
    t: 'PRIVATE', provider: 'PRIVATE', unmetered: true, payload: 'PRIVATE' }]);
  const result = await exportNoriUsage({ config: { ...config, sourceId: 'owned' }, bounds, now });
  assert.equal(result.coverage.complete, true);
  assert.equal(result.rows.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});

test('a broken checkpoint cannot turn the next snapshot into an extra full charge', async t => {
  const root = fixture(t);
  codexJournal(root, 'legacy.jsonl', { events: [
    cumulative(counters(10, 2, 1)), cumulative({ input_tokens: 20 }, '2026-11-05T10:00:01Z'),
    cumulative(counters(30, 5, 3), '2026-11-05T10:00:02Z'),
    cumulative(counters(40, 9, 5), '2026-11-05T10:00:03Z'),
  ] });
  const result = await collectNoriUsageSources({ config: { codexRoots: [{ id: 'acp', root }] }, bounds, readNativePrices: false });
  assert.equal(result.coverage.complete, false);
  assert.deepEqual(result.rows.map(r => [r.in, r.cache_read, r.out]), [[8, 2, 1], [6, 4, 2]]);
});

test('missing reported output cannot confirm an explicit zero output', async t => {
  const config = nativeFixture(t, true, [{ input_tokens: 11, output_tokens: 0 }]);
  const native = nativeService();
  const [row] = (await collectNoriUsageSources({ config, bounds, readNativePrices: false })).rows;
  native.reported.set(row.rid, { ...row, out: undefined, source: 'reported' });
  await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl: native.fetchImpl }), /Conflicting native reported/);
  assert.ok(native.requests.every(r => r.method !== 'POST'));
});

for (const journal of [false, true]) {
  for (const id of ['   ', {}, 'bad\nkey', 'x'.repeat(513)]) {
    test('invalid response ID cannot join fragments, journal=' + journal + ', id=' + JSON.stringify(id).slice(0, 12), t => {
      const parts = journal ? [{ id, input_tokens: 11 }, { id, output_tokens: 100 }]
        : [{ id, input: 11 }, { id, output: 100 }];
      return checkNative(nativeFixture(t, journal, parts));
    });
  }
}

function checkpointFixture(t, events) {
  const root = fixture(t);
  codexJournal(root, 'checkpoints.jsonl', { events });
  return { codexRoots: [{ id: 'acp', root }] };
}

for (const key of ['reasoningTokens', 'reasoning_output_tokens']) {
  test('an omitted ' + key + ' cannot reset the cumulative prompt and output', async t => {
    const config = checkpointFixture(t, [
      cumulative({ input_tokens: 11, cached_input_tokens: 4, output_tokens: 100, [key]: 1 }),
      cumulative({ input_tokens: 22, cached_input_tokens: 8, output_tokens: 200 }, '2026-11-05T10:00:01Z'),
    ]);
    const { fetchImpl, reported } = nativeService();
    const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
    assert.equal(result.coverage.complete, true);
    assert.deepEqual([...reported.values()].map(r => [r.in, r.cache_read, r.out]), [[7, 4, 100], [7, 4, 100]]);
  });
}

test('an unrelated historical checkpoint conflict ends once the baseline is restored', async t => {
  const old = '2026-11-03T10:00:00Z';
  const config = checkpointFixture(t, [
    { ...record('old', counters(11, 4, 100)), timestamp: old },
    cumulative({ ...counters(11, 4, 100), total_tokens: 112 }, old),
    cumulative(counters(22, 8, 200), '2026-11-03T10:00:01Z'),
    { type: 'turn_context', timestamp: time, payload: { turn_id: 'today', model: 'gpt-5.4-mini' } },
    cumulative(counters(33, 12, 300)),
  ]);
  await checkNative(config, [7, 4, 0, 100, 0]);
});

for (const reverse of [false, true]) {
  test('cumulative comparison uses each response once after joining sparse copies, reverse=' + reverse, async t => {
    const usage = counters(11, 4, 100);
    const records = [record('same', { input_tokens: 11 }), record('same', usage)];
    const config = checkpointFixture(t, [...(reverse ? records.reverse() : records), cumulative(usage)]);
    await checkNative(config, [7, 4, 0, 100, 1]);
  });
}

test('distinct cumulative checkpoints with the same delta and timestamp corroborate two calls', async t => {
  const config = checkpointFixture(t, [record('one', counters(11, 4, 100)), cumulative(counters(11, 4, 100)),
    record('two', counters(11, 4, 100)), cumulative({ ...counters(22, 8, 200), reasoning_output_tokens: 2 })]);
  const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
  assert.equal(result.coverage.complete, true);
  assert.equal(result.rows.length, 2);
});

test('missing cumulative reasoning cannot contradict known per-call reasoning', async t => {
  const config = checkpointFixture(t, [
    record('one', counters(11, 4, 100)), cumulative(counters(11, 4, 100)),
    record('two', counters(11, 4, 100)), cumulative({ input_tokens: 22, cached_input_tokens: 8, output_tokens: 200 },
      '2026-11-05T10:00:01Z'),
  ]);
  const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
  assert.equal(result.coverage.complete, true);
  assert.deepEqual(result.rows.map(r => r.reasoning), [1, 1]);
});

test('a falling cache subset cannot reset the primary counters or become a fresh baseline', async t => {
  const config = checkpointFixture(t, [
    cumulative(counters(11, 4, 100)),
    cumulative({ input_tokens: 22, output_tokens: 200 }, '2026-11-05T10:00:01Z'),
    cumulative(counters(33, 8, 300), '2026-11-05T10:00:02Z'),
  ]);
  const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
  assert.equal(result.coverage.complete, false);
  assert.deepEqual(result.rows.map(r => [r.in, r.cache_read, r.out]), [[7, 4, 100]]);
});

function snapshot(input_tokens, output_tokens, reasoning_output_tokens) {
  return { input_tokens, output_tokens, reasoning_output_tokens };
}

for (const reasoning of [0, 1, 2, 90]) {
  test('missing reasoning fits only its own output, cumulative reasoning=' + reasoning, async t => {
    const config = checkpointFixture(t, [
      record('one', snapshot(11, 100, 0)), record('two', snapshot(11, 1)),
      cumulative(snapshot(22, 101, reasoning)),
    ]);
    const { fetchImpl, requests } = nativeService();
    if (reasoning <= 1) {
      const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
      assert.equal(result.refresh.accepted, 2);
    } else {
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
      assert.ok(requests.every(r => r.method !== 'POST'));
    }
  });
}

for (const last of [2, 3, 90]) {
  test('reasoning across an omitted checkpoint is bounded by intervening output, last=' + last, async t => {
    const config = checkpointFixture(t, [
      cumulative(snapshot(11, 100, 0)),
      cumulative(snapshot(22, 101), '2026-11-05T10:00:01Z'),
      cumulative(snapshot(33, 102, last), '2026-11-05T10:00:02Z'),
    ]);
    const { fetchImpl, requests } = nativeService();
    if (last === 2) {
      const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
      assert.equal(result.refresh.accepted, 3);
    } else {
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
      assert.ok(requests.every(r => r.method !== 'POST'));
    }
  });
}

for (const last of [undefined, 4]) {
  test('legacy-only equal deltas at one instant retain both transitions across copies, last=' + last, async t => {
    const events = [cumulative(snapshot(11, 100)), cumulative(snapshot(22, 200, last))];
    const config = checkpointFixture(t, events);
    codexJournal(config.codexRoots[0].root, 'copy.jsonl', { events });
    const { fetchImpl } = nativeService();
    const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
    assert.equal(result.refresh.accepted, 2);
    assert.equal(new Set(result.rows.map(row => row.rid)).size, 2);
    assert.equal(result.rows.reduce((n, r) => n + r.in + r.out, 0), 222);
    assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.skipped, 2);
  });
}

test('a changed reasoning split retains the prior reported key and refuses a second charge', async t => {
  const later = '2026-11-05T10:00:01Z';
  const config = checkpointFixture(t, [cumulative(snapshot(11, 100)), cumulative(snapshot(22, 200, 4), later)]);
  const { reported, fetchImpl, requests } = nativeService();
  const old = { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 4 };
  const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', later, old])).digest('hex');
  reported.set(rid, { rid, t: later, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
    in: 11, out: 100, cache_read: 0, cache_write: 0, reasoning: 4, priced: false, cost: 0, status: 200 });
  await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /Conflicting native reported/);
  assert.ok(requests.every(r => r.method !== 'POST'));
});

function sharedSpan(observations) {
  return observations.flatMap(([turn, reasoning, total], i) => {
    const timestamp = new Date(Date.parse(time) + i * 1000).toISOString();
    const call = record('step-' + i, snapshot(11, 1, reasoning));
    call.timestamp = timestamp;
    call.payload.turn_id = turn;
    return [{ type: 'turn_context', timestamp, payload: { turn_id: turn, model: 'gpt-5.4-mini' } }, call,
      cumulative(snapshot((i + 1) * 11, i + 1, total), timestamp)];
  });
}

for (const [a, b, valid] of [[0, 0, false], [1, 1, false], [0, 1, true], [1, 0, true], [undefined, 1, true]]) {
  test(`two turns must jointly fit shared cumulative reasoning, a=${a}, b=${b}`, async t => {
    const events = sharedSpan([['a', a], ['b', b, 1]]);
    const config = checkpointFixture(t, events);
    codexJournal(config.codexRoots[0].root, 'copy.jsonl', { events });
    if (!valid) return checkNative(config);
    const { fetchImpl } = nativeService();
    const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
    assert.equal(result.refresh.accepted, 2);
  });
}

test('a turn bridging two shared intervals cannot allocate the same output twice', async t => {
  const config = checkpointFixture(t, sharedSpan([['a', 0], ['b', 1, 1], ['b', 0], ['c', 0, 2]]));
  await checkNative(config);
});

test('a disputed checkpoint leaves an unrelated turn visible without retaining the disputed subtotal', async t => {
  const config = checkpointFixture(t, sharedSpan([['a', 0, 1], ['b', 0, 1]]));
  const { fetchImpl } = nativeService();
  const receipt = await collectMagpieUsage({ date: bounds.date, sourcesConfig: config, fetchImpl, now });
  assert.equal(receipt.coverage.supplemental.complete, false);
  assert.equal(receipt.totals.totalTokens, 12);
  assert.equal(receipt.totals.requests, 1);
});

for (const [first, valid] of [[1, true], [0, false]]) {
  test('interleaved turns respect each span even with matching grand totals, first=' + first, async t => {
    const config = checkpointFixture(t, sharedSpan([['a', 1], ['b', 0, first], ['a', 1], ['b', 0, 2]]));
    if (!valid) return checkNative(config);
    const { fetchImpl } = nativeService();
    assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 4);
  });
}

for (const copy of ['a.jsonl', 'z.jsonl']) {
  for (const valid of [false, true]) {
    test('a prefix copy cannot truncate shared reasoning, copy=' + copy + ', valid=' + valid, async t => {
      const events = sharedSpan([['a', 0], ['b', valid ? 1 : 0, 1]]);
      const config = checkpointFixture(t, events);
      codexJournal(config.codexRoots[0].root, copy, { events: events.slice(0, 3) });
      if (!valid) return checkNative(config);
      const { fetchImpl } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 2);
    });
  }
}

for (const [label, acp, total, valid] of [
  ['output mismatch', { input_tokens: 11 }, snapshot(11, 0, 0), false],
  ['output supplied', { input_tokens: 11 }, snapshot(11, 1, 0), true],
  ['reasoning mismatch', snapshot(11, 1), snapshot(11, 1, 1), false],
  ['reasoning supplied', snapshot(11, 1), snapshot(11, 1, 0), true],
  ['prompt mismatch', { output_tokens: 1 }, snapshot(0, 1, 0), false],
  ['prompt supplied', { output_tokens: 1 }, snapshot(11, 1, 0), true],
  ['cache mismatch', snapshot(11, 1), { ...snapshot(11, 1, 0), cached_input_tokens: 0 }, false],
  ['cache omitted', snapshot(11, 1), snapshot(11, 1, 0), true],
  ['cache supplied', snapshot(11, 1), { ...snapshot(11, 1, 0), cached_input_tokens: 4 }, true],
]) {
  test('validate the joined OpenClaw and ACP response against checkpoints: ' + label, async t => {
    const cacheRead = label.startsWith('cache') ? 4 : 0;
    const config = nativeFixture(t, false, [{ input: 11 - cacheRead, cacheRead, output: 1, reasoning: 0 }]);
    const root = fixture(t);
    config.codexRoots = [{ id: 'acp', root, providerAliases: { 'pilot-openai': 'openai' } }];
    codexJournal(root, 'acp.jsonl', { model: 'gpt-6.2-sol', events: [record('same', acp), cumulative(total)] });
    await checkNative(config, valid ? [11 - cacheRead, cacheRead, 0, 1, 0] : undefined);
  });
}

for (const source of ['protected import', 'CMO']) {
  for (const valid of [false, true]) {
    test(source + ' contributes before cumulative reconciliation, valid=' + valid, async t => {
      const root = realpathSync(fixture(t)), model = 'gpt-6.2-sol';
      const config = { codexRoots: [{ id: 'acp', root, providerAliases: { 'pilot-openai': 'openai' } }] };
      codexJournal(root, 'acp.jsonl', { model, events: [record('same', { input_tokens: 11 }),
        cumulative(snapshot(11, valid ? 1 : 0, 0))] });
      if (source === 'protected import') {
        const owner = nativeFixture(t, false, [{ input: 11, output: 1, reasoning: 0 }]);
        const data = await exportNoriUsage({ config: { ...owner, sourceId: 'owner' }, bounds, now });
        const path = join(root, 'owner.json');
        writeFileSync(path, JSON.stringify(data), { mode: 0o600 });
        config.imports = [{ id: 'owner', path, expectedUid: process.getuid(), maxAgeHours: 1 }];
      } else {
        const db = join(root, 'editorial.sqlite');
        config.cmoUsage = { path: db + '.usage.sqlite', expectedUid: process.getuid() };
        beginUsage(db, 'codex-visual', 'openai', model, Date.parse(bounds.start))(null, {
          id: 'same', usage: { ...snapshot(11, 1, 0), cached_input_tokens: 0 } });
      }
      await checkNative(config, valid ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

for (const modern of [false, true]) {
  for (const reverse of [false, true]) {
    for (const [label, first, second, expected] of [
      ['zero reasoning', snapshot(11, 100), snapshot(11, 100, 0), [11, 0, 0, 100, 0]],
      ['positive reasoning', snapshot(11, 100), snapshot(11, 100, 4), [11, 0, 0, 100, 4]],
      ['conflicting reasoning', snapshot(11, 100, 0), snapshot(11, 100, 4)],
      ['cached subset', snapshot(11, 100), { ...snapshot(11, 100), cached_input_tokens: 4 }, [7, 4, 0, 100, 0]],
      ['conflicting cache', { ...snapshot(11, 100), cached_input_tokens: 0 }, { ...snapshot(11, 100), cached_input_tokens: 4 }],
    ]) {
      test('checkpoint copies join ' + label + ', modern=' + modern + ', reverse=' + reverse, async t => {
        const events = total => [
          ...(modern ? [record('same', { ...snapshot(11, 100, expected?.[4]), cached_input_tokens: expected?.[1] })] : []),
          cumulative(total),
        ];
        const config = checkpointFixture(t, events(reverse ? second : first));
        codexJournal(config.codexRoots[0].root, 'copy.jsonl', { events: events(reverse ? first : second) });
        await checkNative(config, expected);
      });
    }
  }
}

for (const reverse of [false, true]) {
  test('complementary copies establish both ends before subtracting, reverse=' + reverse, async t => {
    const a = [cumulative(snapshot(11, 100, 4)), cumulative(snapshot(22, 200))];
    const b = [cumulative(snapshot(11, 100)), cumulative(snapshot(22, 200, 8))];
    const config = checkpointFixture(t, reverse ? b : a);
    codexJournal(config.codexRoots[0].root, 'copy.jsonl', { events: reverse ? a : b });
    const { fetchImpl } = nativeService();
    const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
    assert.equal(result.refresh.accepted, 2);
    assert.deepEqual(result.rows.map(r => [r.in, r.out, r.reasoning]), [[11, 100, 4], [11, 100, 4]]);
  });
}

for (const copy of ['a.jsonl', 'z.jsonl']) {
  test('a later journal copy cannot reprice an already reported sparse step, copy=' + copy, async t => {
    const config = checkpointFixture(t, [cumulative(snapshot(11, 100))]);
    const { fetchImpl, requests, reported } = nativeService();
    const options = { config, bounds, now, fetchImpl };
    assert.equal((await refreshNoriUsage(options)).refresh.accepted, 1);
    codexJournal(config.codexRoots[0].root, copy, { events: [cumulative(snapshot(11, 100, 4))] });
    await assert.rejects(refreshNoriUsage(options), /Conflicting native reported/);
    assert.equal(reported.size, 1);
    assert.equal(requests.filter(r => r.method === 'POST').length, 1);
  });
}

function journalReader(t, config, isolated) {
  if (!isolated) return async () => config;
  const path = join(fixture(t), 'owned.json');
  return async (period = bounds) => {
    const value = await exportNoriUsage({ config: { ...config, sourceId: 'acp' }, bounds: period, now });
    const body = JSON.stringify(value);
    assert.doesNotMatch(body, /owned-thread|turn-1|jsonl/);
    writeFileSync(path, body, { mode: 0o600 });
    return { imports: [{ id: 'acp', path, expectedUid: process.getuid(), maxAgeHours: 1 }] };
  };
}

for (const isolated of [false, true]) {
  for (const prefix of [false, true]) {
    for (const file of ['a.jsonl', 'z.jsonl', 'checkpoints.jsonl']) {
      test('a revised step cannot bypass the ledger, isolated=' + isolated + ', equal steps=' + prefix + ', file=' + file, async t => {
        const steps = last => prefix ? [cumulative(snapshot(11, 100, 0)), cumulative(snapshot(22, 200, last))]
          : [cumulative(snapshot(11, 100, last))];
        const config = checkpointFixture(t, steps());
        const read = journalReader(t, config, isolated);
        const { fetchImpl, requests, reported } = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(), bounds, now, fetchImpl });
        assert.equal((await refresh()).refresh.accepted, prefix ? 2 : 1);
        codexJournal(config.codexRoots[0].root, file, { events: steps(4) });
        await assert.rejects(refresh(), /Conflicting native reported/);
        assert.equal(requests.filter(r => r.method === 'POST').length, 1);
        assert.equal(reported.size, prefix ? 2 : 1);
      });
    }
  }
}

for (const bad of [{ ...record('bad', { input_tokens: 11 }), timestamp: 'invalid' }, cumulative(snapshot(11, 1), 'invalid')]) {
  test('an invalid timestamp must not hide a separate ' + bad.type + ' turn', async t => {
    const fresh = record('ok', snapshot(11, 100));
    fresh.payload.turn_id = 'today';
    const config = checkpointFixture(t, [bad, fresh]);
    const { fetchImpl, requests } = nativeService();
    const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
    assert.equal(result.coverage.complete, false);
    assert.deepEqual(result.rows.map(row => row.out), [100]);
    await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
    assert.ok(requests.every(r => r.method !== 'POST'));
  });
}

for (const isolated of [true, false]) {
  for (const kind of ['compatible', 'stale', 'ambiguous']) {
    test('pre-upgrade checkpoint key is checked before refresh, isolated=' + isolated + ', ' + kind, async t => {
      const events = [cumulative(snapshot(11, 100))];
      if (kind === 'ambiguous') events.push(cumulative(snapshot(22, 200)));
      const config = checkpointFixture(t, events);
      if (kind === 'stale') codexJournal(config.codexRoots[0].root, 'z.jsonl', { events: [cumulative(snapshot(11, 100, 4))] });
      const read = journalReader(t, config, isolated);
      const { reported, fetchImpl, requests } = nativeService();
      const old = { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 0 };
      const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', time, old])).digest('hex');
      reported.set(rid, { rid, t: time, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
        in: 11, out: 100, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      const options = { config: await read(), bounds, now, fetchImpl };
      if (kind === 'compatible') {
        const result = await refreshNoriUsage(options);
        assert.equal(result.refresh.skipped, 1);
        assert.equal(result.refresh.accepted, 0);
        assert.equal(result.rows[0].rid, rid);
        assert.doesNotMatch(requests.find(r => r.method === 'POST').body, /checkpointKeys/);
      } else {
        await assert.rejects(refreshNoriUsage(options), /Conflicting native reported/);
        assert.ok(requests.every(r => r.method !== 'POST'));
      }
      assert.equal(reported.size, 1);
    });
  }
}

test('protected checkpoint metadata must contain pairs of opaque ledger IDs', async t => {
  const read = journalReader(t, checkpointFixture(t, [cumulative(snapshot(11, 100))]), true);
  const config = await read();
  const path = config.imports[0].path;
  const data = JSON.parse(readFileSync(path));
  assert.equal(data.checkpointKeys.length, 3);
  data.checkpointKeys[0][0] = 'invalid';
  writeFileSync(path, JSON.stringify(data));
  await checkNative(config);
});

for (const reverse of [true, false]) {
  test('overlapping pre-upgrade and current checkpoint exports count once, reverse=' + reverse, async t => {
    const read = journalReader(t, checkpointFixture(t, [cumulative(snapshot(11, 100))]), true);
    const config = await read();
    const old = JSON.parse(readFileSync(config.imports[0].path));
    old.sourceId = 'previous';
    old.rows[0].rid = old.checkpointKeys[0][0];
    delete old.checkpointKeys;
    delete old.endpoints; // Pre-upgrade exports did not carry physical transitions.
    delete old.origins;
    const path = join(fixture(t), 'previous.json');
    writeFileSync(path, JSON.stringify(old), { mode: 0o600 });
    config.imports.push({ ...config.imports[0], path, id: old.sourceId });
    if (reverse) config.imports.reverse();
    await checkNative(config, [11, 0, 0, 100, 0]);
  });
}

for (const isolated of [false, true]) {
  for (const reverse of [false, true]) {
    for (const modern of [false, true]) {
      test('implicit and explicit zero baselines agree, isolated=' + isolated + ', reverse=' + reverse + ', modern=' + modern, async t => {
        const events = [cumulative(snapshot(11, 100))];
        if (modern) events.unshift(record('one', snapshot(11, 100)));
        const withZero = [cumulative(snapshot(0, 0, 0)), ...events];
        const config = checkpointFixture(t, reverse ? withZero : events);
        codexJournal(config.codexRoots[0].root, 'copy.jsonl', { events: reverse ? events : withZero });
        await checkNative(await journalReader(t, config, isolated)(), [11, 0, 0, 100, 0]);
      });
    }
  }
  for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
    test('an overwritten sparse pre-upgrade step cannot be charged again, isolated=' + isolated + ', key=' + key, async t => {
      const config = checkpointFixture(t, [cumulative({ ...snapshot(11, 100), [key]: 4 })]);
      const { reported, fetchImpl, requests } = nativeService();
      const old = { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 0 };
      const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', time, old])).digest('hex');
      reported.set(rid, { rid, t: time, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
        in: 11, out: 100, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      const source = await journalReader(t, config, isolated)();
      await assert.rejects(refreshNoriUsage({ config: source, bounds, now, fetchImpl }), /Conflicting native reported/);
      assert.equal(reported.size, 1);
      assert.ok(requests.every(r => r.method !== 'POST'));
    });
  }
}

for (const isolated of [false, true]) {
  test('omitted reasoning at a zero origin cannot hide a later explicit count, isolated=' + isolated, async t => {
    const events = [cumulative(snapshot(11, 100, 4))];
    const config = checkpointFixture(t, events);
    codexJournal(config.codexRoots[0].root, 'copy.jsonl', { events: [cumulative(snapshot(0, 0)), ...events] });
    await checkNative(await journalReader(t, config, isolated)(), [11, 0, 0, 100, 4]);
  });
}

for (const isolated of [false, true]) {
  for (const missing of ['input_tokens', 'output_tokens']) {
    test('pre-upgrade missing primary must not bypass the ledger, isolated=' + isolated + ', missing=' + missing, async t => {
      const config = checkpointFixture(t, [cumulative(snapshot(11, 100))]);
      const { reported, fetchImpl, requests } = nativeService();
      const old = { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 0 };
      old[missing] = 0;
      const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', time, old])).digest('hex');
      reported.set(rid, { rid, t: time, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
        in: old.input_tokens, out: old.output_tokens, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      await assert.rejects(refreshNoriUsage({ config: await journalReader(t, config, isolated)(), bounds, now, fetchImpl }),
        /Conflicting native reported/);
      assert.equal(reported.size, 1);
      assert.ok(requests.every(r => r.method !== 'POST'));
    });
  }

  for (const response of [undefined, 'one', 'multiple']) {
    test('late call records after cumulative refresh, isolated=' + isolated + ', id=' + response, async t => {
      const usage = { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 0 };
      const events = [cumulative(usage)], config = checkpointFixture(t, events);
      const { fetchImpl, requests, reported } = nativeService();
      const read = journalReader(t, config, isolated);
      const refresh = async () => refreshNoriUsage({ config: await read(), bounds, now, fetchImpl });
      assert.equal((await refresh()).refresh.accepted, 1);
      if (response === 'multiple') events.push(record('first', snapshot(10, 99, 0)), record('second', snapshot(1, 1, 0)));
      else events.push(record(response, usage));
      codexJournal(config.codexRoots[0].root, 'checkpoints.jsonl', { events });
      if (response === 'multiple') {
        await assert.rejects(refresh(), /Conflicting native reported/);
        assert.equal(requests.filter(r => r.method === 'POST').length, 1);
      } else {
        assert.equal((await refresh()).refresh.skipped, 1);
      }
      assert.equal(reported.size, 1);
    });
  }
}

const legacyShape = { input_tokens: 11, output_tokens: 100, cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 0 };

for (const isolated of [false, true]) {
  for (const reverse of [false, true]) {
    for (const response of [undefined, 'late']) {
      test('separate roots agree on one cumulative and late call, isolated=' + isolated + ', reverse=' + reverse + ', id=' + response, async t => {
        const first = checkpointFixture(t, [cumulative(legacyShape)]);
        const second = checkpointFixture(t, [cumulative(legacyShape), record(response, legacyShape)]);
        const key = isolated ? 'imports' : 'codexRoots';
        const sources = [];
        for (const source of [first, second]) sources.push(...(await journalReader(t, source, isolated)())[key]);
        const config = { [key]: reverse ? sources.reverse() : sources };
        await checkNative(config, [11, 0, 0, 100, 0]);
        const { fetchImpl, reported } = nativeService();
        const refresh = () => refreshNoriUsage({ config, bounds, now, fetchImpl });
        assert.equal((await refresh()).refresh.accepted, 1);
        sources.reverse();
        assert.equal((await refresh()).refresh.skipped, 1);
        assert.equal(reported.size, 1);
      });
    }
  }
  for (const response of [undefined, 'late']) {
    test('cross-midnight late calls cannot duplicate a prior receipt, isolated=' + isolated + ', id=' + response, async t => {
      const before = new Date(Date.parse(bounds.end) - 1000).toISOString();
      const after = new Date(Date.parse(bounds.end) + 1000).toISOString();
      const nextDay = calendarDayBounds({ date: '2026-11-06' });
      const events = [cumulative(legacyShape, before)];
      const config = checkpointFixture(t, events);
      const read = journalReader(t, config, isolated);
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = async period => refreshNoriUsage({ config: await read(period), bounds: period, now, fetchImpl });
      assert.equal((await refresh(bounds)).refresh.accepted, 1);
      events.push({ ...record(response, legacyShape), timestamp: after });
      codexJournal(config.codexRoots[0].root, 'checkpoints.jsonl', { events });
      await assert.rejects(refresh(nextDay), /Conflicting native reported/);
      assert.equal(requests.filter(r => r.method === 'POST').length, 1);
      assert.equal(reported.size, 1);
    });
  }
}

for (const isolated of [false, true]) {
  for (const reverse of [true, false]) {
    test('conflicting aliases across roots cannot keep a subtotal, isolated=' + isolated + ', reverse=' + reverse, async t => {
      const step = cumulative(legacyShape);
      const first = checkpointFixture(t, [step]);
      const second = checkpointFixture(t, [step, record('late', { ...legacyShape, output_tokens: 99 })]);
      const key = isolated ? 'imports' : 'codexRoots';
      const sources = [];
      for (const source of [first, second]) sources.push(...(await journalReader(t, source, isolated)())[key]);
      // An incomplete protected export deliberately omits disputed rows.
      // Its status still prevents any refresh of the independently visible copy.
      const config = { [key]: reverse ? sources.reverse() : sources };
      if (!isolated) return checkNative(config);
      const { fetchImpl, requests } = nativeService();
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
      assert.ok(requests.every(r => r.method !== 'POST'));
    });
  }
}

test('matching CMO evidence survives a cumulative copy in another root', async t => {
  const model = 'gpt-6.2-sol';
  const first = realpathSync(fixture(t)), second = realpathSync(fixture(t));
  const db = join(first, 'editorial.sqlite');
  codexJournal(first, 'snapshot.jsonl', { model, events: [cumulative(legacyShape)] });
  codexJournal(second, 'late.jsonl', { model, events: [cumulative(legacyShape), record('same', legacyShape)] });
  const config = { codexRoots: [{ root: first, id: 'first' }, { root: second, id: 'second' }],
    providerAliases: { 'pilot-openai': 'openai' }, cmoUsage: { path: db + '.usage.sqlite', expectedUid: process.getuid() } };
  beginUsage(db, 'codex-visual', 'openai', model, Date.parse(bounds.start))(null, { id: 'same', usage: legacyShape });
  await checkNative(config, [11, 0, 0, 100, 0]);
});

async function readRoots(t, configs, isolated, boundsForDay = bounds) {
  const key = isolated ? 'imports' : 'codexRoots';
  const list = [];
  for (const config of configs) list.push(...(await journalReader(t, config, isolated)(boundsForDay))[key]);
  return { [key]: list };
}

for (const isolated of [false, true]) {
  for (const reverse of [false, true]) {
    test('reset with and without an explicit origin, isolated=' + isolated + ', reverse=' + reverse, async t => {
      const a = [cumulative(snapshot(22, 200)), cumulative(snapshot(11, 100))];
      const b = [a[0], cumulative(snapshot(0, 0)), a[1]];
      const config = checkpointFixture(t, reverse ? b : a);
      const read = journalReader(t, config, isolated);
      const { fetchImpl, reported } = nativeService();
      const refresh = async () => refreshNoriUsage({ config: await read(), bounds, now, fetchImpl });
      assert.equal((await refresh()).refresh.accepted, 2);
      codexJournal(config.codexRoots[0].root, 'checkpoints.jsonl', { events: reverse ? a : b });
      assert.equal((await refresh()).refresh.skipped, 2);
      codexJournal(config.codexRoots[0].root, 'copy.jsonl', { events: reverse ? b : a });
      const result = await refresh();
      assert.equal(result.refresh.skipped, 2);
      assert.equal(result.rows.reduce((s, r) => s + r.in + r.out, 0), 333);
      assert.equal(reported.size, 2);
    });

    for (const response of [undefined, 'one']) {
      test('disjoint step and call sources, isolated=' + isolated + ', reverse=' + reverse + ', response=' + response, async t => {
        const sources = [checkpointFixture(t, [cumulative(legacyShape)]),
          checkpointFixture(t, [record(response, snapshot(11, 100, 0))])];
        await checkNative(await readRoots(t, reverse ? sources.reverse() : sources, isolated), [11, 0, 0, 100, 0]);
      });
    }

    for (const mixed of [false, true]) {
      test('neighboring receipts in either order, isolated=' + isolated + ', reverse=' + reverse + ', mixed=' + mixed, async t => {
        const first = new Date(Date.parse(bounds.end) - 1000).toISOString();
        const second = new Date(Date.parse(bounds.end) + 1000).toISOString();
        const step = cumulative(legacyShape, first);
        const call = { ...record('one', legacyShape), timestamp: second };
        const sources = [checkpointFixture(t, [step]), checkpointFixture(t, mixed ? [step, call] : [call])];
        const { fetchImpl, requests, reported } = nativeService();
        const refresh = async period => refreshNoriUsage({ config: await readRoots(t, sources, isolated, period), bounds: period, now, fetchImpl });
        const days = [bounds, calendarDayBounds({ date: '2026-11-06' })];
        if (reverse) days.reverse();
        assert.equal((await refresh(days[0])).refresh.accepted, 1);
        await assert.rejects(refresh(days[1]), /Conflicting native reported/);
        assert.equal(reported.size, 1);
        assert.equal(requests.filter(r => r.method === 'POST').length, 1);
      });
    }
  }
}

for (const isolated of [false, true]) {
  test('a single call cannot consume two equal steps from a different root, isolated=' + isolated, async t => {
    const sources = [checkpointFixture(t, [cumulative(snapshot(11, 100)), cumulative(snapshot(22, 200))]),
      checkpointFixture(t, [record('one', snapshot(11, 100))])];
    await checkNative(await readRoots(t, sources, isolated));
  });
}

test('adjacent limits use opaque keys, omit rows and reject malformed references', async t => {
  const timestamp = new Date(Date.parse(bounds.end) + 1000).toISOString();
  const config = checkpointFixture(t, [{ ...record('private-id', snapshot(31415, 92653)), timestamp }]);
  const source = await journalReader(t, config, true)();
  const path = source.imports[0].path;
  const exported = JSON.parse(readFileSync(path));
  assert.deepEqual(exported.rows, []);
  assert.equal(exported.turnKeys.length, 1);
  const [[turn, kind, rid]] = exported.turnKeys;
  assert.match(turn, /^[0-9a-f]{64}$/);
  assert.equal(kind, 'call');
  assert.match(rid, /^nori-usage:[0-9a-f]{64}$/);
  const { turnLimits, ...metadata } = exported;
  assert.deepEqual(turnLimits.map(tuple => tuple.slice(0, 6)), [[rid, 31415, 92653, null, false, null]]);
  assert.match(turnLimits[0][6], /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(exported), /gpt-5.4-mini/);
  assert.doesNotMatch(JSON.stringify(metadata), /private-id|31415|92653|owned-thread|turn-1/);
  exported.turnKeys[0][0] = 'invalid';
  writeFileSync(path, JSON.stringify(exported));
  await checkNative(source);
});

for (const isolated of [false, true]) {
  for (const [kind, usage, expected] of [
    ['input only', { input_tokens: 11 }],
    ['output only', { output_tokens: 100 }],
    ['empty', {}],
    ['reported reasoning', snapshot(11, 100, 4), [11, 0, 0, 100, 4]],
  ]) {
    test('split roots require independent call evidence, isolated=' + isolated + ', ' + kind, async t => {
      const sources = [checkpointFixture(t, [cumulative(snapshot(11, 100))]),
        checkpointFixture(t, [record('call', usage)])];
      await checkNative(await readRoots(t, sources, isolated), expected);
    });
  }
  test('pre-upgrade reported step across midnight in a separate root, isolated=' + isolated, async t => {
    const before = new Date(Date.parse(bounds.end) - 1000).toISOString();
    const after = new Date(Date.parse(bounds.end) + 1000).toISOString();
    const day = calendarDayBounds({ date: '2026-11-06' });
    const sources = [checkpointFixture(t, [cumulative(legacyShape, before)]),
      checkpointFixture(t, [{ ...record('one', legacyShape), timestamp: after }])];
    const { fetchImpl, requests, reported } = nativeService();
    const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', before, legacyShape])).digest('hex');
    reported.set(rid, { rid, t: before, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
      in: 11, out: 100, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
    const config = await readRoots(t, sources, isolated, day);
    await assert.rejects(refreshNoriUsage({ config, bounds: day, now, fetchImpl }), /Conflicting native reported/);
    assert.equal(reported.size, 1);
    assert.ok(requests.every(r => r.method !== 'POST'));
  });
}

for (const isolated of [false, true]) {
  test('explicit cumulative zero reasoning still contradicts a split call, isolated=' + isolated, async t => {
    const sources = [checkpointFixture(t, [cumulative(snapshot(11, 100, 0))]),
      checkpointFixture(t, [record('one', snapshot(11, 100, 4))])];
    await checkNative(await readRoots(t, sources, isolated));
  });

  test('another day cannot complete an input-only call, isolated=' + isolated, async t => {
    const after = new Date(Date.parse(bounds.end) + 1000).toISOString();
    const sources = [checkpointFixture(t, [cumulative(snapshot(11, 100))]),
      checkpointFixture(t, [record('one', { input_tokens: 11 }), { ...record('two', snapshot(11, 100)), timestamp: after }])];
    const { fetchImpl, requests, reported } = nativeService();
    const refresh = async period => refreshNoriUsage({ config: await readRoots(t, sources, isolated, period), bounds: period, now, fetchImpl });
    await assert.rejects(refresh(bounds), /refresh refused/);
    assert.equal((await refresh(calendarDayBounds({ date: '2026-11-06' }))).refresh.accepted, 1);
    assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    assert.equal(reported.size, 1);
  });
}

for (const isolated of [false, true]) {
  for (const [first, total, valid] of [[0, 2, false], [1, 0, false], [0, 1, true], [1, 2, true]]) {
    test('split reasoning range across roots, isolated=' + isolated + ', first=' + first + ', total=' + total, async t => {
      const events = sharedSpan([['a', first], ['b', undefined, total]]);
      const sources = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
        checkpointFixture(t, events.filter(e => e.type !== 'event_msg'))];
      const config = await readRoots(t, sources, isolated);
      if (!valid) return checkNative(config);
      const { fetchImpl } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 2);
    });
  }

  for (const key of ['cached_input_tokens', 'cache_write_input_tokens']) {
    for (const sparse of [undefined, 0]) {
      test('optional cache across roots, isolated=' + isolated + ', key=' + key + ', sparse=' + sparse, async t => {
        const sources = [sparse, 4].map(value => checkpointFixture(t, [record('same', { ...snapshot(11, 100), [key]: value })]));
        const config = await readRoots(t, sources, isolated);
        await checkNative(config, sparse === 0 ? undefined : key === 'cached_input_tokens' ? [7, 4, 0, 100, 0] : [7, 0, 4, 100, 0]);
      });
    }
  }
}

test('wider protected exports keep preceding legacy IDs when reading only the second day', async t => {
  const before = new Date(Date.parse(bounds.end) - 1000).toISOString();
  const after = new Date(Date.parse(bounds.end) + 1000).toISOString();
  const day = calendarDayBounds({ date: '2026-11-06' });
  const sources = [checkpointFixture(t, [cumulative(legacyShape, before)]),
    checkpointFixture(t, [{ ...record('one', legacyShape), timestamp: after }])];
  const { fetchImpl, requests, reported } = nativeService();
  const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', before, legacyShape])).digest('hex');
  reported.set(rid, { rid, t: before, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
    in: 11, out: 100, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
  const config = await readRoots(t, sources, true, { start: bounds.start, end: day.end });
  await assert.rejects(refreshNoriUsage({ config, bounds: day, now, fetchImpl }), /Conflicting native reported/);
  assert.equal(reported.size, 1);
  assert.ok(requests.every(r => r.method !== 'POST'));
});

for (const isolated of [false, true]) {
  for (const local of ['a', 'b']) {
    test('partly overlapping reasoning interval, isolated=' + isolated + ', local=' + local, async t => {
      const events = sharedSpan([['a', 0], ['b', undefined, 2]]);
      const roots = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record' || e.payload.turn_id === local)),
        checkpointFixture(t, events.filter(e => e.type !== 'event_msg' && e.payload.turn_id !== local))];
      await checkNative(await readRoots(t, roots, isolated));
    });
  }
}

test('a malformed protected reasoning interval blocks refresh before any write', async t => {
  const events = sharedSpan([['a', 0], ['b', undefined, 1]]).filter(e => e.type !== 'token_usage_record');
  const config = await journalReader(t, checkpointFixture(t, events), true)();
  const path = config.imports[0].path;
  const data = JSON.parse(readFileSync(path));
  assert.equal(data.reasoningRanges.length, 1);
  const ids = data.reasoningRanges[0][2];
  ids[1] = ids[0];
  writeFileSync(path, JSON.stringify(data));
  await checkNative(config);
});

test('a narrower import keeps only the selected share of an exported reasoning range', async t => {
  const events = sharedSpan([['a', 0], ['b', undefined, 1]]);
  const sources = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
    checkpointFixture(t, events.filter(e => e.type !== 'event_msg'))];
  const config = await readRoots(t, sources, true);
  const { fetchImpl } = nativeService();
  const interval = { start: new Date(Date.parse(time) + 500).toISOString(), end: bounds.end };
  const result = await refreshNoriUsage({ config, bounds: interval, now, fetchImpl });
  assert.equal(result.refresh.accepted, 1);
  assert.equal(result.rows[0].out, 1);
});

for (const isolated of [false, true]) {
  for (const [label, first, second, valid] of [
    ['incompatible totals', [undefined, 0], [undefined, 2], false],
    ['agreeing totals', [undefined, 1], [undefined, 1], true],
    ['overlapping bounds', [undefined, 0, undefined], [0, undefined, 2], false],
    ['overlapping feasible bounds', [undefined, 1, undefined], [0, undefined, 2], true],
  ]) {
    test('shared step constraints across roots, isolated=' + isolated + ', ' + label, async t => {
      const roots = [first, second].map(totals => checkpointFixture(t, totals.map((count, i) =>
        cumulative(snapshot(11 * (i + 1), i + 1, count), new Date(Date.parse(time) + i * 1000).toISOString()))));
      const config = await readRoots(t, roots, isolated);
      if (!valid) return checkNative(config);
      const { fetchImpl } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, first.length);
    });
  }

  for (const closing of [false, true]) {
    test('single step bound survives cross-root enrichment, isolated=' + isolated + ', closing=' + closing, async t => {
      const a = snapshot(11, 1);
      const roots = closing
        ? [checkpointFixture(t, [cumulative(a), cumulative(snapshot(22, 1, 0))]),
          checkpointFixture(t, [cumulative(snapshot(11, 1, 1))])]
        : [checkpointFixture(t, [record('same', a), cumulative(snapshot(11, 1, 0))]),
          checkpointFixture(t, [record('same', snapshot(11, 1, 1))])];
      const config = await readRoots(t, roots, isolated);
      const { fetchImpl, requests } = nativeService();
      const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
      assert.equal(result.coverage.complete, false);
      assert.ok(result.rows.every(r => r.out === 0));
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
      assert.ok(requests.every(r => r.method !== 'POST'));
    });
  }

  for (const key of ['cached_input_tokens', 'cache_write_input_tokens']) {
    for (const sparse of [undefined, 0]) {
      test('optional cumulative cache across roots, isolated=' + isolated + ', key=' + key + ', sparse=' + sparse, async t => {
        const roots = [sparse, 4].map(n => checkpointFixture(t, [cumulative({ ...snapshot(11, 1), [key]: n })]));
        await checkNative(await readRoots(t, roots, isolated), sparse === 0 ? undefined :
          key === 'cached_input_tokens' ? [7, 4, 0, 1, 0] : [7, 0, 4, 1, 0]);
      });
    }
  }
}

for (const isolated of [false, true]) {
  test('a shared checkpoint still bounds two calls after enrichment, isolated=' + isolated, async t => {
    const sources = [
      checkpointFixture(t, [record('first', snapshot(11, 1)), record('second', snapshot(11, 1)), cumulative(snapshot(22, 2, 0))]),
      checkpointFixture(t, [record('first', snapshot(11, 1, 1))]),
    ];
    await checkNative(await readRoots(t, sources, isolated));
  });
}

for (const isolated of [false, true]) {
  for (const key of ['cached_input_tokens', 'cache_write_input_tokens']) {
    for (const last of [0, 4]) {
      test('cumulative cache gap binds both calls, isolated=' + isolated + ', ' + key + ', last=' + last, async t => {
        const config = checkpointFixture(t, [
          record('first', { ...snapshot(11, 1), [key]: 4 }), cumulative(snapshot(11, 1)),
          record('last', { ...snapshot(11, 1), [key]: last }), cumulative({ ...snapshot(22, 2), [key]: 4 }),
        ]);
        const source = await journalReader(t, config, isolated)();
        if (last) return checkNative(source);
        const { fetchImpl, reported } = nativeService();
        assert.equal((await refreshNoriUsage({ config: source, bounds, now, fetchImpl })).refresh.accepted, 2);
        assert.deepEqual([...reported.values()].map(row => row.in), [7, 11]);
      });
    }
    test('a cumulative cache gap cannot charge the ending subset twice, isolated=' + isolated + ', ' + key, async t => {
      const sources = [checkpointFixture(t, [cumulative(snapshot(11, 1)), cumulative({ ...snapshot(22, 2), [key]: 4 })]),
        checkpointFixture(t, [cumulative({ ...snapshot(11, 1), [key]: 4 })])];
      const config = await readRoots(t, sources, isolated);
      const { fetchImpl, reported } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 2);
      assert.deepEqual([...reported.values()].map(row => row.in), [7, 11]);
    });
    test('a cumulative cache gap cannot price an unknown allocation, isolated=' + isolated + ', ' + key, async t => {
      const config = checkpointFixture(t, [cumulative(snapshot(11, 1)), cumulative({ ...snapshot(22, 2), [key]: 4 })]);
      await checkNative(await journalReader(t, config, isolated)());
    });
  }
  for (const key of ['cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens']) {
    for (const count of [1, 2]) {
      test('explicit cumulative zero after enrichment, isolated=' + isolated + ', ' + key + ', steps=' + count, async t => {
        const events = [];
        for (let i = 1; i <= count; i++) {
          events.push(record('call-' + i, snapshot(11, 1)), cumulative({ ...snapshot(i * 11, i), [key]: 0 }));
        }
        const roots = [checkpointFixture(t, events), checkpointFixture(t, [record('call-1', { ...snapshot(11, 1), [key]: 1 })])];
        await checkNative(await readRoots(t, roots, isolated));
      });
    }
  }
  for (const totalTokens of [undefined, 5]) {
    test('explicit OpenClaw total survives cache enrichment, isolated=' + isolated + ', total=' + totalTokens, async t => {
      const openclaw = nativeFixture(t, false, [{ input: 4, output: 1, totalTokens }]);
      const acp = nativeFixture(t, true, [{ input_tokens: 10, output_tokens: 1, cached_input_tokens: 6, total_tokens: 11 }]);
      const source = await journalReader(t, openclaw, isolated)();
      await checkNative({ ...source, ...acp }, totalTokens ? undefined : [4, 6, 0, 1, 0]);
    });
  }
}

for (const isolated of [false, true]) {
  for (const valid of [false, true]) {
    test('interleaved shared limits after enrichment, isolated=' + isolated + ', valid=' + valid, async t => {
      const events = sharedSpan([['a'], ['b', undefined, 1], ['a'], ['b', undefined, 2]]);
      const copy = sharedSpan([['a', 0], ['b', valid ? 1 : 0], ['a', 0], ['b', valid ? 1 : 0]]);
      const config = await readRoots(t, [checkpointFixture(t, events),
        checkpointFixture(t, copy.filter(e => e.type !== 'event_msg'))], isolated);
      if (!valid) return checkNative(config);
      const { fetchImpl } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 4);
    });
  }
}

for (const cached of [0, 4]) {
  test('narrow cache range keeps known excluded share, selected=' + cached, async t => {
    const later = new Date(Date.parse(time) + 1000).toISOString();
    const events = [record('a', { ...snapshot(11, 1), cached_input_tokens: 4 }), cumulative(snapshot(11, 1)),
      { ...record('b', snapshot(11, 1)), timestamp: later }, cumulative({ ...snapshot(22, 2), cached_input_tokens: 4 }, later)];
    const copy = [{ ...record('b', { ...snapshot(11, 1), cached_input_tokens: cached }), timestamp: later }];
    const config = await readRoots(t, [checkpointFixture(t, events), checkpointFixture(t, copy)], true);
    const { fetchImpl, requests } = nativeService();
    const refresh = refreshNoriUsage({ config, bounds: { start: later, end: bounds.end }, now, fetchImpl });
    if (cached) {
      await assert.rejects(refresh, /refresh refused/);
      assert.ok(requests.every(r => r.method !== 'POST'));
    } else assert.equal((await refresh).refresh.accepted, 1);
  });
}

for (const key of ['cached_input_tokens', 'cache_write_input_tokens']) {
  test('a matching protected call can confirm a missing cache subset, ' + key, async t => {
    const complete = { ...snapshot(11, 1), [key]: 4 };
    const sources = [checkpointFixture(t, [record('one', snapshot(11, 1)), cumulative(complete)]),
      checkpointFixture(t, [record('one', complete)])];
    await checkNative(await readRoots(t, sources, true), key === 'cached_input_tokens' ? [7, 4, 0, 1, 0] : [7, 0, 4, 1, 0]);
  });
}

test('a narrowed shared limit still accounts for explicit reasoning outside the receipt', async t => {
  const events = sharedSpan([['a', 0], ['b', 0, 1], ['a'], ['b', undefined, 2]]);
  const copy = sharedSpan([['a'], ['b'], ['a', 0], ['b', 0]]);
  const config = await readRoots(t, [checkpointFixture(t, events),
    checkpointFixture(t, copy.filter(e => e.type !== 'event_msg'))], true);
  const { fetchImpl, requests } = nativeService();
  const start = new Date(Date.parse(time) + 1500).toISOString();
  await assert.rejects(refreshNoriUsage({ config, bounds: { start, end: bounds.end }, now, fetchImpl }), /refresh refused/);
  assert.ok(requests.every(r => r.method !== 'POST'));
});

test('malformed protected shared bounds and totals cannot authorize a write', async t => {
  const events = sharedSpan([['a'], ['b', undefined, 1], ['a'], ['b', undefined, 2]]);
  const config = await journalReader(t, checkpointFixture(t, events), true)();
  const path = config.imports[0].path, body = readFileSync(path, 'utf8');
  for (const change of [
    data => { data.sharedLimits[0][2][0][2][0][0] = -1; },
    data => { data.sharedLimits[0][1][0][0][0] = 'invalid'; },
    data => { data.explicitTotals = [[data.rows[0].rid, -1]]; },
    data => { data.cacheReadRanges = [[1, 0, [data.rows[0].rid]]]; },
  ]) {
    const data = JSON.parse(body);
    change(data);
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config);
  }
});

for (const isolated of [false, true]) {
  for (const key of ['cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens']) {
    for (const [previous, total, valid] of [[undefined, 0, false], [1, 1, false], [1, 2, true]]) {
      test('mixed turn across midnight, isolated=' + isolated + ', ' + key + ', prior=' + previous + ', total=' + total, async t => {
        const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
        const prior = { ...record('before', { ...snapshot(11, 1), [key]: previous }), timestamp: before };
        const first = checkpointFixture(t, [prior, cumulative(snapshot(11, 1), before),
          record('after', snapshot(11, 1)), cumulative({ ...snapshot(22, 2), [key]: total })]);
        codexJournal(first.codexRoots[0].root, 'prefix.jsonl', { events: [prior] });
        const second = checkpointFixture(t, [record('after', { ...snapshot(11, 1), [key]: 1 })]);
        const config = await readRoots(t, [first, second], isolated);
        if (isolated) assert.ok(!readFileSync(config.imports[0].path, 'utf8').includes(before));
        const expected = key === 'cached_input_tokens' ? [10, 1, 0, 1, 0] :
          key === 'cache_write_input_tokens' ? [10, 0, 1, 1, 0] : [11, 0, 0, 1, 1];
        await checkNative(config, valid ? expected : undefined);
      });
    }
  }
  for (const [first, last, valid] of [[1, 1, false], [0, 2, false], [1, 2, true], [undefined, 2, true]]) {
    for (const reverse of [false, true]) {
      test('interleaved copies compare cumulative endpoints, isolated=' + isolated + ', reverse=' + reverse +
        ', first=' + first + ', last=' + last, async t => {
        const sources = [[1, 2], [first, last]].map(([a, b]) => checkpointFixture(t,
          sharedSpan([['a'], ['b', undefined, a], ['a'], ['b', undefined, b]])));
        const config = await readRoots(t, reverse ? sources.reverse() : sources, isolated);
        if (!valid) return checkNative(config);
        const { fetchImpl } = nativeService();
        assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 4);
      });
    }
  }
}

for (const isolated of [false, true]) {
  for (const [first, last, valid] of [[1, 0, false], [1, 4, false], [1, 3, true]]) {
    test('interleaved sparse checkpoints bound later copies, isolated=' + isolated + ', first=' + first + ', last=' + last, async t => {
      const sources = [[first, undefined], [undefined, last]].map(([a, b]) => checkpointFixture(t,
        sharedSpan([['a'], ['b', undefined, a], ['a'], ['b', undefined, b]])));
      const config = await readRoots(t, sources, isolated);
      if (!valid) return checkNative(config);
      const { fetchImpl } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 4);
    });
  }
}

test('protected physical intervals validate opaque step IDs and capacities before refresh', async t => {
  const events = sharedSpan([['a'], ['b', undefined, 1], ['a'], ['b', undefined, 2]]);
  const config = await journalReader(t, checkpointFixture(t, events), true)();
  const path = config.imports[0].path, body = readFileSync(path, 'utf8');
  for (const [index, invalid] of [[0, 'private'], [1, -1], [2, 'turn']]) {
    const data = JSON.parse(body);
    data.checkpointRanges[0][3][0][index] = invalid;
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config);
  }
});

for (const isolated of [false, true]) {
  for (const key of ['cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens']) {
    for (const [current, total, valid] of [[1, 1, false], [0, 1, true], [1, 2, true]]) {
      test('two turns across midnight, isolated=' + isolated + ', ' + key + ', current=' + current + ', total=' + total, async t => {
        const events = sharedSpan([['a'], ['b']]);
        for (const [i, item] of events.entries()) item.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
        events[1].payload.usage[key] = 1;
        events[4].payload.usage[key] = current;
        events[5].payload.info.total_token_usage[key] = total;
        const config = await journalReader(t, checkpointFixture(t, events), isolated)();
        const expected = key === 'cached_input_tokens' ? [11 - current, current, 0, 1, 0] :
          key === 'cache_write_input_tokens' ? [11 - current, 0, current, 1, 0] : [11, 0, 0, 1, current];
        await checkNative(config, valid ? expected : undefined);
      });
    }
  }

  for (const reverse of [false, true]) {
    for (const [a, b, last, total, valid] of [[0, 0, 1, 1, false], [0, 0, 1, 0, true], [1, 1, 0, 0, false], [1, 1, 0, 1, true]]) {
      test('joint physical and per-turn limits, isolated=' + isolated + ', reverse=' + reverse + ', a=' + a + ', b=' + b + ', total=' + total, async t => {
        const roots = [[0, undefined], [undefined, total]].map(([start, end]) =>
          checkpointFixture(t, sharedSpan([['a', a, start], ['b', b, end], ['a', last]])));
        const config = await readRoots(t, reverse ? roots.reverse() : roots, isolated);
        if (!valid) return checkNative(config);
        const { fetchImpl } = nativeService();
        assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 3);
      });
    }
  }
}

for (const isolated of [false, true]) {
  for (const key of ['cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens']) {
    for (const value of [0, 1]) {
      test('earlier turn consumes allowance before later enrichment, isolated=' + isolated + ', ' + key + ', value=' + value, async t => {
        const events = sharedSpan([['a'], ['b']]);
        for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
        events[1].payload.usage[key] = 1;
        events[5].payload.info.total_token_usage[key] = 1;
        const copy = structuredClone(events.slice(3, 5));
        copy[1].payload.usage[key] = value;
        const config = await readRoots(t, [checkpointFixture(t, events), checkpointFixture(t, copy)], isolated);
        await checkNative(config, value ? undefined : [11, 0, 0, 1, 0]);
      });
    }
  }
  for (const total of [1, 2]) {
    test('the earlier endpoint limits what a second turn can use, isolated=' + isolated + ', total=' + total, async t => {
      const roots = [[1, undefined], [undefined, total]].map(([start, end]) =>
        checkpointFixture(t, sharedSpan([['a', 0, start], ['b', 1, end], ['a', 1]])));
      const config = await readRoots(t, roots, isolated);
      if (total === 1) return checkNative(config);
      const { fetchImpl } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 3);
    });
  }
}

for (const isolated of [false, true]) {
  for (const key of ['cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens']) {
    for (const mode of ['split', 'enrich']) {
      for (const [current, total, valid] of [[1, 1, false], [0, 1, true], [1, 2, true]]) {
        test('cross-day evidence from a different root, isolated=' + isolated + ', ' + mode + ', ' + key + ', current=' + current + ', total=' + total, async t => {
          const events = sharedSpan([['a'], ['b']]);
          for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
          events[4].payload.usage[key] = current;
          events[5].payload.info.total_token_usage[key] = total;
          const other = structuredClone(events.filter(event => event.type !== 'event_msg'));
          other[1].payload.usage[key] = 1;
          const roots = mode === 'split' ? [events.filter(event => event.type !== 'token_usage_record'), other] : [events, other.slice(0, 2)];
          const config = await readRoots(t, roots.map(root => checkpointFixture(t, root)), isolated);
          const expected = key === 'cached_input_tokens' ? [11 - current, current, 0, 1, 0] :
            key === 'cache_write_input_tokens' ? [11 - current, 0, current, 1, 0] : [11, 0, 0, 1, current];
          await checkNative(config, valid ? expected : undefined);
        });
      }
    }
  }
  for (const count of [undefined, 1]) {
    for (const same of [false, true]) {
      test('mixed roots cannot spend one checkpoint twice, isolated=' + isolated + ', same=' + same + ', reasoning=' + count, async t => {
        const usage = snapshot(11, 1, count);
        const roots = ['a', same ? 'a' : 'b'].map(id => checkpointFixture(t, [record(id, usage), cumulative(usage)]));
        await checkNative(await readRoots(t, roots, isolated), same ? [11, 0, 0, 1, count ?? 0] : undefined);
      });
    }
  }
}

for (const wide of [false, true]) {
  for (const [prior, total, valid] of [[[0], 2, false], [[0], 1, true], [[1], 1, false], [[1, 2], 3, false], [[1, 2], 4, true]]) {
    test('bounded cache allowance across an export boundary, wide=' + wide + ', prior=' + prior + ', total=' + total, async t => {
      const events = sharedSpan([...prior, 1].map((_, i) => ['turn' + i]));
      for (const [i, event] of events.entries()) {
        const index = Math.floor(i / 3);
        event.timestamp = new Date(Date.parse(bounds.start) + (index - prior.length) * 1000).toISOString();
        if (event.type === 'token_usage_record') event.payload.usage.cached_input_tokens = prior[index] ?? 1;
      }
      events.at(-1).payload.info.total_token_usage.cached_input_tokens = total;
      const roots = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
        checkpointFixture(t, events.filter(e => e.type !== 'event_msg'))];
      const period = wide ? { start: events[0].timestamp, end: bounds.end } : bounds;
      const config = await readRoots(t, roots, true, period);
      await checkNative(config, valid ? [10, 1, 0, 1, 0] : undefined);
    });
  }
}

for (const isolated of [false, true]) {
  for (const prior of [1, 2]) {
    test('unknown current cache cannot absorb a verified remainder, isolated=' + isolated + ', prior=' + prior, async t => {
      const events = sharedSpan([['a'], ['b']]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
      events[1].payload.usage.cached_input_tokens = prior;
      events[5].payload.info.total_token_usage.cached_input_tokens = 2;
      const roots = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
        checkpointFixture(t, events.filter(e => e.type !== 'event_msg'))];
      await checkNative(await readRoots(t, roots, isolated), prior === 2 ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

test('protected boundary and allocation metadata contain no raw neighboring records and reject malformed keys', async t => {
  const events = sharedSpan([['a'], ['b']]);
  for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
  events[1].payload.usage.cached_input_tokens = 4;
  events[4].payload.usage.cached_input_tokens = 1;
  events[5].payload.info.total_token_usage.cached_input_tokens = 5;
  const config = await journalReader(t, checkpointFixture(t, events), true)();
  const path = config.imports[0].path, body = readFileSync(path, 'utf8');
  assert.ok(!body.includes(events[0].timestamp));
  assert.doesNotMatch(body, /step-0|step-1|owned-thread|cached_input_tokens/);
  const exported = JSON.parse(body);
  assert.equal(exported.rows.length, 1);
  assert.equal(exported.rows[0].cache_read, 1);
  assert.equal(exported.adjacent.length, 1);
  assert.match(exported.adjacent[0][0], /^nori-usage:[a-f0-9]{64}$/);
  assert.deepEqual(exported.adjacent[0].slice(1, 3), ['cached', 4]);
  assert.match(exported.adjacent[0][3], /^[0-9a-f]{64}$/);
  for (const change of [
    data => { data.allocations[0][0][0] = 'invalid'; },
    data => { data.adjacent[0][2] = -1; },
    data => { data.adjacent[0][3] = 'unknown'; },
    data => { data.boundaries[0][1] = -1; },
    data => { data.adjacent.push([data.adjacent[0][0], 'cached', 3]); },
  ]) {
    const data = JSON.parse(body);
    change(data);
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config);
  }
});

for (const isolated of [false, true]) {
  for (const prefix of ['a', 'other']) {
    test('a longer mixed copy must retain responses for shared increments, isolated=' + isolated + ', first=' + prefix, async t => {
      const usage = snapshot(11, 1, 1);
      const roots = [checkpointFixture(t, [record(prefix, usage), cumulative(usage)]),
        checkpointFixture(t, [record('a', usage), cumulative(usage), record('b', usage), cumulative(snapshot(22, 2, 2))])];
      const config = await readRoots(t, roots, isolated);
      if (prefix !== 'a') return checkNative(config);
      const { fetchImpl } = nativeService();
      assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, 2);
    });
  }
}

for (const mode of ['direct', 'isolated', 'wide']) {
  for (const [field, values, total, valid] of [
    ['reasoning_output_tokens', [2, undefined], 1, false],
    ['reasoning_output_tokens', [2, undefined], 2, true],
    ['reasoning_output_tokens', [2, undefined], 3, true],
    ['reasoning_output_tokens', [2, undefined], 4, false],
    ['cached_input_tokens', [4, undefined, 0], 1, false],
    ['cached_input_tokens', [4, undefined, 0], 4, true],
    ['cache_write_input_tokens', [4, undefined, 0], 1, false],
    ['cache_write_input_tokens', [4, undefined, 0], 4, true],
  ]) {
    test('explicit neighboring subset bounds with unknown contributions, ' + mode + ', ' + field + ', total=' + total, async t => {
      const events = sharedSpan(values.map((_, i) => ['part-' + i]));
      for (const [i, event] of events.entries()) {
        const n = Math.floor(i / 3);
        event.timestamp = new Date(Date.parse(bounds.start) + (n - values.length + 1) * 1000).toISOString();
        if (event.type === 'token_usage_record') event.payload.usage = { ...snapshot(11, n ? 1 : 3), [field]: values[n] };
        if (event.type === 'event_msg') event.payload.info.total_token_usage = snapshot(11 * (n + 1), n + 3);
      }
      events.at(-1).payload.info.total_token_usage[field] = total;
      const roots = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
        checkpointFixture(t, events.filter(e => e.type !== 'event_msg'))];
      const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
      await checkNative(await readRoots(t, roots, mode !== 'direct', period), valid ? [11, 0, 0, 1, 0] : undefined);
    });
  }
  for (const split of [false, true]) {
    test('prior turn outside the closed interval is irrelevant, ' + mode + ', split=' + split, async t => {
      const events = sharedSpan([['x', 0, 0], ['a', 1], ['a', 1], ['a', 1, 3]]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 3) * 1000).toISOString();
      const roots = split ? [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')] : [events];
      const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
      const config = await readRoots(t, roots.map(events => checkpointFixture(t, events)), mode !== 'direct', period);
      await checkNative(config, [11, 0, 0, 1, 1]);
    });
  }
}

for (const mode of ['direct', 'isolated', 'wide']) {
  for (const total of [1, 2]) {
    test('unknown neighboring turn can use only its own output, ' + mode + ', total=' + total, async t => {
      const events = sharedSpan([['a', 0], ['b'], ['c', 0, total]]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
      const roots = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
        checkpointFixture(t, events.filter(e => e.type !== 'event_msg'))];
      const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
      await checkNative(await readRoots(t, roots, mode !== 'direct', period), total === 1 ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

for (const mode of ['direct', 'isolated', 'wide']) {
  for (const field of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
    for (const split of [false, true]) {
      for (const valid of [false, true]) {
        test('neighboring calls retain individual limits across intervals, ' + mode + ', ' + field + ', split=' + split + ', valid=' + valid, async t => {
          const events = sharedSpan([['a'], ['a'], ['b']]);
          const capacity = field === 'reasoning_output_tokens' ? 1 : 11;
          for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
          events[1].payload.usage[field] = 0;
          if (split) {
            events[2].payload.info.total_token_usage[field] = 0;
            events[4].payload.usage[field] = 1;
          }
          events[7].payload.usage[field] = split ? 1 : 0;
          events[8].payload.info.total_token_usage[field] = split ? (valid ? 2 : 1) : (valid ? capacity : capacity + 1);
          const roots = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
            checkpointFixture(t, events.filter(e => e.type !== 'event_msg'))];
          const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
          const config = await readRoots(t, roots, mode !== 'direct', period);
          const expected = !split ? [11, 0, 0, 1, 0] : field === 'reasoning_output_tokens' ? [11, 0, 0, 1, 1] :
            field === 'cached_input_tokens' ? [10, 1, 0, 1, 0] : [10, 0, 1, 1, 0];
          await checkNative(config, valid ? expected : undefined);
        });
      }
    }
  }
}

test('duplicate boundary evidence cannot increase an allowance or suppress unrelated calls', async t => {
  const events = sharedSpan([['a', 0], ['a'], ['b', 0, 2], ['other', 0, 2]]);
  for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
  const calls = events.filter(e => e.type !== 'event_msg');
  const roots = [checkpointFixture(t, events.filter(e => e.type !== 'token_usage_record')),
    checkpointFixture(t, calls), checkpointFixture(t, calls)];
  const config = await readRoots(t, roots, true);
  const { fetchImpl, requests } = nativeService();
  const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
  assert.equal(result.coverage.complete, false);
  assert.deepEqual(result.rows.map(r => r.t), [events.at(-1).timestamp]);
  await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
  assert.ok(requests.every(r => r.method !== 'POST'));
});

test('protected interval groups validate capacities, membership and step references', async t => {
  const events = sharedSpan([['a', 0], ['a'], ['b', 0, 1]]);
  for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
  const config = await journalReader(t, checkpointFixture(t, events), true)();
  const path = config.imports[0].path, body = readFileSync(path, 'utf8');
  assert.ok(!body.includes(events[0].timestamp));
  assert.equal(JSON.parse(body).turnLimits[0][2], 1);
  for (const change of [
    data => { data.turnLimits[0][2] = -1; },
    data => { data.turnLimits[0][3] = -1; },
    data => { data.turnLimits[0][4] = 'false'; },
    data => { data.turnLimits[0][5] = 1.5; },
    data => { data.turnLimits[0][6] = 'other-model'; },
    data => { data.turnLimits[0][0] = data.rows[0].rid; },
    data => { data.boundaries[0][1][0][1][0][0] = '0'.repeat(64); },
    data => { data.boundaries[0][2][0][1] = -1; },
  ]) {
    const data = JSON.parse(body);
    change(data);
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config);
  }
});

for (const mode of ['direct', 'isolated', 'wide']) {
  for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
    for (const split of ['separate', 'supplement']) {
      for (const valid of [false, true]) {
        test('join adjacent subset capacity by response, ' + mode + ', ' + key + ', ' + split + ', valid=' + valid, async t => {
          const events = sharedSpan([['a'], ['a'], ['c']]);
          for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
          const capacity = key === 'reasoning_output_tokens' ? 1 : 11;
          events[7].payload.usage[key] = 0;
          events[8].payload.info.total_token_usage[key] = capacity + (valid ? 0 : 1);
          const first = structuredClone(events.slice(0, 2));
          first[1].payload.usage[key] = 0;
          const sources = [events.filter(e => e.type !== 'token_usage_record'), first,
            events.slice(split === 'separate' ? 3 : 0).filter(e => e.type !== 'event_msg')];
          const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
          await checkNative(await readRoots(t, sources.map(e => checkpointFixture(t, e)), mode !== 'direct', period),
            valid ? [11, 0, 0, 1, 0] : undefined);
        });
      }
    }
    for (const reverse of [false, true]) {
      for (const scenario of ['valid', 'invalid', 'disputed']) {
        test('complementary endpoints across midnight, ' + mode + ', ' + key + ', reverse=' + reverse + ', ' + scenario, async t => {
          const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
          const cap = key === 'reasoning_output_tokens' ? 1 : 11;
          const roots = [[0, undefined], [undefined, scenario === 'invalid' ? cap + 1 : 1]].map(([a, b]) =>
            checkpointFixture(t, [cumulative({ ...snapshot(11, 1), [key]: a }, before), cumulative({ ...snapshot(22, 2), [key]: b })]));
          if (scenario === 'disputed') roots.push(checkpointFixture(t, [record('current', { ...snapshot(11, 1), [key]: 0 })]));
          const period = mode === 'wide' ? { start: before, end: bounds.end } : bounds;
          const config = await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period);
          const expected = key === 'reasoning_output_tokens' ? [11, 0, 0, 1, 1] :
            key === 'cached_input_tokens' ? [10, 1, 0, 1, 0] : [10, 0, 1, 1, 0];
          await checkNative(config, scenario === 'valid' ? expected : undefined);
        });
      }
    }
  }
}

test('protected endpoint evidence is bounded and scoped to a physical step', async t => {
  const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
  const root = checkpointFixture(t, [cumulative(snapshot(11, 1, 0), before), cumulative(snapshot(22, 2))]);
  const config = await journalReader(t, root, true)();
  const path = config.imports[0].path, body = readFileSync(path, 'utf8');
  const [step, turn, prior, input, output, start, end] = JSON.parse(body).endpoints[0];
  assert.match(step, /^[0-9a-f]{64}$/);
  assert.match(turn, /^[0-9a-f]{64}$/);
  assert.match(prior, /^[0-9a-f]{64}$/);
  assert.deepEqual([input, output, start, end], [11, 1, [0, null, null], [null, null, null]]);
  assert.ok(!body.includes(before));
  for (const [index, bad] of ['bad', 'bad', 'other', -1, null, [0.5, null, null], [], 'extra'].entries()) {
    const data = JSON.parse(body);
    data.endpoints[0][index] = bad;
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config);
  }
});

for (const mode of ['direct', 'isolated', 'wide']) {
  for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
    test('incompatible baseline counts on matching transitions, ' + mode + ', ' + key, async t => {
      const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
      const roots = [0, 1].map(n => checkpointFixture(t, [
        cumulative({ ...snapshot(11, 1), [key]: n }, before), cumulative({ ...snapshot(22, 2), [key]: n + 1 }),
      ]));
      const period = mode === 'wide' ? { start: before, end: bounds.end } : bounds;
      await checkNative(await readRoots(t, roots, mode !== 'direct', period));
    });
  }
}

for (const mode of ['direct', 'isolated', 'wide']) {
  const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
  const period = mode === 'wide' ? { start: before, end: bounds.end } : bounds;
  for (const reverse of [false, true]) {
    for (const length of [2, 4]) for (const valid of [false, true]) {
      test('split multi-step endpoints, ' + mode + ', ' + length + ', reverse=' + reverse + ', valid=' + valid, async t => {
        const roots = [true, false].map(first => checkpointFixture(t, Array.from({ length: length + 1 }, (_, i) =>
          cumulative(snapshot(11 * (i + 1), i + 1, first ? (i ? undefined : 0) : (i === length ? length + Number(!valid) : undefined)),
            new Date(Date.parse(before) + i * 1000).toISOString()))));
        const config = await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period);
        if (!valid) return checkNative(config);
        const { fetchImpl } = nativeService();
        assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl })).refresh.accepted, length);
      });
    }
    if (mode === 'wide') continue; // A wide export requires complete primary counters on both days.
    for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
      for (const valid of [false, true]) {
        test('join neighboring capacity with sparse counts, ' + key + ', ' + mode + ', reverse=' + reverse + ', valid=' + valid, async t => {
          const events = sharedSpan([['a'], ['a'], ['c']]);
          for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(before) + (Math.floor(i / 3) - 1) * 1000).toISOString();
          events[7].payload.usage[key] = 0;
          events[8].payload.info.total_token_usage[key] = (key === 'reasoning_output_tokens' ? 1 : 11) + Number(!valid);
          const sparse = structuredClone(events.slice(0, 2));
          sparse[1].payload.usage = { [key]: 0 };
          const roots = [sparse, events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')]
            .map(events => checkpointFixture(t, events));
          await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct'), valid ? [11, 0, 0, 1, 0] : undefined);
        });
      }
    }
  }
  if (mode !== 'wide') for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
    test('unrelated invalid neighboring counts stay local, ' + mode + ', ' + key, async t => {
      const events = sharedSpan([['old'], ['new', 1]]).filter(e => e.type !== 'event_msg');
      events[1].timestamp = before;
      events[1].payload.usage[key] = 12;
      await checkNative(await readRoots(t, [checkpointFixture(t, events)], mode !== 'direct'), [11, 0, 0, 1, 1]);
    });
  }
}

test('a cycle in the protected primary transitions blocks refresh', async t => {
  const config = await journalReader(t, checkpointFixture(t, [cumulative(snapshot(11, 1)), cumulative(snapshot(22, 2))]), true)();
  const path = config.imports[0].path, data = JSON.parse(readFileSync(path));
  data.endpoints[0][2] = data.endpoints[1][0];
  writeFileSync(path, JSON.stringify(data));
  await checkNative(config);
});

for (const isolated of [false, true]) {
  test('a contradictory neighbor linked to the selected interval is not ignored, isolated=' + isolated, async t => {
    const events = sharedSpan([['a', 2], ['b', 0, 2]]);
    for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
    const roots = [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')];
    await checkNative(await readRoots(t, roots.map(events => checkpointFixture(t, events)), isolated));
  });
}

for (const mode of ['direct', 'isolated', 'wide']) {
  const start = Date.parse(bounds.start);
  const at = seconds => new Date(start + seconds * 1000).toISOString();
  const period = mode === 'wide' ? { start: at(-10), end: bounds.end } : bounds;
  for (const split of [false, true]) {
    for (const valid of [false, true]) {
      for (const sameTurn of [false, true]) {
        test('both cache subsets share one neighboring prompt, ' + mode + ', split=' + split + ', same=' + sameTurn + ', valid=' + valid, async t => {
          const events = sharedSpan([['a'], [sameTurn ? 'a' : 'b']]);
          for (const [i, event] of events.entries()) event.timestamp = at(i < 3 ? -1 : 0);
          Object.assign(events[4].payload.usage, { cached_input_tokens: 0, cache_write_input_tokens: 0 });
          Object.assign(events[5].payload.info.total_token_usage, { cached_input_tokens: 8, cache_write_input_tokens: valid ? 3 : 8 });
          const roots = split ? [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')] : [events];
          const config = await readRoots(t, roots.map(e => checkpointFixture(t, e)), mode !== 'direct', period);
          await checkNative(config, valid ? [11, 0, 0, 1, 0] : undefined);
        });
      }
    }
  }
  for (const reverse of [true, false]) {
    for (const valid of [false, true]) {
      for (const steps of [2, 4]) {
        test('known endpoint earlier than the last neighboring step, ' + mode + ', steps=' + steps + ', reverse=' + reverse + ', valid=' + valid, async t => {
          const roots = [true, false].map(first => checkpointFixture(t, Array.from({ length: steps + 1 }, (_, i) =>
            cumulative(snapshot(11 * (i + 1), i + 1, first ? (i ? undefined : 0) : (i === steps ? steps + Number(!valid) : undefined)),
              at(i - steps)))));
          const config = await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period);
          await checkNative(config, valid ? [11, 0, 0, 1, 0] : undefined);
        });
      }
      for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
        test('neighboring primary bounds apply without explicit subsets, ' + mode + ', ' + key + ', reverse=' + reverse + ', valid=' + valid, async t => {
          const events = sharedSpan([['a'], ['b']]);
          for (const [i, event] of events.entries()) event.timestamp = at(i < 3 ? -1 : 0);
          events[4].payload.usage[key] = 0;
          events[2].payload.info.total_token_usage = snapshot(22, 2);
          events[5].payload.info.total_token_usage = { ...snapshot(33, 3), [key]: (key === 'reasoning_output_tokens' ? 1 : 11) + Number(!valid) };
          const roots = [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')];
          const config = await readRoots(t, (reverse ? roots.reverse() : roots).map(e => checkpointFixture(t, e)), mode !== 'direct', period);
          await checkNative(config, valid ? [11, 0, 0, 1, 0] : undefined);
        });
      }
    }
  }
}

for (const mode of ['direct', 'isolated', 'wide']) {
  for (const reverse of [true, false]) for (const valid of [false, true]) {
    test('separate cache endpoints must fit one prompt, ' + mode + ', reverse=' + reverse + ', valid=' + valid, async t => {
      const events = sharedSpan([['before'], ['today']]);
      const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
      for (const [i, event] of events.entries()) event.timestamp = i < 3 ? before : bounds.start;
      Object.assign(events[4].payload.usage, { cached_input_tokens: 0, cache_write_input_tokens: 0 });
      const calls = checkpointFixture(t, events.filter(e => e.type !== 'event_msg'));
      const roots = ['cached_input_tokens', 'cache_write_input_tokens'].map((key, i) => {
        const steps = structuredClone(events.filter(e => e.type !== 'token_usage_record'));
        steps.at(-1).payload.info.total_token_usage[key] = i && valid ? 3 : 8;
        return checkpointFixture(t, steps);
      });
      roots.push(calls);
      const period = mode === 'wide' ? { start: before, end: bounds.end } : bounds;
      await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period),
        valid ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

test('neighboring transitions contain no rows or timestamps and reject invalid counts', async t => {
  const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
  const root = checkpointFixture(t, [cumulative(snapshot(11, 1), before), cumulative(snapshot(22, 2, 1))]);
  const config = await journalReader(t, root, true)();
  const path = config.imports[0].path, body = readFileSync(path, 'utf8');
  const data = JSON.parse(body);
  assert.equal(data.rows.length, 1);
  assert.equal(data.contextSteps.length, 1);
  assert.equal(data.contextSteps[0][0], data.endpoints[0][2]);
  assert.ok(!body.includes(before));
  assert.doesNotMatch(body, /owned-thread|turn-1/);
  data.contextSteps[0][5][0] = -1;
  writeFileSync(path, JSON.stringify(data));
  await checkNative(config);
});

for (const mode of ['direct', 'isolated', 'wide']) {
  for (const split of [false, true]) for (const swap of [false, true]) {
    for (const [call, checkpoint, total, valid] of [[0, 0, 3, true], [0, 0, 8, false],
      [1, 0, 4, true], [1, 0, 5, false], [0, 2, 5, true], [0, 2, 6, false]]) {
      test('joint cache allocation over differing intervals, ' + mode + ', split=' + split + ', swap=' + swap +
        ', call=' + call + ', checkpoint=' + checkpoint + ', total=' + total, async t => {
        const events = sharedSpan([['a'], ['b'], ['c']]);
        for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
        const keys = ['cached_input_tokens', 'cache_write_input_tokens'];
        const [read, write] = swap ? keys.reverse() : keys;
        events[1].payload.usage[read] = call;
        events[2].payload.info.total_token_usage[write] = checkpoint;
        if (checkpoint) events[5].payload.info.total_token_usage[write] = total;
        Object.assign(events[7].payload.usage, { [read]: 0, [write]: 0 });
        Object.assign(events[8].payload.info.total_token_usage, { [read]: 8, [write]: total });
        const roots = split ? [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')] : [events];
        const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
        const config = await readRoots(t, roots.map(e => checkpointFixture(t, e)), mode !== 'direct', period);
        await checkNative(config, valid ? [11, 0, 0, 1, 0] : undefined);
      });
    }
  }
}

for (const mode of ['direct', 'isolated', 'wide']) {
  test('many interchangeable neighboring prompts support a valid cache split, ' + mode, async t => {
    const events = sharedSpan(Array.from({ length: 81 }, (_, i) => ['turn-' + i]));
    for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 80) * 1000).toISOString();
    Object.assign(events.at(-2).payload.usage, { cached_input_tokens: 0, cache_write_input_tokens: 0 });
    Object.assign(events.at(-1).payload.info.total_token_usage, { cached_input_tokens: 440, cache_write_input_tokens: 440 });
    const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
    const roots = [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')];
    await checkNative(await readRoots(t, roots.map(e => checkpointFixture(t, e)), mode !== 'direct', period), [11, 0, 0, 1, 0]);
  });
}

for (const mode of ['direct', 'isolated', 'wide']) {
  const at = seconds => new Date(Date.parse(bounds.start) + seconds * 1000).toISOString();
  const period = mode === 'wide' ? { start: at(-2), end: bounds.end } : bounds;
  for (const split of [false, true]) {
    const sources = (t, events) => readRoots(t, (split ? [events.filter(e => e.type !== 'token_usage_record'),
      events.filter(e => e.type !== 'event_msg')] : [events]).map(e => checkpointFixture(t, e)), mode !== 'direct', period);
    for (const same of [false, true]) for (const valid of [false, true]) {
      test('zero input closes a cache interval, ' + mode + ', split=' + split + ', same=' + same + ', valid=' + valid, async t => {
        const events = sharedSpan([['a'], ['b'], [same ? 'b' : 'c']]);
        for (const [i, event] of events.entries()) event.timestamp = at(Math.floor(i / 3) - 2);
        const zeros = { cached_input_tokens: 0, cache_write_input_tokens: 0 };
        Object.assign(events[2].payload.info.total_token_usage, zeros);
        Object.assign(events[7].payload.usage, zeros, { input_tokens: 0 });
        Object.assign(events[8].payload.info.total_token_usage, { input_tokens: 22, cached_input_tokens: 8, cache_write_input_tokens: valid ? 3 : 8 });
        await checkNative(await sources(t, events), valid ? [0, 0, 0, 1, 0] : undefined);
      });
    }
    for (const valid of [false, true]) {
      test('zero output closes a reasoning interval, ' + mode + ', split=' + split + ', valid=' + valid, async t => {
        const events = sharedSpan([['a', 0], ['b', 0, valid ? 0 : 1]]);
        for (const [i, event] of events.entries()) event.timestamp = at(i < 3 ? -1 : 0);
        events[4].payload.usage.output_tokens = 0;
        events[5].payload.info.total_token_usage.output_tokens = 1;
        await checkNative(await sources(t, events), valid ? [11, 0, 0, 0, 0] : undefined);
      });
    }
    for (const [key, count, valid] of [['total_tokens', 11, false], ['total_tokens', 12, true],
      ['totalTokens', 13, false], ['reasoningTokens', 2, false], ['reasoningTokens', 1, true], ['cached_input_tokens', -1, false]]) {
      test('linked neighboring counter conflict, ' + mode + ', split=' + split + ', ' + key + '=' + count, async t => {
        const events = sharedSpan([['a', 1], ['b', 0, 1]]);
        for (const [i, event] of events.entries()) event.timestamp = at(i < 3 ? -1 : 0);
        events[1].payload.usage[key] = count;
        await checkNative(await sources(t, events), valid ? [11, 0, 0, 1, 0] : undefined);
      });
    }
  }
}

for (const mode of ['direct', 'isolated', 'wide']) for (const split of [false, true]) {
  for (const valid of [false, true]) {
    test('an explicit all-zero call can close an interval without creating a second charge, ' + mode + ', split=' + split + ', valid=' + valid, async t => {
      const events = sharedSpan([['a'], ['b'], ['c']]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
      const zeros = { cached_input_tokens: 0, cache_write_input_tokens: 0 };
      Object.assign(events[2].payload.info.total_token_usage, zeros);
      Object.assign(events[7].payload.usage, zeros, { input_tokens: 0, output_tokens: 0 });
      Object.assign(events[8].payload.info.total_token_usage, { input_tokens: 22, output_tokens: 2, cached_input_tokens: 8, cache_write_input_tokens: valid ? 3 : 8 });
      const roots = split ? [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')] : [events];
      const period = mode === 'wide' ? { start: events[0].timestamp, end: bounds.end } : bounds;
      await checkNative(await readRoots(t, roots.map(events => checkpointFixture(t, events)), mode !== 'direct', period),
        valid ? [0, 0, 0, 0, 0] : undefined);
    });
  }
}

for (const isolated of [false, true]) for (const reverse of [false, true]) {
  for (const [name, prior, read, write, reason, needed] of [
    ['input only', { input_tokens: 11 }, 0, 0, 1, 12],
    ['output only read', { output_tokens: 1 }, 1, 0, 0, 2],
    ['output only write', { output_tokens: 1 }, 0, 1, 0, 2],
    ['output only both caches', { output_tokens: 1 }, 1, 1, 0, 3],
    ['total only', {}, 1, 1, 1, 3],
    ['total only with read', { cached_input_tokens: 1 }, 1, 1, 1, 3],
    ['total only with reasoning', { reasoning_output_tokens: 1 }, 1, 1, 1, 3],
    ['total only with write', { cache_write_input_tokens: 1 }, 1, 1, 1, 3],
  ]) for (const valid of [false, true]) {
    test('neighboring partial total limits ' + name + ', isolated=' + isolated + ', reverse=' + reverse + ', valid=' + valid, async t => {
      const events = sharedSpan([['a'], ['b', 0, reason]]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
      events[1].payload.usage = { ...prior, total_tokens: needed - Number(!valid) };
      Object.assign(events[4].payload.usage, { cached_input_tokens: 0, cache_write_input_tokens: 0 });
      Object.assign(events[5].payload.info.total_token_usage, { cached_input_tokens: read, cache_write_input_tokens: write });
      const roots = [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')];
      const config = await readRoots(t, (reverse ? roots.reverse() : roots).map(e => checkpointFixture(t, e)), isolated);
      await checkNative(config, valid ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

for (const isolated of [false, true]) for (const valid of [false, true]) {
  for (const [name, a, b, prompt, output, read, write, reason] of [
    ['shared total and zero write', { total_tokens: 2 }, { total_tokens: 1, output_tokens: 0, cache_write_input_tokens: 0 },
      1, 2, 0, valid ? 0 : 1, 1],
    ['partial call and sibling cache', { input_tokens: 1, total_tokens: 1, cached_input_tokens: 0 },
      { output_tokens: 0, cache_write_input_tokens: 1 }, 3, 0, valid ? 1 : 2, 1, 0],
    ['sparse total cannot borrow output', { total_tokens: 2, cached_input_tokens: 0 },
      { output_tokens: 2, cache_write_input_tokens: 0, reasoning_output_tokens: 2 }, 2, 4, 0, 1, valid ? 3 : 4],
  ]) {
    test('sibling budget ' + name + ', isolated=' + isolated + ', valid=' + valid, async t => {
      const events = sharedSpan([['prior'], ['prior'], ['today', 0]]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
      events[1].payload.usage = a;
      events[4].payload.usage = b;
      events[2].payload.info.total_token_usage = snapshot(1, 0);
      events[5].payload.info.total_token_usage = snapshot(prompt, output);
      Object.assign(events[7].payload.usage, { cached_input_tokens: 0, cache_write_input_tokens: 0 });
      events[8].payload.info.total_token_usage = { ...snapshot(prompt + 11, output + 1, reason),
        cached_input_tokens: read, cache_write_input_tokens: write };
      const roots = [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')];
      await checkNative(await readRoots(t, roots.map(e => checkpointFixture(t, e)), isolated), valid ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

for (const isolated of [false, true]) for (const split of [false, true]) {
  for (const [input, output, total, valid] of [
    [undefined, undefined, 13, false], [11, undefined, 13, false], [undefined, 1, 13, false],
    [11, undefined, 12, true], [10, undefined, 11, true], [undefined, 1, 12, true],
    [undefined, 1, 11, true], [10, undefined, 12, false], [undefined, 2, 12, false],
    [12, 1, 13, false], [11, 2, 13, false], [12, 1, undefined, false], [11, 2, undefined, false],
    [12, undefined, undefined, false], [undefined, 2, undefined, false], [10, 1, 11, true],
  ]) {
    test('linked neighboring primary capacities, isolated=' + isolated + ', split=' + split +
      ', input=' + input + ', output=' + output + ', total=' + total, async t => {
      const events = sharedSpan([['a'], ['b', 0, 1]]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (i < 3 ? -1000 : 0)).toISOString();
      events[1].payload.usage = { input_tokens: input, output_tokens: output, total_tokens: total };
      Object.assign(events[5].payload.info.total_token_usage, { cached_input_tokens: 0, cache_write_input_tokens: 0 });
      const roots = split ? [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')] : [events];
      await checkNative(await readRoots(t, roots.map(e => checkpointFixture(t, e)), isolated), valid ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

for (const mode of ['direct', 'isolated', 'wide', 'wide-incomplete']) {
  for (const [input, output, valid] of [[12, 1, false], [11, 2, false], [11, 1, true], [10, 1, true]]) {
    test('linked neighboring calls share both primary capacities, ' + mode + ', input=' + input + ', output=' + output, async t => {
      const events = sharedSpan([['a'], ['a'], ['b', 0, 1]]);
      for (const [i, event] of events.entries()) event.timestamp = new Date(Date.parse(bounds.start) + (Math.floor(i / 3) - 2) * 1000).toISOString();
      events[1].payload.usage = { input_tokens: 11, total_tokens: 12 };
      events[4].payload.usage = { output_tokens: output, total_tokens: input + output };
      // A wider export requires primary counts for every day it selects.
      // A narrower reader cannot certify an already incomplete export.
      if (mode === 'wide') {
        events[1].payload.usage.output_tokens = 1;
        events[4].payload.usage.input_tokens = input;
      }
      const roots = [events.filter(e => e.type !== 'token_usage_record'), events.filter(e => e.type !== 'event_msg')];
      const period = mode.startsWith('wide') ? { start: events[0].timestamp, end: bounds.end } : bounds;
      const config = await readRoots(t, roots.map(e => checkpointFixture(t, e)), mode !== 'direct', period);
      await checkNative(config, valid && mode !== 'wide-incomplete' ? [11, 0, 0, 1, 0] : undefined);
    });
  }
}

for (const isolated of [false, true]) {
  for (const side of ['before', 'after']) for (const reverse of [false, true]) {
    for (const [input, output, total, reasoning, valid] of [
      [11, undefined, 13, undefined, false], [11, 1, 13, undefined, false], [11, 1, 12, 2, false],
      [11, 1, 12, 1, false], [11, 1, 12, 0, true], [11, undefined, 12, 0, true],
    ]) {
      for (const same of [true, false]) test('selected step with only adjacent calls, same=' + same + ', isolated=' + isolated + ', ' + side + ', reverse=' + reverse +
        ', output=' + output + ', total=' + total + ', reasoning=' + reasoning, async t => {
        const timestamp = new Date(side === 'before' ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end)).toISOString();
        const call = { ...record('adjacent', { input_tokens: input, output_tokens: output, total_tokens: total,
          reasoning_output_tokens: reasoning }), timestamp };
        const step = cumulative(snapshot(11, 1, 0));
        const roots = (same ? [[call, step]] : [[call], [step]]).map(e => checkpointFixture(t, same && reverse ? e.reverse() : e));
        await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, isolated), valid ? [11, 0, 0, 1, 0] : undefined);
      });
    }
  }
  for (const split of [false, true]) {
    for (const [input, output, total, valid] of [[10, 1, 11, true], [10, undefined, 11, true], [undefined, 1, 11, true],
      [11, 1, 12, true], [12, 1, 13, false], [11, undefined, 13, false], [10, 1, 12, false]]) {
      test('mixed turn allows unused neighboring capacity, isolated=' + isolated + ', split=' + split +
        ', input=' + input + ', output=' + output + ', total=' + total, async t => {
        const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
        const prior = { ...record('before', { input_tokens: input, output_tokens: output, total_tokens: total,
          reasoning_output_tokens: 1 }), timestamp: before };
        const calls = [prior, record('after', snapshot(11, 1, 0))];
        const steps = [cumulative(snapshot(11, 1), before), cumulative(snapshot(22, 2, 1))];
        const roots = split ? [calls, steps] : [[prior, steps[0], calls[1], steps[1]]];
        await checkNative(await readRoots(t, roots.map(e => checkpointFixture(t, e)), isolated), valid ? [11, 0, 0, 1, 0] : undefined);
      });
    }
  }
}

for (const isolated of [false, true]) for (const split of [false, true]) {
  for (const side of ['before', 'after']) {
    for (const [input, output, reasoning, valid] of [[11, 1, 0, true], [11, 1, 1, false], [12, 1, 0, false], [11, 2, 0, false]]) {
      test('selected call with only adjacent steps, isolated=' + isolated + ', split=' + split + ', ' + side +
        ', input=' + input + ', output=' + output + ', reasoning=' + reasoning, async t => {
        const timestamp = new Date(side === 'before' ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end)).toISOString();
        const step = cumulative(snapshot(11, 1, 0), timestamp);
        const call = record('current', snapshot(input, output, reasoning));
        const roots = split ? [[call], [step]] : [[call, step]];
        await checkNative(await readRoots(t, roots.map(e => checkpointFixture(t, e)), isolated), valid ? [11, 0, 0, 1, 0] : undefined);
      });
    }
  }
}

for (const isolated of [false, true]) {
  for (const side of ['before', 'selected', 'after']) for (const reverse of [false, true]) {
    for (const [name, evidence, valid] of [
      ['bad total', { ...snapshot(11, 1), total_tokens: 13 }, false],
      ['missing output', { input_tokens: 11, total_tokens: 12 }, false],
      ['missing input', { output_tokens: 1, total_tokens: 12 }, false],
      ['bad reasoning', snapshot(11, 1, 2), false],
      ['valid', { ...snapshot(11, 1), total_tokens: 12 }, true],
    ]) {
      test('invalid step in another root, isolated=' + isolated + ', ' + side + ', reverse=' + reverse + ', ' + name, async t => {
        const timestamp = side === 'selected' ? time :
          new Date(side === 'before' ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end)).toISOString();
        const roots = [checkpointFixture(t, [cumulative(evidence, timestamp)]),
          checkpointFixture(t, [record('current', snapshot(11, 1, 0))])];
        await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, isolated), valid ? [11, 0, 0, 1, 0] : undefined);
      });
    }
  }

  for (const side of ['before', 'after']) {
    const timestamp = new Date(side === 'before' ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end)).toISOString();
    for (const split of [false, true]) {
      test('separate call outside receipt owns its step, isolated=' + isolated + ', ' + side + ', split=' + split, async t => {
        const other = { ...record('other', snapshot(11, 1, 0)), timestamp };
        const step = cumulative(snapshot(11, 1, 0), timestamp);
        const current = record('current', snapshot(8, 2, 1));
        const roots = split ? [[other, current], [step]] : [[other, step, current]];
        await checkNative(await readRoots(t, roots.map(e => checkpointFixture(t, e)), isolated), [8, 0, 0, 2, 1]);
      });
    }
    test('invalid step outside receipt in unrelated turn stays local, isolated=' + isolated + ', ' + side, async t => {
      const roots = [checkpointFixture(t, [
        { type: 'turn_context', timestamp, payload: { turn_id: 'unrelated', model: 'gpt-5.4-mini' } },
        cumulative(snapshot(11, 1, 2), timestamp)]), checkpointFixture(t, [record('current', snapshot(11, 1, 0))])];
      await checkNative(await readRoots(t, roots, isolated), [11, 0, 0, 1, 0]);
    });
  }
  for (const withRecovery of [false, true]) test('a contradictory copy invalidates its step and next delta, isolated=' +
    isolated + ', recovery copy=' + withRecovery, async t => {
    const invalid = cumulative({ ...snapshot(11, 1), total_tokens: 13 });
    const recovery = cumulative(snapshot(18, 5), new Date(Date.parse(time) + 1000).toISOString());
    const next = cumulative(snapshot(26, 11), new Date(Date.parse(time) + 2000).toISOString());
    const roots = [checkpointFixture(t, withRecovery ? [invalid, recovery] : [invalid]),
      checkpointFixture(t, [cumulative(snapshot(11, 1)), recovery, next])];
    const config = await readRoots(t, roots, isolated);
    const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
    assert.equal(result.coverage.complete, false);
    assert.deepEqual(result.rows.map(row => [row.in, row.out]), [[8, 6]]);
  });
}

for (const isolated of [false, true]) {
  const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
  test('invalid step cannot leave a second copy of the disputed call, isolated=' + isolated, async t => {
    const roots = [[cumulative(snapshot(11, 1, 2), before)], [record('current', snapshot(11, 1, 0))],
      [cumulative(snapshot(11, 1, 0))]];
    await checkNative(await readRoots(t, roots.map(e => checkpointFixture(t, e)), isolated));
  });

  test('independent adjacent call retains the old ledger guard, isolated=' + isolated, async t => {
    const step = cumulative(legacyShape, before);
    const config = checkpointFixture(t, [step]);
    const { fetchImpl, requests, reported } = nativeService();
    const read = journalReader(t, config, isolated);
    const yesterday = calendarDayBounds({ date: '2026-11-04' });
    assert.equal((await refreshNoriUsage({ config: await read(yesterday), bounds: yesterday, now, fetchImpl })).refresh.accepted, 1);
    const other = { ...record('other', legacyShape), timestamp: before };
    codexJournal(config.codexRoots[0].root, 'checkpoints.jsonl', { events: [other, step, record('current', snapshot(8, 2, 1))] });
    await assert.rejects(refreshNoriUsage({ config: await read(), bounds, now, fetchImpl }), /Conflicting native reported/);
    assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    assert.equal(reported.size, 1);
  });
}

for (const mode of ['direct', 'isolated', 'wide']) for (const side of ['before', 'after']) {
  const offset = side === 'before' ? Date.parse(bounds.start) - 2000 : Date.parse(bounds.end);
  const first = new Date(offset).toISOString(), second = new Date(offset + 1000).toISOString();
  const period = mode !== 'wide' ? bounds : side === 'before' ? { start: first, end: bounds.end } :
    { start: bounds.start, end: new Date(offset + 2000).toISOString() };
  for (const reverse of [false, true]) {
    for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens']) {
      const capacity = key === 'reasoning_output_tokens' ? 1 : 11;
      for (const valid of [false, true]) {
        test('a joined adjacent delta must fit, ' + mode + ', ' + side + ', ' + key + ', reverse=' + reverse + ', valid=' + valid, async t => {
          const copy = (start, end) => checkpointFixture(t, [
            { type: 'turn_context', timestamp: first, payload: { turn_id: 'earlier' } },
            cumulative({ ...snapshot(11, 1), [key]: start }, first),
            { type: 'turn_context', timestamp: second, payload: { turn_id: 'turn-1' } },
            cumulative({ ...snapshot(22, 2), [key]: end }, second),
          ]);
          const roots = [checkpointFixture(t, [record('selected', { ...snapshot(11, 1), [key]: 1 })]),
            copy(0, undefined), copy(undefined, valid ? 1 : capacity + 1)];
          const expected = key === 'reasoning_output_tokens' ? [11, 0, 0, 1, 1] :
            key === 'cached_input_tokens' ? [10, 1, 0, 1, 0] : [10, 0, 1, 1, 0];
          await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period), valid ? expected : undefined);
        });
      }
    }
    for (const independent of [false, true]) {
      test('adjacent copies disagree on a single step, ' + mode + ', ' + side + ', reverse=' + reverse +
        ', independent=' + independent, async t => {
        const roots = [[record('selected', snapshot(11, 2, 0))],
          [cumulative(snapshot(11, 2, 1), first)], [cumulative(snapshot(11, 2, 2), first)]];
        if (independent) roots.push([{ ...record('outside', snapshot(11, 2, 1)), timestamp: first }]);
        const config = await readRoots(t, (reverse ? roots.reverse() : roots).map(e => checkpointFixture(t, e)), mode !== 'direct', period);
        await checkNative(config, independent ? [11, 0, 0, 2, 0] : undefined);
      });
    }
  }
}

for (const isolated of [false, true]) for (const reverse of [false, true]) {
  for (const valid of [false, true]) {
    test('conflicting adjacent prefix cannot supply a baseline, isolated=' + isolated + ', reverse=' + reverse +
      ', valid=' + valid, async t => {
      const first = new Date(Date.parse(bounds.start) - 2000).toISOString();
      const second = new Date(Date.parse(bounds.start) - 1000).toISOString();
      const prefix = { type: 'turn_context', timestamp: first, payload: { turn_id: 'earlier' } };
      const roots = [checkpointFixture(t, [record('selected', snapshot(11, 1, 1))]),
        checkpointFixture(t, [prefix, cumulative(snapshot(11, 1, 0), first),
          { type: 'turn_context', timestamp: second, payload: { turn_id: 'turn-1' } },
          cumulative(snapshot(22, 2, 1), second)]),
        checkpointFixture(t, [prefix, cumulative(snapshot(11, 1, valid ? 0 : 1), first)])];
      await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, isolated), valid ? [11, 0, 0, 1, 1] : undefined);
    });
  }
}

for (const mode of ['direct', 'isolated', 'wide']) for (const reverse of [false, true]) {
  for (const key of ['reasoning_output_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'combined']) {
    for (const valid of [false, true]) {
      test('a broken joined checkpoint cannot be the next baseline, ' + mode + ', ' + key +
        ', reverse=' + reverse + ', valid=' + valid, async t => {
        const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
        const event = (i, fields) => [
          { type: 'turn_context', timestamp: at(i - 3), payload: { turn_id: 'turn-' + i } },
          cumulative({ ...snapshot(11 * i, i), ...fields }, at(i - 3)),
        ];
        const combined = key === 'combined', reasoning = key === 'reasoning_output_tokens';
        const count = reasoning ? 2 : 12;
        const prefix = event(1, combined ? { cached_input_tokens: valid ? 1 : 0, cache_write_input_tokens: 0 } :
          { [key]: valid ? 1 : 0 });
        const longer = [...event(1, {}), ...event(2, combined ? { cached_input_tokens: 6, cache_write_input_tokens: 6 } :
          { [key]: count }), ...event(3, combined ? { cached_input_tokens: 7, cache_write_input_tokens: 6 } : { [key]: count + 1 })];
        const roots = [checkpointFixture(t, prefix), checkpointFixture(t, longer)];
        const period = mode === 'wide' ? { start: at(-2), end: bounds.end } : bounds;
        const config = await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period);
        const expected = reasoning ? [11, 0, 0, 1, 1] : key === 'cache_write_input_tokens' ? [10, 0, 1, 1, 0] : [10, 1, 0, 1, 0];
        await checkNative(config, valid ? expected : undefined);
      });
    }
  }
}

for (const isolated of [false, true]) for (const reverse of [false, true]) {
  for (const side of ['before', 'after', 'selected']) {
    for (const [name, usage] of [['total', { ...snapshot(11, 1, 0), total_tokens: 13 }], ['reasoning', snapshot(11, 1, 2)]]) {
      test('an independent neighboring call owns its broken step, ' + name + ', isolated=' + isolated +
        ', ' + side + ', reverse=' + reverse, async t => {
        const outside = new Date(side === 'after' ? Date.parse(bounds.end) : Date.parse(bounds.start) - 1000).toISOString();
        const calls = [{ ...record('other', snapshot(11, 1, 0)), timestamp: outside }, record('current', snapshot(8, 2, 1))];
        const roots = [checkpointFixture(t, calls), checkpointFixture(t, [cumulative(usage, side === 'selected' ? time : outside)])];
        await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, isolated), side === 'selected' ? undefined : [8, 0, 0, 2, 1]);
      });
    }
  }
}

for (const mode of ['direct', 'isolated', 'wide']) for (const reverse of [false, true]) {
  for (const restore of [false, true]) {
    test('a joined broken baseline affects one successor, ' + mode + ', reverse=' + reverse + ', restored=' + restore, async t => {
      const at = n => new Date(Date.parse(bounds.start) + (n - (restore ? 4 : 3)) * 1000).toISOString();
      const step = (n, reason) => [
        { type: 'turn_context', timestamp: at(n), payload: { turn_id: 't-' + n } },
        cumulative(snapshot(11 * n, n, reason), at(n)),
      ];
      const roots = [checkpointFixture(t, step(1, 0)), checkpointFixture(t, [
        ...step(1, undefined), ...step(2, 2), ...step(3, 3), ...(restore ? step(4, 4) : []),
      ])];
      const period = mode === 'wide' ? { start: at(1), end: bounds.end } : bounds;
      await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period),
        restore ? [11, 0, 0, 1, 1] : undefined);
    });
  }
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const [name, usage] of [
    ['valid', { ...snapshot(11, 3, 2), total_tokens: 14 }],
    ['bad total', { ...snapshot(11, 3, 2), total_tokens: 15 }],
    ['missing output', { input_tokens: 11, total_tokens: 14 }],
    ['reasoning overflow', snapshot(11, 3, 4)],
  ]) {
    for (const recovery of ['zero', 'nonzero', 'repeated zero', 'repeated nonzero', 'none', 'current conflict']) {
      test('recovered same-turn call, isolated=' + isolated + ', ' + layout + ', ' + name + ', ' + recovery, async t => {
        const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
        const prior = { ...record('previous', { ...snapshot(11, 3, 2), total_tokens: 14 }), timestamp: at(-2) };
        const current = { ...record('current', { ...snapshot(8, 2, 1), total_tokens: 10 }), timestamp: at(1) };
        const previous = cumulative(usage, at(-2));
        const nonzero = recovery.endsWith('nonzero'), missing = recovery === 'none';
        const reset = cumulative(nonzero ? snapshot(11, 3, 2) : snapshot(0, 0, 0), at(-1));
        const last = cumulative(nonzero || missing ? snapshot(19, 5, 3) : snapshot(8, 2, recovery === 'current conflict' ? 0 : 1), at(1));
        const repeat = recovery.startsWith('repeated') ? [{ ...reset, timestamp: at(-0.5) }] : [];
        const steps = [previous, ...(missing ? [] : [reset]), ...repeat, last];
        const roots = (layout === 'same' ? [[prior, ...steps.slice(0, -1), current, last]] : [[prior, current], steps])
          .map(events => checkpointFixture(t, events));
        const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated);
        const valid = recovery !== 'current conflict' && (!missing || name === 'valid');
        await checkNative(config, valid ? [8, 0, 0, 2, 1] : undefined);
      });
    }
  }
}

for (const isolated of [false, true]) for (const split of [false, true]) {
  for (const earlier of [false, true]) for (const valid of [false, true]) {
    test('only pre-recovery contributions are isolated, isolated=' + isolated + ', split=' + split +
      ', prefix=' + earlier + ', valid=' + valid, async t => {
      const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
      const after = new Date(Date.parse(bounds.end) + 1000).toISOString();
      const calls = [
        ...(earlier ? [{ ...record('first', snapshot(1, 1, 1)), timestamp: at(-3) }] : []),
        { ...record('previous', snapshot(11, 3, 2)), timestamp: at(-2) },
        { ...record('selected', snapshot(8, 2, 1)), timestamp: at(1) },
        { ...record('next', snapshot(5, 1, 1)), timestamp: after },
      ];
      const steps = [
        ...(earlier ? [cumulative(snapshot(1, 1, 1), at(-3))] : []),
        cumulative({ ...snapshot(11, 3, 2), total_tokens: 15 }, at(-2)),
        cumulative(snapshot(0, 0, 0), at(-1)), cumulative(snapshot(8, 2, 1), at(1)),
        cumulative(snapshot(13, 3, valid ? 2 : 1), after),
      ];
      const roots = split ? [calls, steps] : [[...calls, ...steps]];
      const config = await readRoots(t, roots.map(e => checkpointFixture(t, e)), isolated);
      await checkNative(config, valid ? [8, 0, 0, 2, 1] : undefined);
    });
  }
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const bad of ['total', 'missing', 'reasoning']) for (const shifted of [false, true]) for (const valid of [false, true]) {
    test('restored sequence begins before midnight, isolated=' + isolated + ', ' + layout + ', ' + bad +
      ', shifted=' + shifted + ', valid=' + valid, async t => {
      const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
      const first = bad === 'missing' ? { input_tokens: 11 } :
        bad === 'reasoning' ? snapshot(11, 3, 4) : { ...snapshot(11, 3, 2), total_tokens: 15 };
      const call = (id, counts, n) => ({ ...record(id, counts), timestamp: at(n - (shifted && n < 0 ? 0.25 : 0)) });
      const calls = [call('old', snapshot(11, 3, 2), -4), call('middle', snapshot(6, 1, valid ? 1 : 0), -1),
        call('current', snapshot(8, 2, 1), 1)];
      const steps = [cumulative(first, at(-4)), cumulative(snapshot(0, 0, 0), at(-3)),
        cumulative(snapshot(6, 1, 1), at(-1)), cumulative(snapshot(14, 3, 2), at(1))];
      const roots = (layout === 'same' ? [[...calls, ...steps]] : [calls, steps]).map(e => checkpointFixture(t, e));
      await checkNative(await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated),
        valid ? [8, 0, 0, 2, 1] : undefined);
    });
  }
}

for (const writes of [0, 1]) for (const adjacent of [true, false]) {
  test('busy journal export fits the transport limit, writes=' + writes + ', adjacent=' + adjacent, async t => {
    const prior = Date.parse(bounds.start) - (adjacent ? 2000000 : 0);
    const events = Array.from({ length: 1900 }, (_, i) => cumulative(counters((i + 1) * 100, (i + 1) * 80, (i + 1) * 10),
      new Date(prior + i * 1000).toISOString()));
    for (const [i, e] of events.entries()) {
      e.payload.info.total_token_usage.reasoning_output_tokens = i + 1;
      e.payload.info.total_token_usage.cache_write_input_tokens = (i + 1) * writes;
    }
    const current = record('today', snapshot(8, 2, 1));
    current.payload.turn_id = 'today';
    const config = checkpointFixture(t, [...events, current]);
    const imported = await journalReader(t, config, true)();
    const body = readFileSync(imported.imports[0].path, 'utf8');
    assert.ok(Buffer.byteLength(body) + 1 <= 8_000_000, String(Buffer.byteLength(body)));
    assert.doesNotMatch(body, /owned-thread|turn-1|jsonl/);
    const value = JSON.parse(body);
    assert.equal(value.coverage.complete, true);
    if (adjacent) await checkNative(imported, [8, 0, 0, 2, 1]);
    else {
      const { fetchImpl, reported } = nativeService();
      const old = { ...legacyShape, input_tokens: 100, output_tokens: 10, cached_input_tokens: 80, cache_write_input_tokens: writes, reasoning_output_tokens: 1 };
      const stamp = new Date(prior).toISOString();
      const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', stamp, old])).digest('hex');
      reported.set(rid, { rid, t: stamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
        in: 20 - writes, out: 10, cache_read: 80, cache_write: writes, reasoning: 1, priced: true, cost: 0.42, status: 200 });
      const result = await collectNoriUsageSources({ config: imported, bounds, now, fetchImpl, readNativePrices: true });
      assert.equal(result.coverage.complete, true);
      assert.equal(result.rows.length, 1901);
      assert.equal(result.rows.filter(row => row.rid === rid).length, 1);
    }
    const groups = adjacent ? value.priorGroups : value.checkpointGroups;
    groups[0][1] += '?';
    writeFileSync(imported.imports[0].path, JSON.stringify(value));
    await checkNative(imported);
  });
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const bad of ['total', 'reasoning', 'missing', 'valid']) for (const selectedBad of [false, true]) {
    test('next-day reset separates independent calls, isolated=' + isolated + ', ' + layout + ', ' + bad +
      ', selected conflict=' + selectedBad, async t => {
      const at = n => new Date(Date.parse(bounds.end) + n * 1000).toISOString();
      const last = bad === 'missing' ? { input_tokens: 11 } : bad === 'reasoning' ? snapshot(11, 3, 4)
        : { ...snapshot(11, 3, 2), total_tokens: bad === 'total' ? 15 : 14 };
      const calls = [{ ...record('a', snapshot(8, 2, 1)), timestamp: at(-1) },
        { ...record('b', snapshot(11, 3, 2)), timestamp: at(2) }];
      const steps = [cumulative(snapshot(8, 2, selectedBad ? 0 : 1), at(-1)),
        cumulative(snapshot(0, 0, 0), at(1)), cumulative(last, at(2))];
      const roots = (layout === 'same' ? [[...calls, ...steps]] : [calls, steps]).map(e => checkpointFixture(t, e));
      await checkNative(await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated),
        selectedBad ? undefined : [8, 0, 0, 2, 1]);
    });
  }
}

for (const mode of ['direct', 'isolated', 'wide']) for (const adjacent of [true, false]) {
  for (const missing of ['input', 'output']) {
    test('dense checkpoint inventory rejects a legacy missing ' + missing + ', ' + mode + ', adjacent=' + adjacent, async t => {
      const at = n => new Date(Date.parse(bounds.start) + (n - (adjacent ? 3 : 0)) * 1000).toISOString();
      const steps = [1, 2].map(n => cumulative({ ...counters(100 * n, 80 * n, 10 * n),
        cache_write_input_tokens: n, reasoning_output_tokens: n }, at(n)));
      steps.splice(1, 0, { type: 'turn_context', timestamp: at(2), payload: { turn_id: 'turn-1' } });
      steps.unshift({ type: 'turn_context', timestamp: at(1), payload: { turn_id: 'origin' } });
      const sources = [checkpointFixture(t, steps)];
      if (adjacent) sources.push(checkpointFixture(t, [record('late', { ...counters(100, 80, 10), cache_write_input_tokens: 1 })]));
      const period = mode === 'wide' ? { start: at(0), end: bounds.end } : bounds;
      const config = await readRoots(t, sources, mode !== 'direct', period);
      const { fetchImpl, reported, requests } = nativeService();
      const options = { config, bounds, now, fetchImpl };
      const result = await collectNoriUsageSources(options);
      assert.equal(result.coverage.complete, true);
      assert.equal(result.rows.length, adjacent ? 1 : 2);
      const old = { ...legacyShape, input_tokens: missing === 'input' ? 0 : 100,
        output_tokens: missing === 'output' ? 0 : 10, reasoning_output_tokens: missing === 'output' ? 0 : 1 };
      const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', at(2), old])).digest('hex');
      reported.set(rid, { rid, t: at(2), source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
        in: old.input_tokens, out: old.output_tokens, cache_read: 0, cache_write: 0, reasoning: old.reasoning_output_tokens,
        priced: true, cost: 0.42, status: 200 });
      await assert.rejects(refreshNoriUsage(options), /Conflicting native reported/);
      assert.ok(!requests.some(r => r.method === 'POST'));
    });
  }
}

for (const turns of ['same', 'different']) for (const adjacent of [false, true, 'restored']) {
  test('busy mixed journal, ' + turns + ' turns, adjacent=' + adjacent, async t => {
    const start = Date.parse(bounds.start) - (adjacent ? 2000000 : 0);
    const events = adjacent === 'restored' ? [
      cumulative({ input_tokens: 11 }, new Date(start - 1000).toISOString()),
      cumulative(snapshot(0, 0, 0), new Date(start).toISOString()),
    ] : [];
    for (let n = 1; n <= 1900; n++) {
      const timestamp = new Date(start + n * 1000).toISOString();
      const turn_id = turns === 'same' ? 'turn-1' : 'step-' + n;
      const call = record('response-' + n, { ...counters(100, 80, 10), cache_write_input_tokens: 1 });
      call.payload.turn_id = turn_id;
      events.push({ type: 'turn_context', timestamp, payload: { turn_id } }, { ...call, timestamp },
        cumulative({ ...counters(n * 100, n * 80, n * 10), cache_write_input_tokens: n, reasoning_output_tokens: n }, timestamp));
    }
    if (adjacent) {
      const today = record('today', snapshot(8, 2, 1));
      today.payload.turn_id = 'today';
      events.push(today);
    }
    const imported = await journalReader(t, checkpointFixture(t, events), true)();
    const body = readFileSync(imported.imports[0].path, 'utf8');
    const value = JSON.parse(body);
    assert.equal(value.coverage.complete, true);
    assert.equal(value.rows.length, adjacent ? 1 : 1900);
    assert.ok(Buffer.byteLength(body) + 1 <= 8_000_000, String(Buffer.byteLength(body)));
    const result = await collectNoriUsageSources({ config: imported, bounds, now, readNativePrices: false });
    assert.equal(result.coverage.complete, true);
    assert.equal(result.rows.length, value.rows.length);
  });
}

for (const isolated of [true, false]) for (const layout of ['same', 'split', 'reverse']) {
  for (const bad of ['total', 'missing', 'reasoning', 'valid']) for (const selectedBad of [false, true]) {
    test('next-day reset with no following response, isolated=' + isolated + ', ' + layout + ', ' + bad +
      ', selected conflict=' + selectedBad, async t => {
      const at = n => new Date(Date.parse(bounds.end) + n * 1000).toISOString();
      const last = bad === 'missing' ? { input_tokens: 0 } : bad === 'reasoning' ? snapshot(0, 0, 1)
        : { ...snapshot(0, 0, 0), total_tokens: bad === 'total' ? 1 : 0 };
      const calls = [{ ...record('a', snapshot(8, 2, 1)), timestamp: at(-1) }];
      const steps = [cumulative(snapshot(8, 2, selectedBad ? 0 : 1), at(-1)),
        cumulative(snapshot(0, 0, 0), at(1)), cumulative(last, at(2))];
      const roots = (layout === 'same' ? [[...calls, ...steps]] : [calls, steps]).map(e => checkpointFixture(t, e));
      await checkNative(await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated),
        selectedBad ? undefined : [8, 0, 0, 2, 1]);
    });
  }
}

for (const kind of ['valid', 'truncated', 'digest', 'oversized', 'short bound', 'duplicate', 'rows', 'invalid constraint']) {
  test('protected validation lists check the compressed envelope and decoded fields, ' + kind, async t => {
    const config = await journalReader(t, checkpointFixture(t, [record('a', snapshot(8, 2, 1))]), true)();
    const path = config.imports[0].path;
    const data = JSON.parse(readFileSync(path, 'utf8'));
    const lists = { turnKeys: data.turnKeys };
    if (kind !== 'duplicate') delete data.turnKeys;
    if (kind === 'rows') lists.rows = [];
    if (kind === 'invalid constraint') lists.turnKeys[0][1] = 'invalid';
    // Repeated markers compress well while still referring to the same call.
    lists.turnKeys = Array(10).fill(lists.turnKeys[0]);
    const raw = Buffer.from(JSON.stringify(lists));
    const size = kind === 'oversized' ? 64 * 1024 * 1024 + 1 : raw.length - Number(kind === 'short bound');
    const digest = kind === 'digest' ? '0'.repeat(64) : createHash('sha256').update(raw).digest('hex');
    const bytes = zstdCompressSync(raw);
    data.packedConstraints = [size, digest, (kind === 'truncated' ? bytes.subarray(0, -1) : bytes).toString('base64')];
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config, kind === 'valid' ? [8, 0, 0, 2, 1] : undefined);
  });
}

for (const mode of ['direct', 'isolated', 'wide']) for (const layout of ['same', 'split', 'reverse']) {
  for (const prefix of [false, true]) for (const reason of [0, 1]) for (const later of ['call', 'step', 'both', 'repeated zero']) {
    test('checkpoint-only usage survives independent reset, ' + mode + ', ' + layout +
      ', prefix=' + prefix + ', reasoning=' + reason + ', later=' + later, async t => {
      const at = n => new Date(Date.parse(bounds.end) + n * 1000).toISOString();
      const next = calendarDayBounds({ date: '2026-11-06' });
      const usage = (input, output, reasoning) => ({ ...snapshot(input, output, reasoning), cached_input_tokens: 0,
        cache_write_input_tokens: 0, total_tokens: input + output });
      const calls = later === 'step' ? [] : [{ ...record('b', usage(7, 1, 0)), timestamp: at(2) }];
      const steps = [cumulative(usage(8, 2, reason), at(-1)), cumulative(usage(0, 0, 0), at(1))];
      if (later === 'repeated zero') steps.push(cumulative(usage(0, 0, 0), at(1.25)));
      else if (later !== 'call') steps.push(cumulative(usage(7, 1, 0), at(2)));
      const roots = (layout === 'same' ? [[...calls, ...steps]] : [calls, steps]).map(e => checkpointFixture(t, e));
      if (prefix) roots.push(checkpointFixture(t, [steps[0]]));
      if (layout === 'reverse') roots.reverse();
      const read = period => readRoots(t, roots, mode !== 'direct', mode === 'wide' ? { ...bounds, end: next.end } : period);
      const { fetchImpl, reported } = nativeService();
      const refresh = async period => refreshNoriUsage({ config: await read(period), bounds: period, now, fetchImpl });
      await checkNative(await read(bounds), [8, 0, 0, 2, reason]);
      assert.equal((await refresh(bounds)).refresh.accepted, 1);
      assert.equal((await refresh(next)).refresh.accepted, 1);
      assert.equal((await refresh(bounds)).refresh.skipped, 1);
      assert.equal((await refresh(next)).refresh.skipped, 1);
      assert.equal(reported.size, 2);
      assert.deepEqual([...reported.values()].map(r => [r.in, r.out, r.reasoning]), [[8, 2, reason], [7, 1, 0]]);
    });
  }
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const side of ['before', 'after']) for (const total of [9, 10, 11]) {
    test('a neighboring total checks the selected fallback, isolated=' + isolated + ', ' + layout +
      ', ' + side + ', total=' + total, async t => {
      const edge = Date.parse(side === 'before' ? bounds.start : bounds.end);
      const offset = side === 'before' ? 1000 : -1000;
      const step = cumulative(snapshot(8, 2, 0), new Date(edge + offset).toISOString());
      const call = { ...record('neighbor', { total_tokens: total }), timestamp: new Date(edge - offset).toISOString() };
      const other = record('other', snapshot(7, 1, 0));
      other.payload.turn_id = 'other-turn';
      const sources = (layout === 'same' ? [[call, step, other]] : [[step, other], [call]]).map(e => checkpointFixture(t, e));
      const config = await readRoots(t, layout === 'reverse' ? sources.reverse() : sources, isolated);
      const { fetchImpl, requests } = nativeService();
      const options = { config, bounds, now, fetchImpl };
      const result = await collectNoriUsageSources({ ...options, readNativePrices: false });
      const valid = total <= 10;
      assert.equal(result.coverage.complete, valid);
      assert.deepEqual(result.rows.map(r => [r.in, r.out]).sort(), valid ? [[7, 1], [8, 2]] : [[7, 1]]);
      const receipt = await collectMagpieUsage({ date: bounds.date, sourcesConfig: config, fetchImpl, now });
      assert.equal(receipt.totals.totalTokens, valid ? 18 : 8);
      if (valid) {
        assert.equal((await refreshNoriUsage(options)).refresh.accepted, 2);
        assert.equal((await refreshNoriUsage(options)).refresh.skipped, 2);
      } else await assert.rejects(refreshNoriUsage(options), /refresh refused/);
      assert.equal(requests.filter(r => r.method === 'POST').length, valid ? 2 : 0);
    });
  }
}

for (const isolated of [true, false]) for (const split of [true, false]) for (const reverse of [true, false]) {
  test('an adjacent call cannot rebook a selected step, isolated=' + isolated + ', split=' + split +
    ', later day first=' + reverse, async t => {
    const step = cumulative(legacyShape, new Date(Date.parse(bounds.end) - 1000).toISOString());
    const call = { ...record('late', legacyShape), timestamp: new Date(Date.parse(bounds.end) + 1000).toISOString() };
    const sources = (split ? [[step], [call]] : [[step, call]]).map(e => checkpointFixture(t, e));
    const days = [bounds, calendarDayBounds({ date: '2026-11-06' })];
    if (reverse) days.reverse();
    const { fetchImpl, reported, requests } = nativeService();
    const refresh = async period => refreshNoriUsage({ config: await readRoots(t, sources, isolated, period), bounds: period, now, fetchImpl });
    assert.equal((await refresh(days[0])).refresh.accepted, 1);
    await assert.rejects(refresh(days[1]), /Conflicting native reported/);
    assert.equal(reported.size, 1);
    assert.equal(requests.filter(r => r.method === 'POST').length, 1);
  });
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const baseline of [0, 12]) for (const prior of [false, true]) {
    for (const total of [null, 9, 10, 11, 24, 25]) {
      test('restored checkpoint-only capacity, isolated=' + isolated + ', ' + layout +
        ', baseline=' + baseline + ', prior=' + prior + ', total=' + total, async t => {
        const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
        const calls = [];
        if (prior) calls.push({ ...record('old', snapshot(12, 4, 0)), timestamp: at(-4) });
        if (total != null) calls.push({ ...record('fragment', { total_tokens: total }), timestamp: at(-1) });
        const output = baseline ? 4 : 0;
        const steps = [cumulative(snapshot(11, 3, 0), at(-5)),
          cumulative({ ...snapshot(12, 4, 0), total_tokens: 17 }, at(-4)),
          cumulative(snapshot(baseline, output, 0), at(-3)),
          cumulative(snapshot(baseline + 8, output + 2, 0), at(1))];
        const roots = (layout === 'same' ? [[...steps, ...calls]] : [steps, calls]).map(events => checkpointFixture(t, events));
        const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated);
        await checkNative(config, total == null || total <= 10 ? [8, 0, 0, 2, 0] : undefined);
      });
    }
  }
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const baseline of [0, 12]) for (const reason of [0, 1]) {
    test('a restored response needs no earlier response, isolated=' + isolated + ', ' + layout +
      ', baseline=' + baseline + ', reason=' + reason, async t => {
      const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
      const calls = [{ ...record('today', snapshot(8, 2, reason)), timestamp: at(1) }];
      const output = baseline ? 4 : 0;
      const steps = [cumulative(snapshot(11, 3, 0), at(-5)),
        cumulative({ ...snapshot(12, 4, 0), total_tokens: 17 }, at(-4)),
        cumulative(snapshot(baseline, output, 0), at(-3)),
        cumulative(snapshot(baseline + 8, output + 2, 0), at(1))];
      const roots = (layout === 'same' ? [[...steps, ...calls]] : [steps, calls]).map(events => checkpointFixture(t, events));
      const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated);
      await checkNative(config, reason === 0 ? [8, 0, 0, 2, 0] : undefined);
    });
  }
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const baseline of [0, 11]) for (const prior of [false, true]) {
    for (const [input, reason] of [[8, 0], [9, 0], [8, 1]]) {
      test('a restored adjacent increment constrains the selected response, isolated=' + isolated +
        ', ' + layout + ', baseline=' + baseline + ', prior=' + prior + ', input=' + input + ', reason=' + reason, async t => {
        const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
        const calls = [{ ...record('today', snapshot(input, 2, reason)), timestamp: at(1) }];
        if (prior) calls.unshift({ ...record('previous', snapshot(11, 3, 0)), timestamp: at(-4) });
        const output = baseline ? 3 : 0;
        const steps = [cumulative({ ...snapshot(11, 3, 0), total_tokens: 15 }, at(-4)),
          cumulative(snapshot(baseline, output, 0), at(-3)),
          cumulative(snapshot(baseline + 8, output + 2, 0), at(-1))];
        const roots = (layout === 'same' ? [[...steps, ...calls]] : [steps, calls]).map(events => checkpointFixture(t, events));
        const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated);
        await checkNative(config, input === 8 && !reason ? [8, 0, 0, 2, 0] : undefined);
      });
    }
  }
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const owner of [false, true]) for (const broken of [false, true]) {
    test('only a response after recovery can own an adjacent step, isolated=' + isolated +
      ', ' + layout + ', owner=' + owner + ', broken=' + broken, async t => {
      const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
      const calls = [{ ...record('previous', snapshot(11, 3, 0)), timestamp: at(-5) },
        { ...record('today', snapshot(owner ? 9 : 8, 2, 0)), timestamp: at(1) }];
      if (owner) calls.push({ ...record('other', snapshot(8, 2, 0)), timestamp: at(-2) });
      const steps = [cumulative({ ...snapshot(11, 3, 0), total_tokens: 15 }, at(-5)),
        cumulative(snapshot(0, 0, 0), at(-4)), cumulative(snapshot(8, 2, 0), at(-2))];
      if (broken) steps.push(cumulative({ ...snapshot(8, 2, 0), total_tokens: 11 }, at(-1)));
      const roots = (layout === 'same' ? [[...steps, ...calls]] : [steps, calls]).map(events => checkpointFixture(t, events));
      const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated);
      await checkNative(config, owner ? [9, 0, 0, 2, 0] : broken ? undefined : [8, 0, 0, 2, 0]);
    });
  }
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const prior of [true, false]) for (const repeated of [false, true]) for (const total of [16, 17]) {
    test('restored capacity spans midnight without a selected response, isolated=' + isolated +
      ', ' + layout + ', prior=' + prior + ', repeated=' + repeated + ', total=' + total, async t => {
      const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
      const calls = [{ ...record('old', snapshot(11, 3, 0)), timestamp: at(-5) },
        { ...record('fragment', { total_tokens: total }), timestamp: at(-1) }];
      if (!prior) calls.shift();
      const invalid = n => cumulative({ ...snapshot(11, 3, 0), total_tokens: 15 }, at(n));
      const steps = [...(repeated ? [invalid(-8), cumulative(snapshot(0, 0, 0), at(-7))] : []),
        cumulative(snapshot(11, 3, 0), at(-5)), invalid(-4), cumulative(snapshot(0, 0, 0), at(-3)),
        cumulative(snapshot(5, 1, 0), at(-2)), cumulative(snapshot(13, 3, 0), at(1))];
      const roots = (layout === 'same' ? [[...steps, ...calls]] : [steps, calls]).map(events => checkpointFixture(t, events));
      const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated);
      await checkNative(config, total === 16 ? [8, 0, 0, 2, 0] : undefined);
    });
  }
}

function repeatedRecovery(selected, priorReason = 0) {
  const at = n => new Date(Date.parse(bounds.start) + n * 1000).toISOString();
  const invalid = n => cumulative({ ...snapshot(11, 3, 0), total_tokens: 15 }, at(n));
  const prefix = [invalid(-7), cumulative(snapshot(0, 0, 0), at(-6)), cumulative(snapshot(5, 1, priorReason), at(-5))];
  const steps = [...prefix, invalid(-4), cumulative(snapshot(0, 0, 0), at(-3)),
    cumulative(snapshot(8, 2, 0), at(selected ? 1 : -1))];
  return { at, steps, prefix };
}

for (const isolated of [false, true]) for (const reverse of [false, true]) {
  const label = ', isolated=' + isolated + ', reverse=' + reverse;
  for (const total of [9, 10, 11, 16, 17]) {
    test('a prefix cannot restore capacity before the latest recovery, total=' + total + label, async t => {
      const { at, steps, prefix } = repeatedRecovery(true);
      const fragment = { ...record('fragment', { total_tokens: total }), timestamp: at(-1) };
      const roots = [steps, [fragment], prefix].map(events => checkpointFixture(t, events));
      const config = await readRoots(t, reverse ? roots.reverse() : roots, isolated);
      await checkNative(config, total <= 10 ? [8, 0, 0, 2, 0] : undefined);
    });
  }
  for (const selected of [false, true]) for (const prior of [false, true]) for (const reason of [0, 1]) {
    test('a prefix cannot change the restored response, selected step=' + selected +
      ', prior call=' + prior + ', reasoning=' + reason + label, async t => {
      const { at, steps, prefix } = repeatedRecovery(selected, 1);
      const calls = [{ ...record('today', snapshot(8, 2, reason)), timestamp: at(1) }];
      if (prior) calls.unshift({ ...record('old', snapshot(5, 1, 1)), timestamp: at(-5) });
      const roots = [steps, calls, prefix].map(events => checkpointFixture(t, events));
      const config = await readRoots(t, reverse ? roots.reverse() : roots, isolated);
      await checkNative(config, reason ? undefined : [8, 0, 0, 2, 0]);
    });
  }
}

for (const missing of [true, false]) {
  test('a protected continuation needs a full block list, missing=' + missing, async t => {
    const { steps, at } = repeatedRecovery(false);
    const imported = await journalReader(t, checkpointFixture(t, [
      ...steps, { ...record('today', snapshot(8, 2, 0)), timestamp: at(1) },
    ]), true)();
    await checkNative(imported, [8, 0, 0, 2, 0]);
    const path = imported.imports[0].path, body = readFileSync(path, 'utf8');
    assert.ok(!body.includes(at(-1)));
    const data = JSON.parse(body);
    const [, , step] = data.turnKeys.find(([, type]) => type === 'continued');
    const i = data.callWindows.findIndex(([, id]) => id === step);
    assert.notEqual(i, -1);
    if (missing) data.callWindows.splice(i, 1);
    else data.callWindows[i][2] = data.callWindows[i][2].slice(0, -4);
    writeFileSync(path, JSON.stringify(data));
    await checkNative(imported);
  });
}

for (const isolated of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const before of [false, true]) for (const checkpoint of [false, true]) {
    test('copies of one response across midnight, isolated=' + isolated + ', ' + layout +
      ', earlier=' + before + ', checkpoint=' + checkpoint, async t => {
      const edge = Date.parse(before ? bounds.start : bounds.end), offset = before ? 1000 : -1000;
      const at = new Date(edge + offset).toISOString(), outside = new Date(edge - offset).toISOString();
      const complete = { ...snapshot(8, 2, 0), cached_input_tokens: 0, cache_write_input_tokens: 0 };
      for (const [other, valid] of [
        [{ total_tokens: 11 }, false],
        [{ ...complete, total_tokens: 11 }, false],
        [snapshot(8, 2, 3), false],
        [{ input_tokens: 7 }, false],
        [{ output_tokens: 1 }, false],
        [{ reasoning_output_tokens: 1 }, false],
        [{ cached_input_tokens: 1 }, false],
        [{ cache_write_input_tokens: 1 }, false],
        [{ ...complete, total_tokens: 10 }, true],
        [{ total_tokens: 10 }, true],
        [{ input_tokens: 8 }, true],
      ]) {
        const today = [{ ...record('same', complete), timestamp: at }];
        if (checkpoint) today.push(cumulative(complete, at));
        const copy = { ...record('same', other), timestamp: outside };
        const roots = (layout === 'same' ? [[...today, copy]] : [today, [copy]]).map(events => checkpointFixture(t, events));
        const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, isolated);
        await checkNative(config, valid ? [8, 0, 0, 2, 0] : undefined);
      }
    });
  }
}

for (const isolated of [false, true]) {
  for (const same of [true, false]) {
    test('cross-day subsets constrain one response without supplying a primary, same root=' + same +
      ', isolated=' + isolated, async t => {
      const timestamp = new Date(Date.parse(bounds.start) - 1000).toISOString();
      const details = { ...snapshot(8, 2, 1), total_tokens: 10, cached_input_tokens: 3,
        cache_write_input_tokens: 2, cache_write_1h: 1 };
      const other = { ...record('same', details), timestamp };
      for (const [current, valid] of [[snapshot(8, 2), true], [{ input_tokens: 8 }, false],
        [{ output_tokens: 2 }, false], [{ ...details, cache_write_1h: 0 }, false]]) {
        const today = record('same', current);
        const roots = (same ? [[other, today]] : [[other], [today]]).map(events => checkpointFixture(t, events));
        await checkNative(await readRoots(t, roots, isolated), valid ? [3, 3, 2, 2, 1] : undefined);
      }
    });
  }

  test('ACP copies across midnight constrain the OpenClaw net prompt, isolated=' + isolated, async t => {
    const timestamp = new Date(Date.parse(bounds.end) + 1000).toISOString();
    const acp = nativeFixture(t, true, []);
    codexJournal(acp.codexRoots[0].root, 'calls.jsonl', { model: 'gpt-6.2-sol', events: [
      { ...record('same', { ...snapshot(8, 2, 1), cached_input_tokens: 3, total_tokens: 10 }), timestamp },
    ] });
    const source = await journalReader(t, acp, isolated)();
    for (const [input, totalTokens, valid] of [[5, 10, true], [5, 7, false], [8, 10, false], [undefined, 10, false]]) {
      const profile = nativeFixture(t, false, [{ input, output: 2, totalTokens }]);
      await checkNative({ ...source, ...profile }, valid ? [5, 3, 0, 2, 1] : undefined);
    }
  });
}

for (const reverse of [true, false]) {
  test('narrowing a wide export checks a matching response across midnight, reverse=' + reverse, async t => {
    const timestamp = new Date(Date.parse(bounds.start) - 1000).toISOString();
    for (const amount of [0, 1]) {
      const today = checkpointFixture(t, [record('same', snapshot(8, 2, 0)), cumulative(snapshot(8, 2, 0))]);
      const previous = checkpointFixture(t, [{ ...record('same', snapshot(8, 2, amount)), timestamp }]);
      const config = await readRoots(t, reverse ? [previous, today] : [today, previous], true,
        { start: timestamp, end: bounds.end });
      await checkNative(config, amount === 0 ? [8, 0, 0, 2, 0] : undefined);
    }
  });
}

function adjacentJournal(t, usage, { turn, model, before, response = 'same' }) {
  const root = fixture(t), copy = record(response, usage);
  copy.timestamp = new Date(before ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end) + 1000).toISOString();
  if (!turn) delete copy.payload.turn_id;
  copy.payload.model = model;
  codexJournal(root, 'copy.jsonl', { events: [copy], withContext: turn });
  return { codexRoots: [{ id: 'acp', root }] };
}

for (const isolated of [false, true]) for (const before of [false, true]) for (const reverse of [false, true]) {
  const label = ', isolated=' + isolated + ', before=' + before + ', reverse=' + reverse;
  for (const [usage, valid] of [[{ total_tokens: 11 }, false], [{ reasoning_output_tokens: 3 }, false],
    [{ total_tokens: 10 }, true]]) {
    test('provider response ID without turn context, ' + JSON.stringify(usage) + label, async t => {
      const call = snapshot(8, 2, 0);
      const roots = [checkpointFixture(t, [record('same', call), cumulative(call)]),
        adjacentJournal(t, usage, { before, turn: false, model: 'gpt-5.4-mini' })];
      await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, isolated), valid ? [8, 0, 0, 2, 0] : undefined);
    });
  }
  for (const turn of [false, true]) for (const model of ['gpt-5.4-mini', 'other-model']) {
    test('only matching models can supply adjacent subsets, turn=' + turn + ', model=' + model + label, async t => {
      const roots = [checkpointFixture(t, [record('same', snapshot(8, 2))]),
        adjacentJournal(t, { cached_input_tokens: 7, reasoning_output_tokens: 1 }, { before, turn, model })];
      await checkNative(await readRoots(t, reverse ? roots.reverse() : roots, isolated),
        model === 'gpt-5.4-mini' ? [1, 7, 0, 2, 1] : undefined);
    });
  }
}

for (const isolated of [false, true]) {
  test('a response without turn context still owns its local checkpoint, isolated=' + isolated, async t => {
    for (const input of [8, 9]) {
      const root = fixture(t), call = record('orphan', snapshot(8, 2, 0));
      delete call.payload.turn_id;
      call.payload.model = 'gpt-5.4-mini';
      codexJournal(root, 'calls.jsonl', { withContext: false, events: [call, cumulative(snapshot(input, 2, 0))] });
      const config = await journalReader(t, { codexRoots: [{ id: 'acp', root }] }, isolated)();
      await checkNative(config, input === 8 ? [8, 0, 0, 2, 0] : undefined);
    }
  });
}

for (const isolated of [false, true]) for (const reverse of [true, false]) {
  test('model evidence stays with the reported subset, isolated=' + isolated + ', reverse=' + reverse, async t => {
    const today = checkpointFixture(t, [record('same', snapshot(8, 2))]);
    const known = adjacentJournal(t, { cached_input_tokens: 3 }, { turn: true, before: true });
    const unknown = adjacentJournal(t, { reasoning_output_tokens: 1 }, { turn: false, before: false });
    const roots = reverse ? [unknown, known, today] : [today, known, unknown];
    await checkNative(await readRoots(t, roots, isolated), [5, 3, 0, 2, 0]);
    const bad = adjacentJournal(t, { total_tokens: 11 }, { turn: false, before: false });
    await checkNative(await readRoots(t, [...roots, bad], isolated));
  });
}

for (const model of ['gpt-5.4-mini', 'other-model']) {
  test('narrowed exports check a response without turn context, model=' + model, async t => {
    const today = checkpointFixture(t, [record('same', snapshot(8, 2))]);
    const other = adjacentJournal(t, { ...snapshot(8, 2, 1), cached_input_tokens: 3 }, { before: true, turn: false, model });
    const source = await readRoots(t, [today, other], true,
      { start: new Date(Date.parse(bounds.start) - 2000).toISOString(), end: bounds.end });
    await checkNative(source, model === 'gpt-5.4-mini' ? [5, 3, 0, 2, 1] : undefined);
  });
}

for (const isolated of [false, true]) for (const before of [false, true]) {
  const label = ', isolated=' + isolated + ', before=' + before;
  for (const [usage, valid] of [[{ total_tokens: 9 }, true], [{ total_tokens: 10 }, true],
    [{ total_tokens: 11 }, false], [{ reasoning_output_tokens: 3 }, false]]) {
    test('journal without turn context checks neighboring fragments, ' + JSON.stringify(usage) + label, async t => {
      const root = fixture(t), call = record('fragment', usage);
      delete call.payload.turn_id;
      call.timestamp = new Date(before ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end) + 1000).toISOString();
      const events = [call, cumulative(snapshot(8, 2))];
      codexJournal(root, 'local.jsonl', { withContext: false, events: before ? events : events.reverse() });
      const config = await journalReader(t, { codexRoots: [{ id: 'acp', root }] }, isolated)();
      await checkNative(config, valid ? [8, 0, 0, 2, 0] : undefined);
    });
  }
  for (const [first, next, explicit, expected] of [
    ['other-model', 'gpt-5.4-mini', undefined, undefined],
    ['gpt-5.4-mini', 'other-model', undefined, [1, 7, 0, 2, 0]],
    ['other-model', 'gpt-5.4-mini', 'gpt-5.4-mini', [1, 7, 0, 2, 0]],
    ['gpt-5.4-mini', 'gpt-5.4-mini', 'other-model', undefined],
    [undefined, 'gpt-5.4-mini', undefined, [8, 0, 0, 2, 0]],
  ]) {
    test('late response uses its own model, A=' + first + ', B=' + next + ', explicit=' + explicit + label, async t => {
      const root = fixture(t), call = record('same', { cached_input_tokens: 7 });
      const timestamp = new Date(before ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end) + 1000).toISOString();
      const context = (turn_id, model) => ({ type: 'turn_context', timestamp, payload: { turn_id, model } });
      call.payload.turn_id = 'a';
      call.payload.model = explicit;
      codexJournal(root, 'copy.jsonl', { withContext: false, events: [
        context('a', first), context('b', next), { ...call, timestamp },
      ] });
      const config = await readRoots(t, [checkpointFixture(t, [record('same', snapshot(8, 2))]),
        { codexRoots: [{ id: 'acp', root }] }], isolated);
      await checkNative(config, expected);
    });
  }
}

for (const isolated of [false, true]) {
  for (const input of [8, 9]) {
    test('thread without turn context reconciles separate journal files, input=' + input + ', isolated=' + isolated, async t => {
      const root = fixture(t), call = record('same', snapshot(input, 2, 0));
      delete call.payload.turn_id;
      call.payload.model = 'gpt-5.4-mini';
      codexJournal(root, 'copy.jsonl', { withContext: false, events: [call] });
      codexJournal(root, 'orig.jsonl', { withContext: false, events: [cumulative(snapshot(8, 2, 0))] });
      const config = await journalReader(t, { codexRoots: [{ id: 'acp', root }] }, isolated)();
      await checkNative(config, input === 8 ? [8, 0, 0, 2, 0] : undefined);
    });
  }
  test('delayed call retains the model at the time of its own turn, isolated=' + isolated, async t => {
    const root = fixture(t), call = record('same', snapshot(8, 2, 0));
    const context = (turn_id, model) => ({ type: 'turn_context', timestamp: time, payload: { turn_id, model } });
    codexJournal(root, 'copy.jsonl', { withContext: false, events: [
      context('turn-1', 'gpt-5.4-mini'), context('turn-2', 'other-model'), call, context('turn-1', 'later-model'),
    ] });
    const config = await journalReader(t, { codexRoots: [{ id: 'acp', root }] }, isolated)();
    const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
    assert.deepEqual(result.rows.map(row => row.model), ['gpt-5.4-mini']);
    await checkNative(config, [8, 0, 0, 2, 0]);
  });
}

for (const isolated of [false, true]) {
  for (const split of [false, true]) for (const before of [false, true]) {
    const label = ', isolated=' + isolated + ', split=' + split + ', before=' + before;
    for (const [id, usage, valid] of [
      ['bad id', { total_tokens: 11 }, false],
      [{}, { output_tokens: 2, reasoning_output_tokens: 3 }, false],
      ['valid', { total_tokens: 9 }, true],
      [undefined, { total_tokens: 9 }, true],
    ]) {
      test('neighboring response identity ' + JSON.stringify(id) + label, async t => {
        const timestamp = new Date(before ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end) + 1000).toISOString();
        const call = { ...record(id, usage), timestamp }, step = cumulative(snapshot(8, 2, 0));
        const sources = split ? [checkpointFixture(t, [call]), checkpointFixture(t, [step])]
          : [checkpointFixture(t, before ? [call, step] : [step, call])];
        const config = await readRoots(t, sources, isolated);
        await checkNative(config, valid ? [8, 0, 0, 2, 0] : undefined);
      });
    }
  }
  for (const mixed of [false, true]) for (const active of ['turn-1', 'turn-2', undefined]) {
    test('delayed checkpoint checks pre-upgrade context ID, active=' + active + ', isolated=' + isolated + ', mixed=' + mixed, async t => {
      const root = fixture(t), step = cumulative(snapshot(8, 2, 0));
      const context = turn_id => ({ type: 'turn_context', timestamp: time, payload: { turn_id, model: 'gpt-5.4-mini' } });
      step.payload.turn_id = 'turn-1';
      step.payload.model = 'gpt-5.4-mini';
      const events = active ? [context('turn-1'), context(active), step] : [context(undefined), step];
      if (mixed) {
        // A copy under the declared turn should not hide the historical
        // context used by another file containing this same transition.
        codexJournal(root, 'a.jsonl', { events: [record('actual', snapshot(8, 2, 0)), step] });
      }
      codexJournal(root, 'late.jsonl', { withContext: false, events });
      const config = await journalReader(t, { codexRoots: [{ id: 'acp', root }] }, isolated)();
      const { reported, fetchImpl } = nativeService();
      const old = { input_tokens: 8, output_tokens: 2, cached_input_tokens: 0, cache_write_input_tokens: 0, reasoning_output_tokens: 0 };
      const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', active, time, old])).digest('hex');
      reported.set(rid, { rid, t: time, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
        in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
      assert.equal(result.refresh.accepted, 0);
      assert.equal(result.refresh.skipped, 1);
      assert.equal(reported.size, 1);
    });
  }
}

for (const mode of ['direct', 'protected', 'wide']) for (const reverse of [false, true]) {
  for (const old of [false, true]) for (const sparse of [false, true]) {
    const label = mode + ', reverse=' + reverse + ', old=' + old + ', sparse=' + sparse;
    test('mixed adjacent journal retains the reported checkpoint, ' + label, async t => {
      const before = new Date(Date.parse(bounds.start) - 1000).toISOString();
      const after = new Date(Date.parse(bounds.start) + 1000).toISOString();
      const counts = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(counts, before);
      const { fetchImpl, requests, reported } = nativeService();
      if (old) {
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(['codex', 'owned-thread', 'turn-1', before, counts])).digest('hex');
        reported.set(rid, { rid, t: before, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      } else {
        const yesterday = calendarDayBounds({ date: '2026-11-04' });
        const config = checkpointFixture(t, [step]);
        assert.equal((await refreshNoriUsage({ config, bounds: yesterday, now, fetchImpl })).refresh.accepted, 1);
      }
      const fragment = { ...record('actual', sparse ? { total_tokens: 10 } : counts), timestamp: before };
      const call = { ...record('actual', counts), timestamp: after };
      const roots = [checkpointFixture(t, [step, fragment]), checkpointFixture(t, [call])];
      const period = mode === 'wide' ? { start: before, end: bounds.end } : bounds;
      const config = await readRoots(t, reverse ? roots.reverse() : roots, mode !== 'direct', period);
      // A sparse call in a wide export is already incomplete there.
      // Otherwise require the ledger check itself to reject a second charge.
      const incomplete = mode === 'wide' && sparse;
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }),
        incomplete ? /refresh refused/ : /Conflicting native reported/);
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, old ? 0 : 1);
      if (!incomplete) await checkNative(config, [8, 0, 0, 2, 0]);
    });
  }
}

for (const isolated of [false, true]) for (const before of [false, true]) {
  for (const [name, split, fields] of [
    ['read', { cached_input_tokens: 3 }, [5, 3, 0, 2, 0]],
    ['write', { cache_write_input_tokens: 3 }, [5, 0, 3, 2, 0]],
    ['both', { cached_input_tokens: 2, cache_write_input_tokens: 1 }, [5, 2, 1, 2, 0]],
  ]) {
    test('final OpenClaw prompt must match adjacent evidence, ' + name + ', isolated=' + isolated + ', before=' + before, async t => {
      const profile = nativeFixture(t, false, [{ input: 5, output: 2 }]);
      const neighbor = (usage, model) => {
        const source = adjacentJournal(t, usage, { before, turn: false, model });
        source.codexRoots[0].providerAliases = { 'pilot-openai': 'openai' };
        return source;
      };
      const check = async (roots, expected, current = profile) =>
        checkNative({ ...current, ...await readRoots(t, roots, isolated) }, expected);
      await check([neighbor({ cached_input_tokens: 0, cache_write_input_tokens: 0, total_tokens: 7 })], [5, 0, 0, 2, 0]);
      if (name === 'both') {
        const read = neighbor({ cached_input_tokens: 2 }, 'gpt-6.2-sol');
        const unknownWrite = neighbor({ cache_write_input_tokens: 1, total_tokens: 10 });
        await check([read, unknownWrite]);
        await check([unknownWrite, read]);
      }
      for (const counts of [{}, { total_tokens: 10 }, { input_tokens: 8 }, { ...snapshot(8, 2), total_tokens: 10 }]) {
        const unknown = neighbor({ ...counts, ...split });
        await check([unknown]);
        await check([neighbor({ ...counts, ...split }, 'gpt-6.2-sol')], fields);
        await check([unknown, neighbor(split, 'gpt-6.2-sol')], fields);
        await check([unknown], fields, nativeFixture(t, false, [{ input: 5, output: 2, cacheRead: fields[1], cacheWrite: fields[2] }]));
      }
    });
  }
}

for (const isolated of [false, true]) for (const before of [false, true]) {
  for (const layout of ['same', 'split', 'reverse']) {
    test('trusted adjacent split before checkpoint validation, isolated=' + isolated + ', before=' + before + ', ' + layout, async t => {
      const timestamp = new Date(before ? Date.parse(bounds.start) - 1000 : Date.parse(bounds.end) + 1000).toISOString();
      const root = events => {
        const config = nativeFixture(t, true, []);
        codexJournal(config.codexRoots[0].root, 'calls.jsonl', { model: 'gpt-6.2-sol', events });
        return config;
      };
      const counts = { ...snapshot(8, 2, 0), cached_input_tokens: 3, total_tokens: 10 };
      const step = cumulative(counts);
      const copy = { ...record('same', counts), timestamp };
      const read = async model => {
        const other = { ...copy, payload: { ...copy.payload, model } };
        const sources = layout === 'same' ? [root(before ? [other, step] : [step, other])] : [root([other]), root([step])];
        return readRoots(t, layout === 'reverse' ? sources.reverse() : sources, isolated);
      };
      const config = await read('gpt-6.2-sol');
      const complete = { input: 5, output: 2, totalTokens: 10 };
      for (const model of ['other-model', 'Unknown model']) {
        await checkNative({ ...await read(model), ...nativeFixture(t, false, [complete]) });
      }
      for (const [usage, valid] of [
        [complete, true], [{ ...complete, cacheRead: 3 }, true],
        [{ ...complete, totalTokens: 11 }, false], [{ ...complete, cacheRead: 0 }, false],
        [{ output: 2, totalTokens: 10 }, false], [{ input: 5, totalTokens: 10 }, false],
      ]) {
        await checkNative({ ...config, ...nativeFixture(t, false, [usage]) }, valid ? [5, 3, 0, 2, 0] : undefined);
      }
    });
  }
}

function midnightPair(t, day, before, usage, layout = 'same') {
  const edge = Date.parse(before ? day.start : day.end), offset = before ? 1000 : -1000;
  const step = cumulative({ ...legacyShape, input_tokens: 8, output_tokens: 2 }, new Date(edge + offset).toISOString());
  const call = { ...record('adjacent', usage), timestamp: new Date(edge - offset).toISOString() };
  const groups = layout === 'same' ? [[step, call]] : layout === 'split' ? [[step], [call]] : [[call], [step]];
  return { step, call, roots: groups.map(group => checkpointFixture(t, group)) };
}

for (const before of [false, true]) {
  for (const layout of ['same', 'split', 'reverse']) for (const size of [9, 10, 11]) {
    test('narrowed day retains its checkpoint, before=' + before + ', ' + layout + ', size=' + size, async t => {
      const { roots } = midnightPair(t, bounds, before, snapshot(size - 2, 2, 0), layout);
      const period = { start: new Date(Date.parse(bounds.start) - 2000).toISOString(),
        end: new Date(Date.parse(bounds.end) + 2000).toISOString() };
      const expected = size <= 10 ? [8, 0, 0, 2, 0] : undefined;
      if (layout !== 'same') {
        // A single protected file can also cover multiple owned roots.
        const combined = await readRoots(t, roots, false);
        await checkNative(await journalReader(t, combined, true)(period), expected);
      }
      for (const [isolated, interval] of [[false, bounds], [true, bounds], [true, period]]) {
        await checkNative(await readRoots(t, roots, isolated, interval), expected);
      }
    });
  }

  for (const date of ['2026-11-05', '2026-11-01', '2026-03-08']) for (const stepFirst of [false, true]) {
    test('one wide export, one reported charge, ' + date + ', before=' + before + ', stepFirst=' + stepFirst, async t => {
      const day = calendarDayBounds({ date });
      const { roots, call } = midnightPair(t, day, before, snapshot(8, 2, 0));
      const adjacentDate = new Date(Date.parse(date) + (before ? -1 : 1) * 86400000).toISOString().slice(0, 10);
      const neighbor = calendarDayBounds({ date: adjacentDate });
      assert.ok(call.timestamp >= neighbor.start && call.timestamp < neighbor.end);
      const period = before ? { start: neighbor.start, end: day.end } : { start: day.start, end: neighbor.end };
      const config = await readRoots(t, roots, true, period);
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = bounds => refreshNoriUsage({ config, bounds, now, fetchImpl });
      const [first, second] = stepFirst ? [day, neighbor] : [neighbor, day];
      const result = await refresh(first);
      assert.equal(result.refresh.accepted, 1);
      assert.equal(result.rows[0].in + result.rows[0].out, 10);
      await assert.rejects(refresh(second), /Conflicting native reported/);
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    });
  }

  test('narrowing retains the historical step key on both days, before=' + before, async t => {
    const { roots, step } = midnightPair(t, bounds, before, snapshot(8, 2, 0));
    const neighbor = calendarDayBounds({ date: before ? '2026-11-04' : '2026-11-06' });
    const period = before ? { start: neighbor.start, end: bounds.end } : { start: bounds.start, end: neighbor.end };
    const config = await readRoots(t, roots, true, period);
    const { fetchImpl, requests, reported } = nativeService();
    const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, step.payload.info.total_token_usage];
    const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
    reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
      in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
    await assert.rejects(refreshNoriUsage({ config, bounds: neighbor, now, fetchImpl }), /Conflicting native reported/);
    assert.equal(requests.filter(r => r.method === 'POST').length, 0);
    const result = await refreshNoriUsage({ config, bounds, now, fetchImpl });
    assert.equal(result.refresh.skipped, 1);
    assert.equal(reported.size, 1);
  });
}

test('narrowed checkpoints preserve missing primary counters as gaps and explicit zero as evidence', async t => {
  const period = { start: calendarDayBounds({ date: '2026-11-04' }).start, end: bounds.end };
  for (const input of [undefined, 0]) {
    const { roots } = midnightPair(t, bounds, true, snapshot(input, 2, 0));
    const config = await readRoots(t, roots, true, period);
    await checkNative(config, input === 0 ? [8, 0, 0, 2, 0] : undefined);
  }
});

test('wide and daily alternatives are exclusive and cannot be detached or modified', async t => {
  const period = { start: calendarDayBounds({ date: '2026-11-04' }).start, end: bounds.end };
  const { roots, call } = midnightPair(t, bounds, true, snapshot(8, 2, 0));
  const config = await readRoots(t, roots, true, period);
  const path = config.imports[0].path;
  const data = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(data.rows.map(r => r.t), [call.timestamp]);
  const whole = await collectNoriUsageSources({ config, bounds: period, now, readNativePrices: false });
  assert.equal(whole.coverage.complete, true);
  assert.deepEqual(whole.rows.map(r => r.t), [call.timestamp]);
  assert.equal(data.receiptDays.length, 2);
  for (const change of [
    value => { delete value.receiptDays; },
    value => { delete value.receiptDigest; },
    value => { value.receiptDays[0].rows[0].out++; },
    value => { value.coverage.complete = false; },
  ]) {
    const altered = structuredClone(data);
    change(altered);
    writeFileSync(path, JSON.stringify(altered));
    await checkNative(config);
  }
});

for (const reverse of [false, true]) for (const split of [false, true]) {
  for (const stepFirst of [false, true]) for (const offset of [-1, 0, 1, 6 * 3600000]) {
    const label = 'reverse=' + reverse + ', split=' + split + ', stepFirst=' + stepFirst + ', offset=' + offset;
    test('wide selection keeps the ledger guard at the 25-hour boundary, ' + label, async t => {
      const last = calendarDayBounds({ date: '2026-11-07' });
      const period = { start: bounds.start, end: last.end };
      const times = [Date.parse(bounds.end) - 1000, Date.parse(bounds.end) + 25 * 3600000 + offset];
      const [stepTime, callTime] = (reverse ? times.reverse() : times).map(t => new Date(t).toISOString());
      const step = cumulative(snapshot(8, 2, 0), stepTime);
      const call = { ...record('adjacent', snapshot(8, 2, 0)), timestamp: callTime };
      const roots = (split ? [[step], [call]] : [[step, call]]).map(events => checkpointFixture(t, events));
      const config = await journalReader(t, await readRoots(t, roots, false), true)(period);
      const { fetchImpl, requests, reported } = nativeService();
      const first = stepFirst !== reverse ? bounds : last;
      const second = first === bounds ? last : bounds;
      const refresh = bounds => refreshNoriUsage({ config, bounds, now, fetchImpl });
      for (const day of [first, second]) {
        if (day === bounds && offset >= 0) {
          await assert.rejects(refresh(day), /refresh refused/);
        } else if (reported.size) {
          await assert.rejects(refresh(day), /Conflicting native reported/);
        } else {
          assert.equal((await refresh(day)).refresh.accepted, 1);
        }
      }
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    });
  }
}

test('a turn beyond both lookup windows cannot hide an independent daily row', async t => {
  const last = calendarDayBounds({ date: '2026-11-10' });
  const step = cumulative(snapshot(8, 2, 0));
  const call = { ...record('far', snapshot(8, 2, 0)), timestamp: last.start };
  const other = record('other', snapshot(7, 1, 0));
  other.payload.turn_id = 'other';
  other.payload.model = 'gpt-5.4-mini';
  const source = checkpointFixture(t, [step, other, call]);
  const config = await journalReader(t, source, true)({ start: bounds.start, end: last.end });
  const { fetchImpl, requests } = nativeService();
  for (const day of [bounds, last]) {
    const options = { config, bounds: day, now, fetchImpl };
    const result = await collectNoriUsageSources({ ...options, readNativePrices: false });
    assert.equal(result.coverage.complete, false);
    assert.deepEqual(result.rows.map(row => row.in), day === bounds ? [7] : []);
    await assert.rejects(refreshNoriUsage(options), /refresh refused/);
  }
  assert.equal(requests.filter(r => r.method === 'POST').length, 0);
});

for (const reverse of [false, true]) for (const far of [false, true]) {
  for (const triggers of [false, true]) for (const stepFirst of [false, true]) {
    const label = 'reverse=' + reverse + ', far=' + far + ', other turns=' + triggers + ', stepFirst=' + stepFirst;
    test('wide export aligns the call-only root before a reset, ' + label, async t => {
      const last = calendarDayBounds({ date: far ? '2026-11-07' : '2026-11-06' });
      const at = ms => new Date(ms).toISOString();
      const firstTime = Date.parse(bounds.end) - 1000;
      const secondTime = Date.parse(last.start) + (far ? 3600000 : 0);
      const a = checkpointFixture(t, [
        cumulative(snapshot(8, 2, 0), at(firstTime)),
        cumulative(snapshot(0, 0, 0), at(secondTime + 5000)),
      ]);
      const b = checkpointFixture(t, [{ ...record('actual', snapshot(8, 2, 0)), timestamp: at(secondTime) }]);
      if (triggers) {
        for (const [i, edge] of [bounds.end, last.start].entries()) {
          const thread = 'independent-' + i;
          codexJournal(a.codexRoots[0].root, thread + '.jsonl', { thread, events: [
            cumulative(snapshot(4, 1, 0), at(Date.parse(edge) - 1000)),
            { ...record(thread, snapshot(4, 1, 0)), timestamp: at(Date.parse(edge) + 1000) },
          ] });
        }
      }
      const roots = await readRoots(t, reverse ? [b, a] : [a, b], false);
      const config = await journalReader(t, roots, true)({ start: bounds.start, end: last.end });
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = bounds => refreshNoriUsage({ config, bounds, now, fetchImpl });
      for (const day of stepFirst ? [bounds, last] : [last, bounds]) {
        const options = { config, bounds: day, now, readNativePrices: false };
        const result = await collectNoriUsageSources(options);
        if (far && day === bounds) {
          assert.equal(result.coverage.complete, false);
          assert.equal(result.rows.some(row => row.in === 8), false);
          await assert.rejects(refresh(day), /refresh refused/);
        } else {
          assert.equal(result.coverage.complete, true);
          assert.equal(result.rows.filter(row => row.in === 8).length, 1);
          if (reported.size) await assert.rejects(refresh(day), /Conflicting native reported/);
          else await refresh(day);
        }
      }
      assert.equal([...reported.values()].filter(row => row.in === 8).length, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    });
  }
}

for (const reverse of [false, true]) for (const stepFirst of [false, true]) {
  for (const trigger of ['call', 'step', 'both']) for (const offset of [-1, 0]) {
    const label = 'reverse=' + reverse + ', stepFirst=' + stepFirst + ', trigger=' + trigger + ', offset=' + offset;
    test('separate wide files retain other turns at the ledger boundary, ' + label, async t => {
      const last = calendarDayBounds({ date: '2026-11-07' });
      const at = ms => new Date(ms).toISOString();
      const edge = Date.parse(bounds.end), tail = Date.parse(last.start);
      const stepTime = at(tail - 25 * 3600000 - offset - 1);
      const callTime = at(edge + 25 * 3600000 + offset);
      const a = checkpointFixture(t, [cumulative(snapshot(8, 2, 0), stepTime)]);
      const b = checkpointFixture(t, [{ ...record('actual', snapshot(8, 2, 0)), timestamp: callTime }]);
      if (trigger !== 'step') codexJournal(b.codexRoots[0].root, 'extra.jsonl', { thread: 'first', events: [
        cumulative(snapshot(4, 1, 0), at(edge - 1000)),
        { ...record('one', snapshot(4, 1, 0)), timestamp: at(edge + 1000) },
      ] });
      if (trigger !== 'call') codexJournal(a.codexRoots[0].root, 'extra.jsonl', { thread: 'last', events: [
        { ...record('two', snapshot(3, 1, 0)), timestamp: at(tail - 1000) },
        cumulative(snapshot(3, 1, 0), at(tail + 1000)),
      ] });
      const config = await readRoots(t, reverse ? [b, a] : [a, b], true, { start: bounds.start, end: last.end });
      const { fetchImpl, reported, requests } = nativeService();
      for (const day of stepFirst ? [bounds, last] : [last, bounds]) {
        const options = { config, bounds: day, now, fetchImpl };
        const result = await collectNoriUsageSources({ ...options, readNativePrices: false });
        if (offset === 0 && (day === bounds ? trigger !== 'step' : trigger !== 'call')) {
          assert.equal(result.coverage.complete, false);
          assert.equal(result.rows.some(r => r.in === 8), false);
          await assert.rejects(refreshNoriUsage(options), /refresh refused/);
        } else if (reported.size) await assert.rejects(refreshNoriUsage(options), /Conflicting native reported/);
        else assert.ok((await refreshNoriUsage(options)).refresh.accepted >= 1);
      }
      const charged = offset === 0 && trigger === 'both' ? 0 : 1;
      assert.equal([...reported.values()].filter(row => row.in === 8).length, charged);
      assert.equal(requests.filter(r => r.method === 'POST').length, charged);
    });
  }
}

for (const resetBeforeCall of [true, false]) for (const reverse of [true, false]) {
  test('separate guards respect an intervening reset, before=' + resetBeforeCall + ', reverse=' + reverse, async t => {
    const last = calendarDayBounds({ date: '2026-11-07' });
    const at = ms => new Date(ms).toISOString();
    const end = Date.parse(bounds.end), start = Date.parse(last.start);
    const a = checkpointFixture(t, [
      cumulative(snapshot(8, 2, 0), at(start - 25 * 3600000 - 1)),
      cumulative(snapshot(0, 0, 0), at(start + (resetBeforeCall ? 0 : 2 * 3600000))),
    ]);
    const b = checkpointFixture(t, [{ ...record('actual', snapshot(8, 2, 0)), timestamp: at(start + 3600000) }]);
    for (const [root, edge, thread] of [[a, start, 'one'], [b, end, 'two']]) {
      codexJournal(root.codexRoots[0].root, 'extra.jsonl', { thread, events: [
        cumulative(snapshot(3, 1, 0), at(edge - 1000)),
        { ...record(thread, snapshot(3, 1, 0)), timestamp: at(edge + 1000) },
      ] });
    }
    const config = await readRoots(t, reverse ? [b, a] : [a, b], true, { start: bounds.start, end: last.end });
    const { fetchImpl, reported } = nativeService();
    for (const day of [last, bounds]) {
      const refreshing = refreshNoriUsage({ config, bounds: day, now, fetchImpl });
      if (resetBeforeCall) assert.equal((await refreshing).refresh.accepted, 2);
      else await assert.rejects(refreshing, /refresh refused/);
    }
    assert.equal(reported.size, resetBeforeCall ? 4 : 0);
  });
}

for (const reverse of [false, true]) for (const stepFirst of [false, true]) {
  for (const reset of ['none', 'between', 'after']) for (const extra of [false, true]) for (const zero of [false, true]) {
    const label = 'reverse=' + reverse + ', stepFirst=' + stepFirst + ', reset=' + reset + ', extra=' + extra + ', zero=' + zero;
    test('a restored step guards later imports even when absent from the enclosing rows, ' + label, async t => {
      const last = calendarDayBounds({ date: '2026-11-07' });
      const at = ms => new Date(ms).toISOString();
      const end = Date.parse(bounds.end), start = Date.parse(last.start);
      const events = [
        cumulative(snapshot(8, 2, 0), at(end - 7200000)),
        { ...record('middle', zero ? snapshot(0, 0, 0) : snapshot(8, 2, 0)), timestamp: at(end + 360000) },
      ];
      if (reset !== 'none') events.push(cumulative(snapshot(0, 0, 0), at(start + (reset === 'between' ? 0 : 10800000))));
      const a = checkpointFixture(t, events);
      const b = checkpointFixture(t, [{ ...record('actual', snapshot(8, 2, 0)), timestamp: at(start + 7200000) }]);
      if (extra) codexJournal(a.codexRoots[0].root, 'extra.jsonl', { thread: 'trigger', events: [
        cumulative(snapshot(3, 2, 0), at(start - 360000)),
        { ...record('trigger', snapshot(3, 2, 0)), timestamp: at(start + 360000) },
      ] });
      const config = await readRoots(t, reverse ? [b, a] : [a, b], true, { start: bounds.start, end: last.end });
      const { fetchImpl, reported } = nativeService();
      for (const day of stepFirst ? [bounds, last] : [last, bounds]) {
        const options = { config, bounds: day, now, fetchImpl };
        // An intervening reset separates two charges regardless of
        // whether an independent turn triggered a selection in this file.
        if (day === last && reset !== 'between') {
          await assert.rejects(refreshNoriUsage(options), /refresh refused/);
        } else {
          const result = await refreshNoriUsage(options);
          const target = result.rows.filter(row => row.in === 8 && row.out === 2);
          assert.equal(target.length, 1);
          if (reset === 'between' && zero && !extra) for (const isolated of [false, true]) {
            const reference = await readRoots(t, reverse ? [b, a] : [a, b], isolated, day);
            const direct = await collectNoriUsageSources({ config: reference, bounds: day, now, readNativePrices: false });
            assert.equal(direct.coverage.complete, true);
            assert.deepEqual(direct.rows.map(r => r.rid), target.map(r => r.rid));
          }
        }
      }
      assert.equal([...reported.values()].filter(row => row.in === 8).length, reset === 'between' ? 2 : 1);
    });
  }
}

for (const before of [false, true]) for (const priorStep of [false, true]) {
  for (const layout of ['same', 'split', 'reverse']) for (const trigger of [false, true]) {
    const label = 'before=' + before + ', priorStep=' + priorStep + ', ' + layout + ', trigger=' + trigger;
    test('neighbor outside the wide interval still guards the selected day, ' + label, async t => {
      const middle = calendarDayBounds({ date: '2026-11-06' });
      const last = calendarDayBounds({ date: '2026-11-07' });
      const [prior, current] = before ? [bounds, last] : [last, bounds];
      const period = before ? { start: middle.start, end: last.end } : { start: bounds.start, end: middle.end };
      const at = ms => new Date(ms).toISOString();
      const priorTime = before ? at(Date.parse(prior.end) - 7200000) : at(Date.parse(prior.start) + 7200000);
      const currentTime = before ? current.start : at(Date.parse(current.end) - 1000);
      const step = cumulative(snapshot(8, 2, 0), priorStep ? priorTime : currentTime);
      const call = { ...record('actual', snapshot(8, 2, 0)), timestamp: priorStep ? currentTime : priorTime };
      const old = priorStep ? step : call, fresh = priorStep ? call : step;
      const { fetchImpl, reported, requests } = nativeService();
      const first = checkpointFixture(t, [old]);
      await refreshNoriUsage({ config: first, bounds: prior, now, fetchImpl });
      const roots = (layout === 'same' ? [[old, fresh]] : [[old], [fresh]]).map(events => checkpointFixture(t, events));
      if (trigger) {
        const edge = Date.parse(before ? middle.end : middle.start);
        codexJournal(roots[0].codexRoots[0].root, 'extra.jsonl', { thread: 'trigger', events: [
          cumulative(snapshot(3, 2, 0), at(edge - 1000)),
          { ...record('trigger', snapshot(3, 2, 0)), timestamp: at(edge + 1000) },
        ] });
      }
      const config = await readRoots(t, layout === 'reverse' ? roots.reverse() : roots, true, period);
      await assert.rejects(refreshNoriUsage({ config, bounds: current, now, fetchImpl }), /refresh refused|Conflicting native reported/);
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    });
  }
}

for (const reverse of [true, false]) {
  test('outside call belongs before reset even when its time is private, reverse=' + reverse, async t => {
    const middle = calendarDayBounds({ date: '2026-11-06' });
    const last = calendarDayBounds({ date: '2026-11-07' });
    const at = ms => new Date(ms).toISOString();
    const outside = at(Date.parse(bounds.end) - 7200000);
    const a = checkpointFixture(t, [{ ...record('previous', snapshot(8, 2, 0)), timestamp: outside }]);
    const b = checkpointFixture(t, [
      cumulative(snapshot(8, 2, 0), middle.start),
      cumulative(snapshot(0, 0, 0), at(Date.parse(middle.start) + 1000)),
      cumulative(snapshot(6, 2, 0), last.start),
    ]);
    codexJournal(a.codexRoots[0].root, 'extra.jsonl', { thread: 'extra', events: [
      cumulative(snapshot(4, 1, 0), at(Date.parse(last.start) - 1000)),
      { ...record('trigger', snapshot(4, 1, 0)), timestamp: last.start },
    ] });
    const config = await readRoots(t, reverse ? [b, a] : [a, b], true, { start: middle.start, end: last.end });
    for (const entry of config.imports) assert.ok(!readFileSync(entry.path, 'utf8').includes(outside));
    const { fetchImpl } = nativeService();
    const result = await refreshNoriUsage({ config, bounds: last, now, fetchImpl });
    assert.deepEqual(result.rows.map(r => r.in).sort(), [4, 6]);
  });
}

for (const reverse of [false, true]) for (const stepFirst of [false, true]) {
  for (const reset of [2000, 25 * 3600000 - 1, 25 * 3600000, 26 * 3600000])
  for (const trigger of ['call', 'step', 'both', 'neither']) for (const input of [8, 9]) {
    const label = 'reset=' + reset + ', reverse=' + reverse + ', stepFirst=' + stepFirst + ', trigger=' + trigger + ', input=' + input;
    test('narrowed and enclosing reset intervals align across files, ' + label, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const last = calendarDayBounds({ date: '2026-11-06' });
      const at = ms => new Date(ms).toISOString();
      const edge = Date.parse(last.start), start = Date.parse(bounds.start);
      const offset = reset === 2000 ? 1000 : 3600000;
      const a = checkpointFixture(t, [
        cumulative(snapshot(8, 2, 0), at(edge - offset)),
        cumulative(snapshot(0, 0, 0), at(edge + reset)),
      ]);
      const b = checkpointFixture(t, [{ ...record('target', snapshot(input, 2, 0)), timestamp: at(edge + offset) }]);
      for (const [source, side] of [[a, 'step'], [b, 'call']]) {
        if (trigger !== side && trigger !== 'both') continue;
        codexJournal(source.codexRoots[0].root, 'other.jsonl', { thread: side, events: [
          cumulative(snapshot(3, 1, 0), at(start - 1000)),
          { ...record('extra-' + side, snapshot(3, 1, 0)), timestamp: at(start + 1000) },
        ] });
      }
      const roots = reverse ? [b, a] : [a, b];
      const end = reset === 2000 ? last.end : calendarDayBounds({ date: '2026-11-07' }).end;
      const config = await readRoots(t, roots, true, { start: first.start, end });
      const { fetchImpl, reported, requests } = nativeService();
      for (const day of stepFirst ? [bounds, last] : [last, bounds]) {
        const options = { config, bounds: day, now, fetchImpl };
        const result = await collectNoriUsageSources({ ...options, readNativePrices: false });
        if (input === 9) {
          assert.equal(result.coverage.complete, false);
          assert.equal(result.rows.some(row => row.out === 2), false);
          await assert.rejects(refreshNoriUsage(options), /refresh refused/);
        } else if (reported.size) await assert.rejects(refreshNoriUsage(options), /Conflicting native reported/);
        else assert.ok((await refreshNoriUsage(options)).refresh.accepted >= 1);
      }
      assert.equal([...reported.values()].filter(row => row.out === 2).length, input === 8 ? 1 : 0);
      assert.equal(requests.filter(r => r.method === 'POST').length, input === 8 ? 1 : 0);
    });
  }
}

for (const reverse of [false, true]) for (const order of ['step', 'call', 'legacy']) {
  for (const date of ['2026-11-06', '2026-11-07']) for (const mode of ['direct', 'daily', 'wide']) {
    test('same response on opposite sides of a reset, ' + date + ', ' + mode + ', reverse=' + reverse + ', ' + order, async t => {
      const next = calendarDayBounds({ date });
      const period = { start: calendarDayBounds({ date: '2026-11-04' }).start,
        end: calendarDayBounds({ date: '2026-11-07' }).end };
      const at = hours => new Date(Date.parse(bounds.end) + hours * 3600000).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(usage, at(-1));
      const a = checkpointFixture(t, [
        { ...record('zero', snapshot(0, 0, 0)), timestamp: at(-26) },
        step, cumulative(snapshot(0, 0, 0), at(2)),
        { ...record('actual', usage), timestamp: at(24.5) },
      ]);
      codexJournal(a.codexRoots[0].root, 'other.jsonl', { thread: 'extra', events: [
        cumulative(snapshot(3, 1, 0), at(23.99)),
        { ...record('extra', snapshot(3, 1, 0)), timestamp: at(24.01) },
      ] });
      const b = checkpointFixture(t, [{ ...record('actual', usage), timestamp: at(1) }]);
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = async day => refreshNoriUsage({ bounds: day, now, fetchImpl,
        config: await readRoots(t, reverse ? [b, a] : [a, b], mode !== 'direct', mode === 'wide' ? period : day) });
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      } else await refresh(order === 'step' ? bounds : next);
      await assert.rejects(refresh(order === 'call' ? bounds : next), /Conflicting native reported/);
      assert.equal([...reported.values()].filter(row => row.out === 2).length, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, order === 'legacy' ? 0 : 1);
    });
  }
}

for (const reverse of [false, true]) for (const stepFirst of [false, true]) {
  for (const outside of [false, true])
  for (const later of [false, true]) for (const related of [false, true]) {
    const label = 'outside=' + outside + ', reverse=' + reverse + ', stepFirst=' + stepFirst + ', later=' + later + ', related=' + related;
    test('one plain file cannot hide a distant ledger entry from a daily selection, ' + label, async t => {
      const last = calendarDayBounds({ date: '2026-11-09' });
      const [stepDay, callDay] = later ? [last, bounds] : [bounds, last];
      const stamp = day => new Date(Date.parse(day.start) + (day === last ? 1 : 23) * 3600000).toISOString();
      const step = cumulative(snapshot(8, 2, 0), stamp(stepDay));
      const zero = { ...record('zero', snapshot(0, 0, 0)),
        timestamp: new Date(Date.parse(step.timestamp) + (later ? -2 : 2) * 3600000).toISOString() };
      const call = { ...record('actual', snapshot(8, 2, 0)), timestamp: stamp(callDay) };
      if (!related) call.payload.turn_id = 'independent';
      const a = checkpointFixture(t, stepFirst ? [step] : later ? [zero, step] : [step, zero]);
      const b = checkpointFixture(t, [call]);
      if (stepFirst) {
        // Select a daily view in the call file. The step file stays plain.
        const edge = Date.parse(later ? bounds.end : last.start);
        codexJournal(b.codexRoots[0].root, 'extra.jsonl', { thread: 'extra', events: [
          cumulative(snapshot(3, 1, 0), new Date(edge - 1000).toISOString()),
          { ...record('extra', snapshot(3, 1, 0)), timestamp: new Date(edge + 1000).toISOString() },
        ] });
      }
      const { fetchImpl, requests, reported } = nativeService();
      const prior = stepFirst ? a : b;
      const first = await refreshNoriUsage({ config: prior, bounds: stepFirst ? stepDay : callDay, now, fetchImpl });
      assert.equal(first.refresh.accepted, 1);
      const period = { start: bounds.start, end: last.end };
      if (outside) {
        if (later === stepFirst) period.end = calendarDayBounds({ date: '2026-11-08' }).end;
        else period.start = calendarDayBounds({ date: '2026-11-06' }).start;
      }
      const config = await readRoots(t, reverse ? [b, a] : [a, b], true, period);
      if (outside) for (const file of config.imports) {
        assert.ok(!readFileSync(file.path, 'utf8').includes(stepFirst ? step.timestamp : call.timestamp));
      }
      const second = refreshNoriUsage({ config, bounds: stepFirst ? callDay : stepDay, now, fetchImpl });
      if (related) await assert.rejects(second, /refresh refused/);
      else assert.equal((await second).refresh.accepted, stepFirst ? 2 : 1);
      assert.equal([...reported.values()].filter(r => r.in === 8).length, related ? 1 : 2);
      assert.equal(requests.filter(r => r.method === 'POST').length, related ? 1 : 2);
    });
  }
}

for (const reverse of [false, true]) for (const before of [false, true]) {
  for (const minutes of [-90, -1500, 30])
  for (const input of [7, 8, 9]) for (const mode of ['direct', 'daily', 'combined', 'wide']) {
    const label = mode + ', baseline=' + minutes + ', reverse=' + reverse + ', before=' + before + ', input=' + input;
    test('zero baseline selects the receipt day without becoming a charge, ' + label, async t => {
      const edge = Date.parse(before ? bounds.start : bounds.end);
      const at = minutes => new Date(edge + (before ? -1 : 1) * minutes * 60000).toISOString();
      const step = checkpointFixture(t, [cumulative(snapshot(8, 2, 0), at(-60))]);
      const baseline = cumulative(snapshot(0, 0, 0), at(minutes));
      const call = { ...record('actual', snapshot(input, 2, 0)), timestamp: at(60) };
      const other = checkpointFixture(t, before ? [call, baseline] : [baseline, call]);
      const roots = reverse ? [other, step] : [step, other];
      const period = before ? { start: calendarDayBounds({ date: '2026-11-04' }).start, end: bounds.end }
        : { start: bounds.start, end: calendarDayBounds({ date: '2026-11-06' }).end };
      if (minutes === -1500) {
        period.start = calendarDayBounds({ date: '2026-11-04' }).start;
        period.end = calendarDayBounds({ date: '2026-11-06' }).end;
      }
      const config = mode === 'combined' ? await journalReader(t, await readRoots(t, roots, false), true)(period)
        : await readRoots(t, roots, mode !== 'direct', mode === 'wide' ? period : bounds);
      await checkNative(config, input <= 8 ? [8, 0, 0, 2, 0] : undefined);
    });
  }
}

for (const before of [false, true]) for (const input of [7, 8, 9]) {
  test('zero baseline window includes the last visible millisecond, before=' + before + ', input=' + input, async t => {
    const edge = Date.parse(before ? bounds.start : bounds.end);
    const at = ms => new Date(edge + (before ? -ms : ms)).toISOString();
    const step = checkpointFixture(t, [cumulative(snapshot(8, 2, 0), at(-3600000))]);
    const baseline = cumulative(snapshot(0, 0, 0), at(-5400000));
    const call = { ...record('actual', snapshot(input, 2, 0)), timestamp: at(25 * 3600000 - (before ? 0 : 1)) };
    const other = checkpointFixture(t, before ? [call, baseline] : [baseline, call]);
    const period = before ? { start: calendarDayBounds({ date: '2026-11-03' }).start, end: bounds.end }
      : { start: bounds.start, end: calendarDayBounds({ date: '2026-11-07' }).end };
    for (const [isolated, span] of [[false, bounds], [true, bounds], [true, period]]) {
      const config = await readRoots(t, [step, other], isolated, span);
      await checkNative(config, input <= 8 ? [8, 0, 0, 2, 0] : undefined);
    }
  });
}

for (const reverse of [false, true]) for (const before of [false, true]) {
  for (const split of [false, true])
  for (const input of [7, 8, 9, 10]) for (const mode of ['direct', 'daily', 'combined', 'wide']) {
    const label = mode + ', split=' + split + ', reverse=' + reverse + ', before=' + before + ', input=' + input;
    test('a nonzero checkpoint beside the call cannot mask a separate daily increment, ' + label, async t => {
      const edge = Date.parse(before ? bounds.start : bounds.end);
      const at = hours => new Date(edge + (before ? -1 : 1) * hours * 3600000).toISOString();
      const target = checkpointFixture(t, [cumulative(snapshot(8, 2, 0), at(-1))]);
      const small = cumulative(snapshot(1, 0, 0), at(4));
      const call = { ...record('actual', snapshot(input, 2, 0)), timestamp: at(3) };
      const other = split ? await readRoots(t, [checkpointFixture(t, [small]), checkpointFixture(t, [call])], false)
        : checkpointFixture(t, before ? [small, call] : [call, small]);
      const roots = reverse ? [other, target] : [target, other];
      const neighbor = calendarDayBounds({ date: before ? '2026-11-04' : '2026-11-06' });
      const period = before ? { start: neighbor.start, end: bounds.end } : { start: bounds.start, end: neighbor.end };
      const combined = mode === 'combined' ? await journalReader(t, await readRoots(t, roots, false), true)(period) : null;
      const read = day => combined ?? readRoots(t, roots, mode !== 'direct', mode === 'wide' ? period : day);
      await checkNative(await read(bounds), input <= 9 ? [8, 0, 0, 2, 0] : undefined);
      const { fetchImpl, requests } = nativeService();
      await assert.rejects(refreshNoriUsage({ config: await read(neighbor), bounds: neighbor, now, fetchImpl }), /refresh refused/);
      assert.equal(requests.filter(r => r.method === 'POST').length, 0);
    });
  }
}

for (const reverse of [false, true]) for (const stepFirst of [false, true]) {
  for (const reset of ['before', 'between', 'after', 'absent']) {
    const label = 'reverse=' + reverse + ', stepFirst=' + stepFirst + ', reset=' + reset;
    test('remote reset proof separates distant daily charges only across the reset, ' + label, async t => {
      const last = calendarDayBounds({ date: '2026-11-09' });
      const at = (day, hours) => new Date(Date.parse(day.start) + hours * 3600000).toISOString();
      const step = cumulative(snapshot(8, 2, 0), at(bounds, 22));
      const call = { ...record('actual', snapshot(8, 2, 0)), timestamp: at(last, 2) };
      const copy = [step];
      if (reset === 'before') copy.unshift(cumulative(snapshot(0, 0, 0), at(bounds, 20)));
      if (reset === 'between') copy.push(cumulative(snapshot(0, 0, 0), at(bounds, 25)));
      if (reset === 'after') copy.push(cumulative(snapshot(0, 0, 0), at(last, 3)));
      const a = checkpointFixture(t, [step, call]), b = checkpointFixture(t, copy);
      const roots = reverse ? [b, a] : [a, b];
      const config = await readRoots(t, roots, true, { start: bounds.start, end: last.end });
      const { fetchImpl, reported, requests } = nativeService();
      for (const day of stepFirst ? [bounds, last] : [last, bounds]) {
        const options = { config, bounds: day, now, fetchImpl };
        if (reset !== 'between') {
          await assert.rejects(refreshNoriUsage(options), /refresh refused/);
          continue;
        }
        const result = await refreshNoriUsage(options);
        assert.equal(result.refresh.accepted, 1);
        assert.deepEqual(result.rows.map(r => [r.in, r.out]), [[8, 2]]);
        for (const isolated of [false, true]) {
          const reference = await readRoots(t, roots, isolated, day);
          const direct = await collectNoriUsageSources({ config: reference, bounds: day, now, readNativePrices: false });
          assert.equal(direct.coverage.complete, true);
          assert.deepEqual(direct.rows.map(r => r.rid), result.rows.map(r => r.rid));
        }
      }
      assert.equal(reported.size, reset === 'between' ? 2 : 0);
      assert.equal(requests.filter(r => r.method === 'POST').length, reported.size);
    });
  }
}

for (const before of [false, true]) for (const layout of ['same', 'split', 'reverse']) {
  for (const size of [9, 10, 11]) for (const order of ['call', 'step', 'direct', 'daily', 'legacy']) {
    const label = layout + ', before=' + before + ', size=' + size + ', order=' + order;
    test('visible private neighbor outside a wide export still constrains the receipt, ' + label, async t => {
      const edge = Date.parse(before ? bounds.start : bounds.end);
      const at = hours => new Date(edge + (before ? -hours : hours) * 3600000).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      // Keep the reverse direct and single-day controls inside both
      // lookups. Wide imports also cover the asymmetric 25-hour edge.
      const narrow = order === 'direct' || order === 'daily';
      const step = cumulative(usage, at(narrow ? -0.5 : -1));
      const call = { ...record('actual', snapshot(size - 2, 2, 0)), timestamp: at(24.5) };
      const events = before ? [call, step] : [step, call];
      const roots = (layout === 'same' ? [events] : layout === 'split' ? [[step], [call]] : [[call], [step]])
        .map(list => checkpointFixture(t, list));
      const neighbor = calendarDayBounds({ date: before ? '2026-11-03' : '2026-11-07' });
      const period = before ? { start: calendarDayBounds({ date: '2026-11-04' }).start, end: bounds.end }
        : { start: bounds.start, end: calendarDayBounds({ date: '2026-11-06' }).end };
      const config = await readRoots(t, roots, true, period);
      for (const file of config.imports) assert.ok(!readFileSync(file.path, 'utf8').includes(call.timestamp));
      const { fetchImpl, reported, requests } = nativeService();
      const options = { config, bounds, now, fetchImpl };
      if (size > 10) {
        await assert.rejects(refreshNoriUsage(options), /refresh refused/);
        assert.equal(requests.filter(r => r.method === 'POST').length, 0);
        return;
      }
      const span = before ? { start: neighbor.start, end: bounds.end } : { start: bounds.start, end: neighbor.end };
      const chargeCall = async () => refreshNoriUsage({ bounds: neighbor, now, fetchImpl,
        config: await readRoots(t, roots, order !== 'direct', narrow ? neighbor : span) });
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
        assert.equal((await refreshNoriUsage(options)).refresh.skipped, 1);
      } else if (order === 'call') {
        // The call was charged before the cumulative file arrived.
        const prior = await refreshNoriUsage({ config: checkpointFixture(t, [call]), bounds: neighbor, now, fetchImpl });
        assert.equal(prior.refresh.accepted, 1);
        await assert.rejects(refreshNoriUsage(options), /Conflicting native reported/);
      } else {
        const result = await refreshNoriUsage(options);
        assert.deepEqual(result.rows.map(r => [r.in, r.out]), [[8, 2]]);
        await assert.rejects(chargeCall(), /refresh refused|Conflicting native reported/);
      }
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    });
  }
}

for (const mode of ['direct', 'daily', 'wide']) for (const files of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
  for (const trigger of [false, true]) for (const order of ['call', 'step', 'legacy']) {
    const label = mode + ', ' + files + ', extra selection=' + trigger + ', ' + order;
    test('known response time cannot inherit a reset interval from another copy, ' + label, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const next = calendarDayBounds({ date: '2026-11-06' });
      const at = hours => new Date(Date.parse(bounds.start) + hours * 3600000).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(usage, at(23));
      const roots = {
        a: checkpointFixture(t, [cumulative(usage, at(-0.75)), cumulative(snapshot(0, 0, 0), at(22)), step]),
        b: checkpointFixture(t, [{ ...record('actual', usage), timestamp: at(-0.5) }]),
        c: checkpointFixture(t, [{ ...record('actual', usage), timestamp: at(25) }]),
      };
      if (trigger) for (const key of ['a', 'b']) {
        codexJournal(roots[key].codexRoots[0].root, 'extra.jsonl', { thread: 'extra-' + key, events: [
          cumulative(snapshot(3, 2, 0), at(-1)),
          { ...record('extra-' + key, snapshot(3, 2, 0)), timestamp: at(-0.5) },
        ] });
      }
      const period = { start: first.start, end: next.end };
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = async day => refreshNoriUsage({ bounds: day, now, fetchImpl,
        config: await readRoots(t, [...files].map(key => roots[key]), mode !== 'direct', mode === 'wide' ? period : day) });
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      } else assert.equal((await refresh(order === 'call' ? next : bounds)).refresh.accepted, 1);
      await assert.rejects(refresh(order === 'call' ? bounds : next), /Conflicting native reported/);
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, order === 'legacy' ? 0 : 1);
    });
  }
}

for (const reset of [12, 24, 25]) for (const reverse of [false, true]) {
  for (const input of [7, 8, 9]) for (const order of ['call', 'step', 'legacy']) {
    const label = 'reset=' + reset + ', reverse=' + reverse + ', input=' + input + ', ' + order;
    test('overlapping daily and wide reset intervals retain the prior call, ' + label, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const last = calendarDayBounds({ date: '2026-11-06' });
      const at = hours => new Date(Date.parse(bounds.start) + hours * 3600000).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(usage, at(1));
      const a = checkpointFixture(t, [step, cumulative(snapshot(0, 0, 0), at(reset))]);
      codexJournal(a.codexRoots[0].root, 'other.jsonl', { thread: 'extra', events: [
        cumulative(snapshot(3, 2, 0), at(-5)),
        { ...record('extra', snapshot(3, 2, 0)), timestamp: at(-4) },
      ] });
      const b = checkpointFixture(t, [{ ...record('actual', snapshot(input, 2, 0)), timestamp: at(-1) }]);
      const roots = reverse ? [b, a] : [a, b];
      const config = await readRoots(t, roots, true, { start: first.start, end: reset > 24 ? last.end : bounds.end });
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = (day, source = config) => refreshNoriUsage({ config: source, bounds: day, now, fetchImpl });
      const result = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
      assert.equal(result.coverage.complete, input <= 8);
      assert.deepEqual(result.rows.map(row => row.in), input <= 8 ? [8] : []);
      if (order === 'call') {
        assert.equal((await refresh(first, b)).refresh.accepted, 1);
        await assert.rejects(refresh(bounds), input > 8 ? /refresh refused/ : /Conflicting native reported/);
      } else if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
        await assert.rejects(refresh(first), /refresh refused|Conflicting native reported/);
      } else if (input > 8) {
        await assert.rejects(refresh(bounds), /refresh refused/);
      } else {
        assert.equal((await refresh(bounds)).refresh.accepted, 1);
        await assert.rejects(refresh(first), /refresh refused|Conflicting native reported/);
      }
      assert.equal(reported.size, order === 'step' && input > 8 ? 0 : 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, order === 'legacy' ? 0 : reported.size);
    });
  }
}

for (const mirror of [false, true]) for (const reverse of [false, true]) for (const reset of [0, 22, 22.99]) {
  for (const order of ['call', 'step', 'legacy']) for (const mode of ['direct', 'daily', 'wide', 'fixed']) {
    const label = mode + ', mirror=' + mirror + ', reverse=' + reverse + ', reset=' + reset + ', ' + order;
    test('moving wide interval keeps each private response copy on its own side of a reset, ' + label, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const next = calendarDayBounds({ date: '2026-11-06' });
      const at = hours => new Date(Date.parse(bounds.start) + (mirror ? 23.75 - hours : hours) * 3600000).toISOString();
      const callDay = mirror ? first : next;
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(usage, at(23));
      const steps = [cumulative(usage, at(-0.75)), cumulative(snapshot(0, 0, 0), at(reset)), step];
      const a = checkpointFixture(t, mirror ? steps.reverse() : steps);
      const calls = [-0.5, 25].map(hours => ({ ...record('actual', usage), timestamp: at(hours) }));
      const b = checkpointFixture(t, mirror ? [...calls].reverse() : calls);
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = async day => {
        const period = mode === 'fixed' ? { start: first.start, end: next.end }
          : (day === bounds) !== mirror ? { start: first.start, end: bounds.end } : { start: bounds.start, end: next.end };
        const config = await readRoots(t, reverse ? [b, a] : [a, b], mode !== 'direct', mode === 'wide' || mode === 'fixed' ? period : day);
        if (mode === 'fixed') {
          const outer = JSON.parse(readFileSync(config.imports[reverse ? 0 : 1].path, 'utf8'));
          assert.equal(outer.coverage.complete, false);
          assert.deepEqual(outer.rows, []);
        }
        if (mode === 'wide') for (const file of config.imports) {
          assert.ok(!readFileSync(file.path, 'utf8').includes(calls[day === bounds ? 1 : 0].timestamp));
        }
        return refreshNoriUsage({ config, bounds: day, now, fetchImpl });
      };
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      } else assert.equal((await refresh(order === 'call' ? callDay : bounds)).refresh.accepted, 1);
      await assert.rejects(refresh(order === 'call' ? bounds : callDay), /Conflicting native reported/);
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, order === 'legacy' ? 0 : 1);
    });
  }
}

for (const privateCall of [false, true]) for (const reverse of [false, true]) {
  const resets = privateCall ? [0.5, 1, 1.001, 24.999, 25, 48, 71] : [0.5, 1, 1.001, 2, 24.999];
  for (const reset of resets) for (const input of [8, 9]) for (const mixed of [false, true]) {
    const label = 'private call=' + privateCall + ', reset=' + reset + ', reverse=' + reverse + ', input=' + input + ', mixed=' + mixed;
    test('different export cutoffs preserve private calls across resets, ' + label, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const next = calendarDayBounds({ date: '2026-11-06' });
      const span = { start: first.start, end: calendarDayBounds({ date: '2026-11-08' }).end };
      const at = hours => new Date(Date.parse(bounds.end) + hours * 3600000).toISOString();
      const events = [cumulative(snapshot(8, 2, 0), at(-1)), cumulative(snapshot(0, 0, 0), at(reset))];
      if (mixed) events.unshift({ ...record('zero', snapshot(0, 0, 0)), timestamp: at(-26) });
      const a = checkpointFixture(t, events);
      const b = checkpointFixture(t, [{ ...record('actual', snapshot(input, 2, 0)), timestamp: at(1) }]);
      const { fetchImpl, requests, reported } = nativeService();
      const prior = await readRoots(t, [b], true, span);
      assert.equal((await refreshNoriUsage({ config: prior, bounds: next, now, fetchImpl })).refresh.accepted, 1);
      const wide = await readRoots(t, [privateCall ? a : b], true, span);
      const short = await readRoots(t, [privateCall ? b : a], true, { start: first.start, end: bounds.end });
      assert.ok(!readFileSync(short.imports[0].path, 'utf8').includes(at(privateCall ? 1 : reset)));
      const imports = [...wide.imports, ...short.imports];
      const options = { config: { imports: reverse ? imports.reverse() : imports }, bounds, now, fetchImpl };
      if (reset <= 1) {
        assert.equal((await refreshNoriUsage(options)).refresh.accepted, 1);
      } else {
        await assert.rejects(refreshNoriUsage(options), input === 8 ? /Conflicting native reported/ : /refresh refused/);
      }
      assert.equal(reported.size, reset <= 1 ? 2 : 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, reported.size);
    });
  }
}

test('compressed wide call windows survive narrowing and reject invalid blocks', async t => {
  const next = calendarDayBounds({ date: '2026-11-06' });
  const span = { start: bounds.start, end: next.end };
  const events = Array.from({ length: 850 }, (_, i) => ({
    ...record('wide-' + i, snapshot(8, 2, 0)), timestamp: new Date(Date.parse(bounds.start) + i * 1000).toISOString(),
  }));
  const config = await readRoots(t, [checkpointFixture(t, events)], true, span);
  const raw = readFileSync(config.imports[0].path, 'utf8');
  assert.ok(JSON.parse(raw).packedConstraints);
  const read = async source => collectNoriUsageSources({ config: source, bounds, now, readNativePrices: false });
  const result = await read(config);
  assert.equal(result.coverage.complete, true);
  assert.equal(result.rows.length, events.length);
  const small = await readRoots(t, [checkpointFixture(t, events.slice(0, 1))], true, span);
  const file = small.imports[0].path;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  for (const change of [
    windows => { windows[0][1] = windows[0][1].slice(0, -4); },
    windows => { windows[0][0] = data.turnKeys.length; },
    windows => { windows[0][2] = Date.parse(span.end); },
    windows => { windows[0][2] = Date.parse(span.start) - 1; },
    windows => windows.push(windows[0]),
  ]) {
    const altered = structuredClone(data);
    change(altered.datedCallWindows);
    writeFileSync(file, JSON.stringify(altered));
    assert.equal((await read(small)).coverage.complete, false);
  }
});

for (const variant of ['same day', 'counts', 'model', 'total', 'missing', 'complement', 'scan']) {
  for (const reverse of [false, true]) {
    test('cross-day response timestamps cannot excuse invalid evidence, ' + variant + ', reverse=' + reverse, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const span = { start: first.start, end: bounds.end };
      const a = record('copy', snapshot(8, 2, 0));
      const b = { ...record('copy', snapshot(8, 2, 0)), timestamp: first.start };
      if (variant === 'same day') b.timestamp = bounds.start;
      if (variant === 'counts') b.payload.usage.input_tokens = 9;
      if (variant === 'model') b.payload.model = 'different-model';
      if (variant === 'total') b.payload.usage.total_tokens = 11;
      if (variant === 'missing' || variant === 'complement') delete b.payload.usage.output_tokens;
      if (variant === 'complement') delete a.payload.usage.input_tokens;
      const root = checkpointFixture(t, reverse ? [b, a] : [a, b]);
      if (variant === 'scan') writeFileSync(join(root.codexRoots[0].root, 'sessions/2026/11/05/bad.jsonl'), '{\n');
      const config = await readRoots(t, [root], true, span);
      const data = JSON.parse(readFileSync(config.imports[0].path, 'utf8'));
      assert.equal(data.coverage.complete, false);
      assert.equal(data.receiptDays, undefined);
      await checkNative(config);
    });
  }
}

for (const split of [false, true]) for (const reverse of [false, true]) {
  for (const partial of [false, true]) for (const before of [true, false]) {
    const label = 'split=' + split + ', reverse=' + reverse + ', partial=' + partial + ', before=' + before;
    test('a distant copy still guards a checkpoint when its day has no exported row, ' + label, async t => {
      const far = calendarDayBounds({ date: before ? '2026-11-02' : '2026-11-08' });
      const period = before ? { start: far.start, end: calendarDayBounds({ date: '2026-11-06' }).end }
        : { start: calendarDayBounds({ date: '2026-11-04' }).start, end: far.end };
      const at = (iso, hour) => new Date(Date.parse(iso) + hour * 3600000).toISOString();
      if (partial) {
        if (before) period.start = at(far.start, 20);
        else period.end = at(far.start, 4);
      }
      const usage = snapshot(8, 2, 0);
      const copy = timestamp => ({ ...record('same', usage), timestamp });
      const old = copy(at(far.start, before ? 22 : 2));
      const near = copy(before ? at(bounds.end, 1) : at(bounds.start, -1));
      const step = cumulative(usage, before ? at(bounds.end, -1) : at(bounds.start, 1));
      const events = before ? [old, step, near] : [near, step, old];
      const roots = split ? [[step], events.filter(e => e !== step)] : [events];
      const configs = (reverse ? roots.reverse() : roots).map(events => checkpointFixture(t, events));
      const { fetchImpl, reported, requests } = nativeService();
      const prior = checkpointFixture(t, [old]);
      assert.equal((await refreshNoriUsage({ config: prior, bounds: far, now, fetchImpl })).refresh.accepted, 1);
      const config = await readRoots(t, configs, true, period);
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl }), /refresh refused/);
      assert.equal(reported.size, 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, 1);
    });
  }

  for (const hour of [24.999, 25, 26]) for (const mode of ['direct', 'daily', 'wide']) {
    const label = 'split=' + split + ', reverse=' + reverse + ', hour=' + hour + ', mode=' + mode;
    test('the copy after a reset cannot guard a checkpoint before that reset, ' + label, async t => {
      const period = { start: bounds.start, end: calendarDayBounds({ date: '2026-11-07' }).end };
      const at = h => new Date(Date.parse(bounds.end) + h * 3600000).toISOString();
      const usage = snapshot(8, 2, 0);
      const copy = h => ({ ...record('same', usage), timestamp: at(h) });
      const step = cumulative(usage, at(-1)), zero = cumulative(snapshot(0, 0, 0), at(2));
      const roots = split ? [[step, zero], [copy(1), copy(hour)]] : [[step, copy(1), zero, copy(hour)]];
      const configs = (reverse ? roots.reverse() : roots).map(events => checkpointFixture(t, events));
      const config = await readRoots(t, configs, mode !== 'direct', mode === 'wide' ? period : bounds);
      await checkNative(config, [8, 0, 0, 2, 0]);
    });
  }
}

for (const layout of ['one', 'calls', 'separate', 'reverse']) {
  for (const nearHour of [1, -2]) for (const offset of [-1, 0, 1, 10 * 3600000]) {
    for (const order of nearHour === 1 ? ['call', 'step', 'legacy', 'distinct'] : ['step', 'legacy']) {
      const label = layout + ', near=' + nearHour + ', query end offset=' + offset + ', ' + order;
      test('ledger checks follow a repeated response across reset sequences, ' + label, async t => {
        const last = calendarDayBounds({ date: '2026-11-08' });
        const period = { start: bounds.start, end: last.end };
        const at = hours => new Date(Date.parse(bounds.end) + hours * 3600000).toISOString();
        // The Nov 5 receipt queries through Nov 7 inclusive on the UTC ledger.
        const stamp = new Date(Date.parse('2026-11-08T00:00:00Z') + offset).toISOString();
        const callDay = stamp < last.start ? calendarDayBounds({ date: '2026-11-07' }) : last;
        const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
        const step = cumulative(usage, at(-1)), zero = cumulative(snapshot(0, 0, 0), at(2));
        const near = { ...record('actual', usage), timestamp: at(nearHour) };
        const far = { ...record(order === 'distinct' ? 'independent' : 'actual', usage), timestamp: stamp };
        const groups = layout === 'one' ? [[step, near, zero, far]] : layout === 'calls' ? [[step, zero], [near, far]]
          : [[step, zero], [near], [far]];
        const roots = (layout === 'reverse' ? groups.reverse() : groups).map(events => checkpointFixture(t, events));
        const config = await readRoots(t, roots, true, period);
        const { fetchImpl, requests, reported } = nativeService();
        const refresh = (config, bounds) => refreshNoriUsage({ config, bounds, now, fetchImpl });
        if (order === 'legacy') {
          const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
          const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
          reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
            in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
        } else {
          const first = order === 'step' ? step : far;
          // Use the full export for the original boundary case. When
          // even the first day cannot see the other charge, seed only
          // the record known before the late copy arrived.
          const visible = nearHour === 1 && (offset < 0 || (order === 'call' && callDay !== last));
          const initial = visible || order === 'distinct' ? config : checkpointFixture(t, [first]);
          assert.equal((await refresh(initial, first === step ? bounds : callDay)).refresh.accepted, 1);
        }
        const second = refresh(config, order === 'call' || order === 'distinct' ? bounds : callDay);
        if (order === 'distinct') assert.equal((await second).refresh.accepted, 1);
        else await assert.rejects(second, offset < 0 && nearHour === 1 ? /Conflicting native reported/ : /refresh refused|Conflicting native reported/);
        assert.equal(reported.size, order === 'distinct' ? 2 : 1);
        assert.equal(requests.filter(r => r.method === 'POST').length, reported.size - Number(order === 'legacy'));
      });
    }
  }
}

for (const files of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
  for (const start of [-24, 0]) for (const order of ['call', 'step', 'legacy', 'excess', 'fresh']) {
    test('private call uses the first enclosing reset across files, ' + files + ', start=' + start + ', ' + order, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const at = hours => new Date(Date.parse(bounds.start) + hours * 3600000).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const zero = cumulative(snapshot(0, 0, 0), at(2)), step = cumulative(usage, at(1));
      const call = { ...record('actual', order === 'excess' ? snapshot(9, 2, 0) : usage), timestamp: at(-1) };
      const roots = {
        a: checkpointFixture(t, [step, zero]),
        b: checkpointFixture(t, [zero, cumulative(usage, at(26)), cumulative(snapshot(0, 0, 0), at(55))]),
        c: checkpointFixture(t, [call]),
      };
      const imports = [];
      for (const name of files) {
        const period = { start: at(name === 'b' ? start : 0), end: at(72) };
        const file = (await journalReader(t, roots[name], true)(period)).imports[0];
        if (name === 'c') assert.ok(!readFileSync(file.path, 'utf8').includes(call.timestamp));
        imports.push(file);
      }
      const { fetchImpl, requests, reported } = nativeService();
      const refresh = (config, bounds) => refreshNoriUsage({ config, bounds, now, fetchImpl });
      if (order === 'call') assert.equal((await refresh(roots.c, first)).refresh.accepted, 1);
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      }
      if (order === 'call') await assert.rejects(refresh({ imports }, bounds), /Conflicting native reported/);
      else if (order === 'excess') await assert.rejects(refresh({ imports }, bounds), /refresh refused/);
      else if (order !== 'legacy') assert.equal((await refresh({ imports }, bounds)).refresh.accepted, 1);
      if (order === 'step' || order === 'legacy') {
        const config = await readRoots(t, [...files].map(name => roots[name]), true, { start: first.start, end: at(72) });
        await assert.rejects(refresh(config, first), /Conflicting native reported|refresh refused/);
      }
      assert.equal(reported.size, order === 'excess' ? 0 : 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, order === 'legacy' ? 0 : reported.size);
    });
  }
}

for (const files of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
  for (const offset of [-1, 0, 1]) for (const together of [false, true]) {
    const label = files + ', offset=' + offset + ', together=' + together;
    test('an opaque call at a reset belongs to the following interval, ' + label, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const next = calendarDayBounds({ date: '2026-11-06' });
      const at = hours => new Date(Date.parse(bounds.start) + hours * 3600000).toISOString();
      const usage = snapshot(8, 2, 0);
      const call = { ...record('actual', usage), timestamp: new Date(Date.parse(bounds.end) + 1000 + offset).toISOString() };
      const zero = cumulative(snapshot(0, 0, 0), new Date(Date.parse(bounds.end) + 1000).toISOString());
      const roots = {
        a: checkpointFixture(t, [cumulative(usage, at(1)), zero]),
        b: checkpointFixture(t, [...(together ? [call] : []), zero, cumulative(usage, at(26)), cumulative(snapshot(0, 0, 0), at(30))]),
        c: checkpointFixture(t, [call]),
      };
      const imports = [];
      for (const name of files) {
        if (together && name === 'c') continue;
        const period = { start: first.start, end: name === 'a' ? at(48) : bounds.end };
        const file = (await journalReader(t, roots[name], true)(period)).imports[0];
        const raw = readFileSync(file.path, 'utf8');
        if (name !== 'a') {
          assert.ok(!raw.includes(call.timestamp) && !raw.includes(String(Date.parse(call.timestamp))));
          assert.ok(!raw.includes(at(30)) && !raw.includes(String(Date.parse(at(30)))));
        }
        imports.push(file);
      }
      const { fetchImpl, reported, requests } = nativeService();
      assert.equal((await refreshNoriUsage({ config: roots.c, bounds: next, now, fetchImpl })).refresh.accepted, 1);
      const second = refreshNoriUsage({ config: { imports }, bounds, now, fetchImpl });
      if (offset < 0) await assert.rejects(second, /Conflicting native reported/);
      else assert.equal((await second).refresh.accepted, 1);
      assert.equal(reported.size, offset < 0 ? 1 : 2);
      assert.equal(requests.filter(r => r.method === 'POST').length, reported.size);
    });
  }
}

for (const files of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
  for (const mode of ['direct', 'daily', 'combined', 'wide']) for (const input of [8, 9]) {
    for (const [reset, call] of [[2, -1], [24.5, -1], [24.5, 1]]) {
      const label = [files, mode, input, reset, call].join(', ');
      test('a call uses the earliest reset even when the day clips its interval, ' + label, async t => {
        const at = hours => new Date(Date.parse(bounds.start) + hours * 3600000).toISOString();
        const span = { start: bounds.start, end: at(48) };
        const usage = snapshot(8, 2, 0), zero = cumulative(snapshot(0, 0, 0), at(reset));
        const roots = {
          a: checkpointFixture(t, [cumulative(usage, at(1)), zero]),
          b: checkpointFixture(t, [zero, cumulative(usage, at(25)), cumulative(snapshot(0, 0, 0), at(26))]),
          c: checkpointFixture(t, [{ ...record('actual', snapshot(input, 2, 0)), timestamp: at(call) }]),
        };
        const ordered = [...files].map(key => roots[key]);
        const config = mode === 'combined' ? await journalReader(t, await readRoots(t, ordered, false), true)(span)
          : await readRoots(t, ordered, mode !== 'direct', mode === 'wide' ? span : bounds);
        await checkNative(config, input === 8 ? [8, 0, 0, 2, 0] : undefined);
      });
    }
  }
}

for (const mode of ['direct', 'daily', 'combined', 'wide', 'mixed']) for (const reverse of [false, true]) {
  for (const offset of [-1, 0, 1, 2000]) for (const input of [4, 5]) {
    const label = [mode, reverse, offset, input].join(', ');
    test('a dated call in a separate export consumes capacity from recovery onward, ' + label, async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const span = { start: first.start, end: bounds.end };
      const at = ms => new Date(Date.parse(bounds.start) + ms).toISOString();
      const a = checkpointFixture(t, [
        cumulative({ ...snapshot(11, 3, 0), total_tokens: 15 }, at(-4000)),
        cumulative(snapshot(0, 0, 0), at(-3000)),
        { ...record('a', snapshot(4, 1, 0)), timestamp: at(-2000) },
        cumulative(snapshot(8, 2, 0), at(1000)),
      ]);
      const b = checkpointFixture(t, [{ ...record('b', snapshot(input, 1, 0)), timestamp: at(-3000 + offset) }]);
      const roots = reverse ? [b, a] : [a, b];
      let config;
      if (mode === 'mixed') {
        const imports = [];
        for (const root of roots) imports.push(...(await journalReader(t, root, true)(root === a ? bounds : span)).imports);
        config = { imports };
      } else if (mode === 'combined') config = await journalReader(t, await readRoots(t, roots, false), true)(span);
      else config = await readRoots(t, roots, mode !== 'direct', mode === 'wide' ? span : bounds);
      await checkNative(config, offset < 0 || input === 4 ? [8, 0, 0, 2, 0] : undefined);
    });
  }
}

for (const before of [false, true]) for (const offset of [-1, 0, 1]) {
  for (const layout of ['together', 'swapped', 'split']) for (const reverse of [false, true]) {
    for (const prior of ['call', 'step', 'legacy']) {
      const label = [before, offset, layout, reverse, prior].join(', ');
      test('a visible response cannot hide a private copy beyond the ledger query, ' + label, async t => {
        const farDay = calendarDayBounds({ date: before ? '2026-11-03' : '2026-11-07' });
        const neighbor = calendarDayBounds({ date: before ? '2026-11-04' : '2026-11-06' });
        const narrow = before ? { start: neighbor.start, end: bounds.end } : { start: bounds.start, end: neighbor.end };
        const full = before ? { start: farDay.start, end: bounds.end } : { start: bounds.start, end: farDay.end };
        const cutoff = Date.parse(before ? '2026-11-04T00:00:00Z' : '2026-11-08T00:00:00Z');
        const edge = Date.parse(before ? bounds.start : bounds.end);
        const hour = before ? 3600000 : -3600000;
        const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
        const copy = ms => ({ ...record('actual', usage), timestamp: new Date(ms).toISOString() });
        const near = copy(edge - hour), far = copy(cutoff + offset);
        const step = cumulative(usage, new Date(edge + hour).toISOString());
        const groups = [[near, step], ...(layout === 'split' ? [[near], [far]]
          : layout === 'swapped' ? [[near, far]] : [[far, near]])];
        const roots = (reverse ? groups.reverse() : groups).map(events => checkpointFixture(t, events));
        const { fetchImpl, requests, reported } = nativeService();
        const refresh = (config, bounds) => refreshNoriUsage({ config, bounds, now, fetchImpl });
        if (prior === 'legacy') {
          const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
          const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
          reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
            in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
        } else {
          const first = checkpointFixture(t, [prior === 'call' ? far : step]);
          const initial = await readRoots(t, [first], true, full);
          assert.equal((await refresh(initial, prior === 'call' ? farDay : bounds)).refresh.accepted, 1);
        }
        const config = await readRoots(t, roots, true, prior === 'call' ? narrow : full);
        if (prior === 'call') for (const file of config.imports) {
          assert.ok(!readFileSync(file.path, 'utf8').includes(far.timestamp));
        }
        await assert.rejects(refresh(config, prior === 'call' ? bounds : farDay), /refresh refused|Conflicting native reported/);
        assert.equal(reported.size, 1);
        assert.equal(requests.filter(r => r.method === 'POST').length, prior === 'legacy' ? 0 : 1);
      });
    }
  }
}

for (const files of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
  for (const mode of ['direct', 'daily', 'wide']) for (const order of ['call', 'step', 'legacy', 'excess', 'fresh']) {
    test('a third root closes the sequence for both the call and its checkpoint, ' + [files, mode, order], async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const next = calendarDayBounds({ date: '2026-11-06' });
      const at = hours => new Date(Date.parse(bounds.end) + hours * 3600000).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(usage, at(-1));
      const call = { ...record('actual', order === 'excess' ? snapshot(9, 2, 0) : usage), timestamp: at(1) };
      const roots = {
        a: checkpointFixture(t, [step]),
        b: checkpointFixture(t, [call]),
        c: checkpointFixture(t, [cumulative(snapshot(16, 4, 0), at(26)), cumulative(snapshot(0, 0, 0), at(27))]),
      };
      const { fetchImpl, reported, requests } = nativeService();
      const refresh = (config, bounds) => refreshNoriUsage({ config, bounds, now, fetchImpl });
      const current = order === 'step' || order === 'legacy' ? next : bounds;
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      } else if (order === 'step' || order === 'call') {
        const prior = order === 'step' ? roots.a : roots.b;
        const initial = await journalReader(t, prior, true)({ start: bounds.start, end: next.end });
        assert.equal((await refresh(initial, order === 'step' ? bounds : next)).refresh.accepted, 1);
      }
      const imports = [];
      if (mode !== 'direct') for (const name of files) {
        const period = name === 'c' ? { start: bounds.start, end: at(48) }
          : current === bounds ? { start: first.start, end: bounds.end } : { start: next.start, end: at(48) };
        imports.push(...(await journalReader(t, roots[name], true)(mode === 'daily' ? current : period)).imports);
      }
      const config = mode === 'direct' ? await readRoots(t, [...files].map(name => roots[name]), false) : { imports };
      if (order === 'fresh') assert.equal((await refresh(config, current)).refresh.accepted, 1);
      else await assert.rejects(refresh(config, current), /Conflicting native reported|refresh refused/);
      assert.equal(reported.size, order === 'excess' ? 0 : 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, order === 'legacy' ? 0 : reported.size);
    });
  }
}

test('a private checkpoint window is optional, bounded and tied to one transition', async t => {
  const prior = new Date(Date.parse(bounds.start) - 1000).toISOString();
  const step = cumulative(snapshot(8, 2, 0), prior);
  const call = { ...record('actual', snapshot(8, 2, 0)), timestamp: bounds.start };
  const config = await readRoots(t, [checkpointFixture(t, [step]), checkpointFixture(t, [call])], true);
  const file = config.imports[0].path;
  const body = readFileSync(file, 'utf8');
  assert.ok(!body.includes(prior) && !body.includes(String(Date.parse(prior))));
  const value = JSON.parse(body);
  const [id, packed] = value.stepWindows[0];
  await checkNative(config, [8, 0, 0, 2, 0]);
  for (const windows of [[[id, 'bad']], [['0'.repeat(64), packed]], [[id, packed], [id, packed]]]) {
    writeFileSync(file, JSON.stringify({ ...value, stepWindows: windows }));
    const { fetchImpl, requests } = nativeService();
    await assert.rejects(refreshNoriUsage({ config, bounds, fetchImpl, now }), /refresh refused/);
    assert.ok(!requests.some(r => r.method === 'POST'));
  }
  delete value.stepWindows;
  writeFileSync(file, JSON.stringify(value));
  await checkNative(config, [8, 0, 0, 2, 0]);
});

for (const mode of ['direct', 'daily', 'wide', 'combined']) for (const reverse of [false, true]) {
  for (const reset of [-0.5, 0, 0.5, 1.5, null]) for (const order of ['call', 'step', 'legacy']) {
    test('a separate reset decides cross-date ledger aliases, ' + [mode, reverse, reset, order], async t => {
      const next = calendarDayBounds({ date: '2026-11-06' });
      const span = { start: bounds.start, end: next.end };
      const at = hours => new Date(Date.parse(bounds.end) + hours * 3600000).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(usage, at(-1));
      const call = { ...record('actual', usage), timestamp: at(1) };
      const roots = [checkpointFixture(t, [step, call]),
        checkpointFixture(t, reset == null ? [step] : [step, cumulative(snapshot(0, 0, 0), at(reset))])];
      if (reverse) roots.reverse();
      const { fetchImpl, reported, requests } = nativeService();
      const refresh = async day => {
        const config = mode === 'combined' ? await journalReader(t, await readRoots(t, roots, false), true)(span)
          : await readRoots(t, roots, mode !== 'direct', mode === 'wide' ? span : day);
        return refreshNoriUsage({ config, bounds: day, now, fetchImpl });
      };
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
      } else assert.equal((await refresh(order === 'call' ? next : bounds)).refresh.accepted, 1);
      const day = order === 'call' ? bounds : next;
      const independent = reset != null && reset < 1;
      if (independent) assert.equal((await refresh(day)).refresh.accepted, 1);
      else await assert.rejects(refresh(day), /Conflicting native reported|refresh refused/);
      assert.equal(reported.size, independent ? 2 : 1);
      assert.equal(requests.filter(r => r.method === 'POST').length, reported.size - Number(order === 'legacy'));
    });
  }
}

for (const mode of ['direct', 'daily', 'combined daily', 'wide', 'combined']) for (const reverse of [false, true]) {
  for (const copy of [false, true]) for (const offset of [-1, 0, 1]) for (const order of ['call', 'step', 'legacy']) {
    test('a displaced checkpoint retains its date across another root’s reset, ' + [mode, reverse, copy, offset, order], async t => {
      const first = calendarDayBounds({ date: '2026-11-04' });
      const next = calendarDayBounds({ date: '2026-11-06' });
      const span = { start: first.start, end: next.end };
      const at = (hours, ms = 0) => new Date(Date.parse(first.end) + hours * 3600000 + ms).toISOString();
      const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
      const step = cumulative(usage, at(-1));
      const call = { ...record('actual', usage), timestamp: at(25, offset) };
      const other = copy ? [step, cumulative(snapshot(0, 0, 0), at(2))]
        : [cumulative(snapshot(16, 4, 0), at(2)), cumulative(snapshot(0, 0, 0), at(24))];
      const roots = [checkpointFixture(t, [step, call]), checkpointFixture(t, other)];
      if (reverse) roots.reverse();
      const { fetchImpl, reported } = nativeService();
      const config = mode === 'combined' ? await journalReader(t, await readRoots(t, roots, false), true)(span)
        : await readRoots(t, roots, mode === 'wide', span);
      const refresh = async day => {
        const source = mode === 'combined daily' ? await journalReader(t, config, true)(day)
          : mode === 'daily' ? await readRoots(t, roots, true, day) : config;
        return refreshNoriUsage({ bounds: day, now, fetchImpl, config: source });
      };
      if (order === 'legacy') {
        const key = ['codex', 'owned-thread', 'turn-1', step.timestamp, usage];
        const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
        reported.set(rid, { rid, t: step.timestamp, source: 'reported', provider: 'pilot-openai', model: 'gpt-5.4-mini',
          in: 8, out: 2, cache_read: 0, cache_write: 0, reasoning: 0, priced: false, cost: 0, status: 200 });
        assert.equal((await refresh(first)).refresh.skipped, 1);
      } else assert.equal((await refresh(order === 'call' ? next : first)).refresh.accepted, 1);
      assert.equal((await refresh(order === 'call' ? first : next)).refresh.accepted, 1);
      assert.deepEqual([...reported.values()].map(row => row.t).sort(), [step.timestamp, call.timestamp]);
    });
  }
}

for (const files of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
  for (const mode of ['direct', 'daily', 'wide', 'combined']) {
    for (const kind of ['match', 'reasoning', 'read', 'write', 'excess input', 'excess output', 'excess reasoning', 'excess read', 'excess write']) {
      test('a reset after a checkpoint copy preserves the longer sequence, ' + [files, mode, kind], async t => {
        const first = calendarDayBounds({ date: '2026-11-04' });
        const period = { start: first.start, end: bounds.end };
        const at = hours => new Date(Date.parse(bounds.start) + hours * 3600000).toISOString();
        const usage = { ...legacyShape, input_tokens: 8, output_tokens: 2 };
        if (kind === 'reasoning') usage.reasoning_output_tokens = 2;
        if (kind === 'read') usage.cached_input_tokens = 3;
        if (kind === 'write') usage.cache_write_input_tokens = 3;
        const observed = { ...usage };
        if (kind === 'excess input') observed.input_tokens = 10;
        if (kind === 'excess output') observed.output_tokens = 4;
        if (kind === 'excess reasoning') observed.reasoning_output_tokens = 1;
        if (kind === 'excess read') observed.cached_input_tokens = 1;
        if (kind === 'excess write') observed.cache_write_input_tokens = 1;
        const prefix = cumulative({ ...legacyShape, input_tokens: 1, output_tokens: 1 }, at(-2));
        const roots = {
          a: checkpointFixture(t, [prefix, cumulative({ ...usage, input_tokens: 9, output_tokens: 3 }, at(1))]),
          b: checkpointFixture(t, [{ ...record('actual', observed), timestamp: at(-1) }]),
          c: checkpointFixture(t, [prefix, cumulative(snapshot(0, 0, 0), at(2))]),
        };
        const config = await readRoots(t, [...files].map(name => roots[name]), mode === 'daily' || mode === 'wide',
          mode === 'wide' ? period : bounds);
        const source = mode === 'combined' ? await journalReader(t, config, true)(period) : config;
        const { cached_input_tokens: read, cache_write_input_tokens: write, reasoning_output_tokens: reasoning } = usage;
        await checkNative(source, kind.startsWith('excess') ? null : [8 - read - write, read, write, 2, reasoning]);
      });
    }
  }
}

function priorStep(service, timestamp, input, output, start) {
  const key = start
    ? ['codex-checkpoint', 'owned-thread', createHash('sha256').update(JSON.stringify([
      'turn-1', timestamp, start, [start[0] + input, start[1] + output],
    ])).digest('hex')]
    : ['codex', 'owned-thread', 'turn-1', timestamp, { ...legacyShape, input_tokens: input, output_tokens: output }];
  const rid = 'nori-usage:' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
  service.reported.set(rid, { rid, t: timestamp, in: input, out: output, provider: 'pilot-openai', model: 'gpt-5.4-mini',
    cache_read: 0, cache_write: 0, reasoning: 0, status: 200, priced: true, cost: 0.42, source: 'reported' });
  return rid;
}

for (const mode of ['direct', 'daily', 'wide', 'combined']) {
  async function read(t, roots, day = bounds) {
    const period = mode === 'wide' || mode === 'combined'
      ? { start: calendarDayBounds({ date: '2026-11-03' }).start, end: bounds.end } : day;
    if (mode === 'combined') return journalReader(t, await readRoots(t, roots, false), true)(period);
    return readRoots(t, roots, mode !== 'direct', period);
  }
  for (const zero of [false, true]) for (const before of [false, true]) for (const reverse of [false, true]) {
    const window = 25 * 3600000;
    for (const copy of ['none', 'first', 'last']) for (const split of [false, true]) for (const gap of [1, window, window + 1]) {
      test('ACP overnight skew preserves a physical reset, ' + [mode, zero, before, reverse, copy, split, gap], async t => {
        const previous = calendarDayBounds({ date: gap === 1 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(bounds.start) + ms).toISOString();
        const end = cumulative(snapshot(22, 2, 0), at(before ? -gap : 0));
        const reset = cumulative(snapshot(11, 1, 0), at(before ? 0 : -gap));
        const events = [end, ...(zero ? [cumulative(snapshot(0, 0, 0), reset.timestamp)] : []), reset, end];
        const roots = split ? [checkpointFixture(t, events.slice(0, -1)), checkpointFixture(t, [reset, end])]
          : [checkpointFixture(t, events)];
        if (copy !== 'none') roots.push(checkpointFixture(t, [end]));
        if (copy === 'first') roots.reverse();
        const service = nativeService(), days = [previous, bounds];
        if (reverse) days.reverse();
        for (const retry of [false, true]) {
          for (const day of days) {
            const config = await read(t, roots, day);
            const result = await refreshNoriUsage({ config, bounds: day, now, fetchImpl: service.fetchImpl });
            assert.equal(result.refresh[retry ? 'skipped' : 'accepted'], (day === previous) === before ? 2 : 1);
          }
          assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 48);
          days.reverse();
          roots.reverse();
        }
      });
    }
  }

  for (const field of ['cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens']) {
    for (const zero of [false, true]) for (const layout of ['local', 'split', 'reverse']) {
      const clocks = [[false, 0], [false, -1], [false, 1], [false, -2], [false, 2], [true, -1], [true, 1]];
      for (const variant of ['fresh', 'retry', 'complete', 'distinct', 'single']) for (const [late, skew] of clocks) {
        if (!late && variant === 'single') continue;
        const name = late ? 'ACP copied repeat after a reset, ' : 'ACP subset ownership across a reset, ';
        test(name + [mode, field, zero, layout, variant, skew], async t => {
          const amount = field === 'reasoning_output_tokens' ? 1 : 5;
          const reasoning = !skew || field === 'reasoning_output_tokens' ? undefined : 0;
          const total = snapshot(11, 1, reasoning);
          const at = i => new Date(Date.parse(time) + i).toISOString();
          const distinct = variant === 'distinct';
          const last = cumulative({ ...total, [field]: amount }, at(late ? skew : distinct && !skew ? 1 : 0));
          const events = [cumulative(total, at(distinct && skew ? 3 : 0)), cumulative(snapshot(22, 2, reasoning)),
            ...(zero ? [cumulative(snapshot(0, 0, 0))] : []),
            ...(!late && skew ? [cumulative(total, at(skew))] : []),
            ...(Math.abs(skew) === 1 ? [cumulative(total)] : []), last];
          const root = checkpointFixture(t, events), service = nativeService();
          const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
          const check = () => {
            const rows = [...service.reported.values()];
            assert.equal(rows.length, 3);
            const sum = key => rows.reduce((n, row) => n + row[key], 0);
            assert.deepEqual(['in', 'cache_read', 'cache_write', 'out', 'reasoning'].map(sum),
              field === 'reasoning_output_tokens' ? [33, 0, 0, 3, 1]
                : field === 'cached_input_tokens' ? [28, 5, 0, 3, 0] : [28, 0, 5, 3, 0]);
          };
          if (variant === 'retry') {
            assert.equal((await refresh([root])).refresh.accepted, 3);
            check();
            service.requests.length = 0;
          }
          const roots = [root], copy = variant === 'complete' ? events
            : late && variant !== 'single' ? events.slice(-2) : [last];
          if (layout === 'local') codexJournal(root.codexRoots[0].root, 'tail.jsonl', { events: copy });
          else roots.push(checkpointFixture(t, copy));
          if (layout === 'reverse') roots.reverse();
          if (variant === 'fresh' || variant === 'retry') {
            await assert.rejects(refresh(roots), /Incomplete owned/);
            assert.ok(service.requests.every(r => r.method !== 'POST'));
            if (variant === 'retry') check();
            else assert.equal(service.reported.size, 0);
          } else {
            assert.equal((await refresh(roots)).refresh.accepted, 3);
            assert.equal((await refresh(roots.reverse())).refresh.skipped, 3);
            check();
          }
        });
      }
    }
  }

  for (const order of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
    for (const field of ['cached_input_tokens', 'cache_write_input_tokens', 'reasoning_output_tokens']) {
      for (const zero of [false, true]) for (const variant of ['fresh', 'retry', 'same']) {
        test('ACP competing repeat owners cannot borrow a subset, ' + [mode, order, field, zero, variant], async t => {
          const reasoning = field === 'reasoning_output_tokens' ? undefined : 0;
          const half = snapshot(11, 1, reasoning), total = snapshot(22, 2, reasoning);
          const at = new Date(Date.parse(time) + 1).toISOString();
          const amount = variant === 'same' ? 0 : field === 'reasoning_output_tokens' ? 1 : 5;
          if (variant === 'same') half[field] = 0;
          const last = cumulative({ ...half, [field]: amount }, at);
          const roots = {
            a: checkpointFixture(t, [cumulative(half), cumulative(total),
              ...(zero ? [cumulative(snapshot(0, 0, 0))] : []), cumulative(half), last]),
            b: checkpointFixture(t, [cumulative(half), variant === 'same' ? last : cumulative(half, at)]),
            c: checkpointFixture(t, [last]),
          };
          const service = nativeService();
          const refresh = async files => refreshNoriUsage({ config: await read(t, files), bounds, now, fetchImpl: service.fetchImpl });
          if (variant === 'retry') {
            assert.equal((await refresh([roots.a])).refresh.accepted, 3);
            service.requests.length = 0;
          }
          const files = [...order].map(key => roots[key]);
          if (variant === 'same') {
            assert.equal((await refresh(files)).refresh.accepted, 3);
            assert.equal((await refresh(files.reverse())).refresh.skipped, 3);
          } else {
            await assert.rejects(refresh(files), /Incomplete owned/);
            await assert.rejects(refresh(files.reverse()), /Incomplete owned/);
            assert.ok(service.requests.every(r => r.method !== 'POST'));
            assert.equal(service.reported.size, variant === 'retry' ? 3 : 0);
          }
        });
      }
    }
  }

  for (const reverse of [false, true]) for (const gap of [0, 1000]) {
    test('suffix copy preserves both equal increments, ' + [mode, reverse, gap], async t => {
      const first = cumulative(snapshot(11, 1, 0));
      const last = cumulative(snapshot(22, 2, 0), new Date(Date.parse(time) + gap).toISOString());
      const roots = [checkpointFixture(t, [first, last]), checkpointFixture(t, [last])];
      if (reverse) roots.reverse();
      const service = nativeService();
      for (const retry of [false, true]) {
        const config = await read(t, roots);
        const receipt = await collectMagpieUsage({ date: bounds.date, sourcesConfig: config, now, fetchImpl: service.fetchImpl });
        assert.equal(receipt.totals.totalTokens, 24);
        const result = await refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
        assert.equal(result.refresh[retry ? 'skipped' : 'accepted'], 2);
        assert.equal(service.reported.size, 2);
        roots.reverse();
      }
    });
  }

  for (const local of [true, false]) for (const modern of [true, false]) {
    test('suffix copy with a leading zero, ' + [mode, local, modern], async t => {
      const later = new Date(Date.parse(time) + 1000).toISOString();
      const usage = snapshot(11, 1, 0), last = cumulative(snapshot(22, 2, 0), later);
      const calls = modern ? [record('first', usage), { ...record('second', usage), timestamp: later }] : [];
      const roots = [checkpointFixture(t, [...calls, cumulative(usage), last])];
      const events = [cumulative(snapshot(0, 0, 0)), last];
      if (local) codexJournal(roots[0].codexRoots[0].root, 'tail.jsonl', { events });
      else roots.push(checkpointFixture(t, events));
      const config = await read(t, roots);
      const service = nativeService();
      const result = await refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
      assert.equal(result.refresh.accepted, 2);
      assert.equal(result.rows.reduce((n, r) => n + r.in + r.out, 0), 24);
    });
  }

  for (const local of [false, true]) for (const modern of [false, true]) {
    for (const repeat of [false, true]) for (const variant of ['match', 'model', 'provider']) {
      test('suffix endpoint retains dimensions and zero increments, ' + [mode, local, modern, repeat, variant], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
        const calls = modern ? [record('first', usage), { ...record('second', usage), timestamp: at(1) }] : [];
        const events = [...calls, cumulative(usage), cumulative(total, at(1))];
        if (repeat) events.push(cumulative(total, at(2)));
        const roots = [checkpointFixture(t, events)];
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        assert.equal((await refresh()).refresh.accepted, 2);
        service.requests.length = 0;
        if (!local) roots.push(checkpointFixture(t, []));
        const root = roots.at(-1).codexRoots[0].root;
        const file = local ? 'tail.jsonl' : 'checkpoints.jsonl';
        codexJournal(root, file, { events: [events.at(-1)], model: variant === 'model' ? 'other-model' : 'gpt-5.4-mini' });
        if (variant === 'provider') {
          const path = join(root, 'sessions/2026/11/05', file);
          writeFileSync(path, readFileSync(path, 'utf8').replace('pilot-openai', 'another-provider'));
        }
        if (variant === 'match') {
          const result = await refresh();
          assert.deepEqual([result.refresh.accepted, result.refresh.skipped], [0, 2]);
          assert.equal(result.rows.reduce((n, r) => n + r.in + r.out, 0), 24);
        } else {
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
        }
        assert.equal(service.reported.size, 2);
      });
    }
  }

  for (const layout of ['local', 'split', 'reverse']) for (const mixed of [false, true]) {
    for (const variant of ['match', 'model', 'reasoning', 'cached', 'writes', 'multiple']) {
      test('a cross-turn repeat checks the charged increment, ' + [mode, layout, mixed, variant], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const usage = snapshot(11, 1, 0);
        const total = { ...snapshot(22, 2, 0), cached_input_tokens: 0, cache_write_input_tokens: 0 };
        const events = mixed ? [record('first', usage), { ...record('second', usage), timestamp: at(1) }] : [];
        events.push(cumulative(usage), cumulative(total, at(1)));
        if (variant === 'multiple') events.push(cumulative(total, at(2)));
        const last = cumulative(total, at(3));
        last.payload.turn_id = 'turn-2';
        last.payload.model = 'gpt-5.4-mini';
        events.push(last);
        const copy = structuredClone(last);
        const counters = copy.payload.info.total_token_usage;
        if (variant === 'model') copy.payload.model = 'other-model';
        if (variant === 'reasoning' || variant === 'multiple') counters.reasoning_output_tokens = 1;
        if (variant === 'cached') counters.cached_input_tokens = 1;
        if (variant === 'writes') counters.cache_write_input_tokens = 1;
        const roots = [checkpointFixture(t, events)];
        if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'tail.jsonl', { events: [copy] });
        else roots.push(checkpointFixture(t, [copy]));
        if (layout === 'reverse') roots.reverse();
        // A rejected protected file is indivisible. With direct access
        // the independent thread must still appear in the receipt.
        const independent = mode === 'direct' && variant !== 'match';
        if (independent) codexJournal(roots[0].codexRoots[0].root, 'other.jsonl', {
          thread: 'unrelated', events: [record('other', snapshot(5, 1, 0))],
        });
        const service = nativeService(), config = await read(t, roots);
        const refresh = () => refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
        if (variant === 'match') {
          assert.equal((await refresh()).refresh.accepted, 2);
          assert.equal((await refresh()).refresh.skipped, 2);
        } else {
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          const receipt = await collectNoriUsageSources({ config, bounds, readNativePrices: false });
          assert.equal(receipt.coverage.complete, false);
          if (independent) assert.ok(receipt.rows.some(row => row.in === 5));
          assert.ok(receipt.rows.filter(row => row.in === 11).length < 2);
          assert.ok(receipt.rows.every(row => row.in !== 22));
        }
      });
    }
  }

  for (const modern of [false, true]) for (const first of ['long', 'suffix', 'legacy']) {
    test('suffix starting at a repeat preserves the following step, ' + [mode, modern, first], async t => {
      const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const repeated = cumulative(total, at(2)), last = cumulative(snapshot(33, 3, 0), at(3));
      const calls = modern ? [0, 1, 3].map(i => ({ ...record('response-' + i, usage), timestamp: at(i) })) : [];
      const long = checkpointFixture(t, [...calls, cumulative(usage), cumulative(total, at(1)), repeated, last]);
      const tail = checkpointFixture(t, [repeated]);
      const service = nativeService();
      const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
      if (first === 'long') {
        assert.equal((await refresh([long])).refresh.accepted, 3);
        // The modern journal already has three distinct call IDs. Only
        // the cumulative-only case also copies the following transition.
        if (!modern) codexJournal(tail.codexRoots[0].root, 'checkpoints.jsonl', { events: [repeated, last] });
        const result = await refresh([tail, long]);
        assert.equal(result.refresh.skipped, 3);
        assert.equal(service.reported.size, 3);
      } else {
        if (first === 'legacy') priorStep(service, at(2), 22, 2);
        else assert.equal((await refresh([tail])).refresh.accepted, 1);
        service.requests.length = 0;
        await assert.rejects(refresh([long]), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
      }
    });
  }

  for (const kind of ['thread', 'reset', 'suffix', 'conflict', 'complement']) {
    test('suffix copy checks endpoint evidence, ' + [kind, mode], async t => {
      const later = new Date(Date.parse(time) + 1000).toISOString();
      const a = cumulative(snapshot(11, 1, 1));
      const b = cumulative(snapshot(22, 2, kind === 'complement' ? undefined : 1), later);
      const full = checkpointFixture(t, [a, b]);
      const other = checkpointFixture(t, [cumulative(snapshot(22, 2, kind === 'conflict' ? 0 : 2), later)]);
      if (kind === 'thread') codexJournal(other.codexRoots[0].root, 'checkpoints.jsonl', { thread: 'independent', events: [b] });
      if (kind === 'reset') codexJournal(other.codexRoots[0].root, 'checkpoints.jsonl', { events: [
        cumulative(snapshot(33, 3, 1)), cumulative(snapshot(0, 0, 0)), b,
      ] });
      if (kind === 'suffix') codexJournal(other.codexRoots[0].root, 'checkpoints.jsonl', { events: [b] });
      const config = await read(t, [full, other]);
      const { fetchImpl, requests } = nativeService();
      const refresh = () => refreshNoriUsage({ config, bounds, now, fetchImpl });
      if (kind === 'conflict') {
        await assert.rejects(refresh(), /Incomplete owned/);
        assert.ok(requests.every(r => r.method !== 'POST'));
      } else {
        const { rows } = await refresh();
        assert.equal(rows.reduce((sum, row) => sum + row.in + row.out, 0), { thread: 48, reset: 84, suffix: 24, complement: 24 }[kind]);
        if (kind === 'complement') assert.equal(rows.reduce((sum, row) => sum + row.reasoning, 0), 2);
      }
    });
  }

  for (const initial of ['full', 'suffix', 'transition', 'legacy', 'legacy-total']) {
    test('suffix copy cannot charge a different amount after restart, ' + [mode, initial], async t => {
      const later = new Date(Date.parse(time) + 1000).toISOString();
      const first = cumulative(snapshot(11, 1, 0)), last = cumulative(snapshot(22, 2, 0), later);
      const full = checkpointFixture(t, [first, last]), tail = checkpointFixture(t, [last]);
      const service = nativeService();
      const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
      if (initial === 'full' || initial === 'suffix') await refresh([initial === 'full' ? full : tail]);
      else if (initial === 'legacy-total') priorStep(service, later, 22, 2);
      else priorStep(service, later, 11, 1, initial === 'transition' ? [11, 1] : undefined);
      service.requests.length = 0;
      if (initial === 'transition' || initial === 'legacy') {
        const result = await refresh([tail, full]);
        assert.equal(result.refresh.skipped, 1);
        assert.equal(result.refresh.accepted, 1);
        assert.equal(service.reported.size, 2);
      } else {
        await assert.rejects(refresh(initial === 'full' ? [tail] : [full]), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
      }
    });
  }

  for (const reverse of [false, true]) for (const zero of [false, true]) {
    for (const repeat of [false, true]) for (const first of ['both', 'long', 'reset']) {
      test('confirmed reset owns its endpoint across restarts, ' + [mode, reverse, zero, repeat, first], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const n = repeat ? 1 : 2;
        const last = cumulative(snapshot(n * 11, n, 0), at(1));
        const long = checkpointFixture(t, [cumulative(snapshot(11, 1, 0)), last]);
        const reset = checkpointFixture(t, [cumulative(snapshot((n + 1) * 11, n + 1, 0), at(-2)),
          ...(zero ? [cumulative(snapshot(0, 0, 0), at(-1))] : []), last]);
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        const count = first === 'long' ? n : first === 'reset' ? 2 : 0;
        if (count) assert.equal((await refresh([first === 'long' ? long : reset])).refresh.accepted, count);
        const roots = reverse ? [reset, long] : [long, reset];
        const result = await refresh(roots);
        assert.deepEqual([result.refresh.accepted, result.refresh.skipped], [2 + n - count, count]);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 2 + n);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), repeat ? 48 : 84);
      });
    }
  }

  for (const modern of [false, true]) for (const repeat of [false, true]) for (const copy of [true, false]) {
    test('a lone tail cannot recharge a disappeared journal, ' + [mode, modern, repeat, copy], async t => {
      const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const events = [cumulative(usage), cumulative(total, at(1))];
      if (repeat) events.push(cumulative(total, at(2)));
      const calls = modern ? [record('first', usage), { ...record('second', usage), timestamp: at(1) }] : [];
      const long = checkpointFixture(t, [...calls, ...events]), tail = checkpointFixture(t, [events.at(-1)]);
      const service = nativeService();
      const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
      assert.equal((await refresh(copy ? [long, tail] : [long])).refresh.accepted, 2);
      service.requests.length = 0;
      await assert.rejects(refresh([tail]), /Conflicting native reported/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
      assert.equal(service.reported.size, 2);
      assert.equal((await refresh([long])).refresh.skipped, 2);
    });
  }

  for (const mixed of [true, false]) for (const legacy of [true, false]) {
    test('preserve exact ledger ID when checkpoint evidence changes, ' + [mode, mixed, legacy], async t => {
      const service = nativeService(), usage = snapshot(11, 1, 0);
      const call = record('original', usage);
      const config = await read(t, [checkpointFixture(t, mixed ? [call, cumulative(usage)] : [cumulative(usage)])]);
      const canonical = (await collectNoriUsageSources({ config, bounds, now, readNativePrices: false })).rows[0];
      if (legacy) service.reported.set(canonical.rid, { ...canonical, priced: true, cost: 0.42, source: 'reported' });
      const refresh = config => refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
      assert.equal((await refresh(config)).refresh[legacy ? 'skipped' : 'accepted'], 1);
      const [wire] = service.reported.keys();
      if (legacy || mixed) assert.equal(wire, canonical.rid);
      else {
        assert.match(wire, /^nori-usage:g1\.[A-Za-z0-9_-]{59}$/);
        const data = Buffer.from(wire.split('.')[1], 'base64url');
        assert.equal('nori-usage:' + data.toString('hex', 0, 32), canonical.rid);
      }
      const retry = await refresh(await read(t, [checkpointFixture(t, mixed ? [call] : [cumulative(usage)])]));
      assert.equal(retry.refresh.skipped, 1);
      assert.equal(retry.rows[0].rid, canonical.rid);
      assert.equal(service.reported.size, 1);
      const independent = checkpointFixture(t, []);
      codexJournal(independent.codexRoots[0].root, 'checkpoints.jsonl', { thread: 'separate', events: [cumulative(usage)] });
      assert.equal((await refresh(await read(t, [independent]))).refresh.accepted, 1);
      assert.equal(service.reported.size, 2);
    });
  }

  for (const reverse of [false, true]) for (const modern of [false, true]) {
    for (const changeTurn of [false, true]) for (const prefix of [false, true]) {
      test('rotation preserves repeated endpoints across turns, ' + [mode, reverse, modern, changeTurn, prefix], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
        const calls = modern ? [record('first', usage), { ...record('second', usage), timestamp: at(1) }] : [];
        const events = [...calls, cumulative(usage), cumulative(total, at(1))];
        const last = cumulative(total, at(2));
        if (changeTurn) last.payload.turn_id = 'turn-2';
        const long = checkpointFixture(t, [...events, last]), short = checkpointFixture(t, [last]);
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        assert.equal((await refresh([long])).refresh.accepted, 2);
        const roots = prefix ? [checkpointFixture(t, events), short] : [short];
        if (reverse) roots.reverse();
        service.requests.length = 0;
        await assert.rejects(refresh(roots), /Conflicting native reported|Incomplete owned/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal(service.reported.size, 2);
        assert.equal((await refresh([long])).refresh.skipped, 2);
      });
    }
  }

  for (const reverse of [false, true]) {
    test('concurrent mixed and call-only refresh share one request ID, ' + [mode, reverse], async t => {
      const usage = snapshot(11, 1, 0), call = record('shared', usage);
      const only = await read(t, [checkpointFixture(t, [call])]);
      const mixed = await read(t, [checkpointFixture(t, [call, cumulative(usage)])]);
      const service = nativeService();
      const gate = Promise.withResolvers();
      let readers = 0;
      const fetchImpl = async (url, options) => {
        const response = await service.fetchImpl(url, options);
        if (new URL(url).searchParams.get('via') === 'reported' && ++readers <= 2) {
          if (readers === 2) gate.resolve();
          await gate.promise;
        }
        return response;
      };
      const refresh = config => refreshNoriUsage({ config, bounds, now, fetchImpl });
      const results = await Promise.all((reverse ? [only, mixed] : [mixed, only]).map(refresh));
      assert.deepEqual(results.map(r => r.refresh.accepted).sort(), [0, 1]);
      assert.equal(service.reported.size, 1);
      assert.equal((await refresh(only)).refresh.skipped, 1);
      assert.equal((await refresh(mixed)).refresh.skipped, 1);
    });
  }

  for (const changeTurn of [false, true]) for (const reverse of [false, true]) {
    test('a gap between a prefix and a lone repeat cannot create fresh usage, ' + [mode, changeTurn, reverse], async t => {
      const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
      const total = snapshot(22, 2, 0);
      const prefix = checkpointFixture(t, [cumulative(snapshot(11, 1, 0)), cumulative(total, at(1))]);
      const repeat = cumulative(total, at(2));
      if (changeTurn) repeat.payload.turn_id = 'turn-2';
      const tail = checkpointFixture(t, [repeat]);
      const service = nativeService();
      const config = await read(t, reverse ? [tail, prefix] : [prefix, tail]);
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl }), /Incomplete owned/);
      assert.equal(service.reported.size, 0);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
    });
  }

  for (const reverse of [false, true]) {
    test('a mixed prefix cannot replace the terminal guard, ' + [mode, reverse], async t => {
      const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const first = cumulative(usage), last = cumulative(total, at(1)), repeat = cumulative(total, at(2));
      const events = [record('first', usage), { ...record('second', usage), timestamp: at(1) }, first, last, repeat];
      const long = checkpointFixture(t, events);
      codexJournal(long.codexRoots[0].root, reverse ? 'a.jsonl' : 'z.jsonl', { events: [first] });
      const service = nativeService();
      const refresh = async root => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
      assert.equal((await refresh(long)).refresh.accepted, 2);
      service.requests.length = 0;
      await assert.rejects(refresh(checkpointFixture(t, [repeat])), /Conflicting native reported/);
      assert.equal(service.reported.size, 2);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
    });
  }

  for (const reverse of [false, true]) for (const repeat of [false, true]) {
    for (const skew of [-1, 0, 1, 3600000]) {
      test('rotated mixed endpoint uses the checkpoint clock, ' + [mode, reverse, repeat, skew], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
        const second = event => ({ ...event, payload: { ...event.payload, turn_id: 'turn-2', model: 'gpt-5.4-mini' } });
        const events = [cumulative(usage), record('first', usage), second(cumulative(total, at(1000)))];
        if (repeat) events.push(second(cumulative(total, at(2000))));
        const last = events.at(-1);
        events.push(second({ ...record('second', usage), timestamp: at((repeat ? 2000 : 1000) + skew) }));
        const long = checkpointFixture(t, events), tail = checkpointFixture(t, [last]);
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        const first = await refresh(reverse ? [tail, long] : [long, tail]);
        assert.equal(first.refresh.accepted, 2);
        assert.equal(first.rows.reduce((sum, row) => sum + row.in + row.out, 0), 24);
        assert.ok(first.rows.some(row => row.t === events.at(-1).timestamp));
        service.requests.length = 0;
        await assert.rejects(refresh([tail]), /Conflicting native reported/);
        assert.equal(service.reported.size, 2);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal((await refresh([long])).refresh.skipped, 2);
      });
    }
  }

  test('an earlier independent step can precede a mixed reset despite the response clock, ' + mode, async t => {
    const at = ms => new Date(Date.parse(time) + ms).toISOString();
    const usage = snapshot(11, 1, 0);
    const second = event => ({ ...event, payload: { ...event.payload, turn_id: 'turn-2', model: 'gpt-5.4-mini' } });
    const reset = checkpointFixture(t, [
      cumulative(snapshot(22, 2, 0), at(-3000)), cumulative(snapshot(0, 0, 0), at(-2000)),
      second({ ...record('independent', usage), timestamp: at(-1) }), second(cumulative(usage, at(1))),
    ]);
    const earlier = checkpointFixture(t, [cumulative(usage, at(-2001))]);
    const afterZero = checkpointFixture(t, [cumulative(usage)]);
    const service = nativeService();
    const refresh = async root => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
    assert.equal((await refresh(reset)).refresh.accepted, 2);
    // An observation inside the reset sequence cannot prove independence
    // merely by preceding the first charged increment by one millisecond.
    await assert.rejects(refresh(afterZero), /Conflicting native reported/);
    assert.equal((await refresh(earlier)).refresh.accepted, 1);
    assert.equal((await refresh(reset)).refresh.skipped, 2);
    assert.equal(service.reported.size, 3);
  });

  for (const reverse of [false, true]) for (const skew of [0, 1]) {
    for (const count of [3, 5]) for (const layout of ['tail', 'both', 'prefix']) {
      test('appended mixed calls carry the new terminal after rotation, ' + [mode, reverse, skew, count, layout], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const events = Array.from({ length: count }, (_, i) => [
          cumulative(snapshot((i + 1) * 11, i + 1, 0), at(i * 1000)),
          { ...record('call-' + i, snapshot(11, 1, 0)), timestamp: at(i * 1000 + skew) },
        ]);
        const prefix = checkpointFixture(t, events.slice(0, -1).flat());
        const long = checkpointFixture(t, events.flat());
        const tail = checkpointFixture(t, [events.at(-1)[0]]);
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        assert.equal((await refresh([prefix])).refresh.accepted, count - 1);
        const original = [...service.reported.keys()];
        const roots = [long];
        if (layout !== 'prefix') roots.push(tail);
        if (layout !== 'tail') roots.push(prefix);
        if (reverse) roots.reverse();
        const appended = await refresh(roots);
        assert.equal(appended.refresh.accepted, 1);
        assert.equal(appended.refresh.skipped, count - 1);
        assert.ok(original.every(id => service.reported.has(id)));
        service.requests.length = 0;
        await assert.rejects(refresh([tail]), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), count * 12);
        assert.equal((await refresh([long])).refresh.skipped, count);
      });
    }
  }

  for (const gap of [-1, 0, 1]) for (const previous of ['mixed', 'call-only']) {
    test('appended repeat follows the physical successor across clock skew, ' + [mode, gap, previous], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const calls = [1, 2, 3].map(i => ({ ...record('call-' + i, snapshot(11, 1, 0)), timestamp: at(i * 1000) }));
      const steps = [cumulative(snapshot(11, 1, 0)), cumulative(snapshot(22, 2, 0), at(2000)),
        cumulative(snapshot(33, 3, 0), at(2000 + gap)), cumulative(snapshot(33, 3, 0), at(4000))];
      const prefix = checkpointFixture(t, [...calls.slice(0, 2), ...steps.slice(0, 2)]);
      const long = checkpointFixture(t, [...calls, ...steps]);
      const tail = checkpointFixture(t, steps.slice(-1));
      const service = nativeService();
      const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
      const initial = previous === 'mixed' ? prefix : checkpointFixture(t, calls.slice(0, 2));
      assert.equal((await refresh([initial])).refresh.accepted, 2);
      const appended = await refresh([long, prefix, tail]);
      assert.equal(appended.refresh.accepted, 1);
      assert.equal(appended.refresh.skipped, 2);
      service.requests.length = 0;
      await assert.rejects(refresh([tail]), /Conflicting native reported/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
      assert.equal(service.reported.size, 3);
    });
  }

  for (const mixed of [false, true]) for (const reverse of [false, true]) {
    for (const gap of [-1000, -1, 0, 1]) for (const extra of [false, true]) {
      test('a repeated endpoint can predate the charged increment, ' + [mode, mixed, reverse, gap, extra], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const events = [1, 2, 3].map(i => [
          cumulative(snapshot(i * 11, i, 0), at(i * 2000)),
          ...(mixed ? [{ ...record('call-' + i, snapshot(11, 1, 0)), timestamp: at(i * 2000 + 1) }] : []),
        ]);
        const prefix = checkpointFixture(t, events.slice(0, 2).flat());
        const repeat = cumulative(snapshot(33, 3, 0), at(6000 + gap));
        const full = checkpointFixture(t, [...events.flat(), repeat,
          ...(extra ? [cumulative(snapshot(33, 3, 0), at(7000))] : [])]);
        const tail = checkpointFixture(t, [repeat]);
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        assert.equal((await refresh([prefix])).refresh.accepted, 2);
        const appended = await refresh(reverse ? [tail, full] : [full, tail]);
        assert.deepEqual([appended.refresh.accepted, appended.refresh.skipped], [1, 2]);
        const ids = [...service.reported.keys()];
        service.requests.length = 0;
        await assert.rejects(refresh([tail]), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal((await refresh([full])).refresh.skipped, 3);
        assert.deepEqual([...service.reported.keys()], ids);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 36);
      });
    }
  }

  for (const mixed of [false, true]) for (const otherTurn of [false, true]) {
    test('earlier repeat keeps confirmed reset independent, ' + [mode, mixed, otherTurn], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const repeat = cumulative(total, at(1999));
      if (otherTurn) repeat.payload.turn_id = 'other';
      const events = [cumulative(usage), cumulative(total, at(2000)), repeat];
      if (mixed) events.push(record('first', usage), { ...record('second', usage), timestamp: at(2001) });
      const long = checkpointFixture(t, events), tail = checkpointFixture(t, [repeat]);
      const reset = checkpointFixture(t, [cumulative(snapshot(33, 3, 0), at(3000)),
        cumulative(snapshot(0, 0, 0), at(4000)), cumulative(total, at(5000))]);
      const service = nativeService();
      const refresh = async root => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
      assert.equal((await refresh(long)).refresh.accepted, 2);
      assert.equal((await refresh(reset)).refresh.accepted, 2);
      assert.equal((await refresh(reset)).refresh.skipped, 2);
      service.requests.length = 0;
      await assert.rejects(refresh(tail), /Conflicting native reported/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
      assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 84);
    });
  }

  for (const mixed of [false, true]) for (const observed of [false, true]) {
    test('a backdated repeat first seen after the charge cannot reopen it, ' + [mode, mixed, observed], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const events = [cumulative(usage), cumulative(total, at(2000))];
      if (mixed) events.push(record('first', usage), { ...record('second', usage), timestamp: at(2001) });
      const repeat = cumulative(total, at(1999));
      const service = nativeService();
      const refresh = async records => refreshNoriUsage({
        config: await read(t, [checkpointFixture(t, records)]), bounds, now, fetchImpl: service.fetchImpl,
      });
      assert.equal((await refresh(events)).refresh.accepted, 2);
      if (observed) assert.equal((await refresh([...events, repeat])).refresh.skipped, 2);
      service.requests.length = 0;
      await assert.rejects(refresh([repeat]), /Conflicting native reported/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
      assert.equal(service.reported.size, 2);
    });
  }

  for (const mixed of [true, false]) for (const skew of [-1, 1]) {
    test('a reset separates an older implicit total from a later sequence, ' + [mode, mixed, skew], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const second = event => ({ ...event, payload: { ...event.payload, turn_id: 'turn-2', model: 'gpt-5.4-mini' } });
      const reset = checkpointFixture(t, [cumulative(snapshot(33, 3, 0), at(1000)), cumulative(snapshot(0, 0, 0), at(2000)),
        second(cumulative(usage, at(3000))), second(cumulative(total, at(4000))),
        ...(mixed ? [second({ ...record('a', usage), timestamp: at(3000 + skew) }),
          second({ ...record('b', usage), timestamp: at(4000 + skew) })] : [])]);
      const older = checkpointFixture(t, [cumulative(total)]);
      const service = nativeService();
      const refresh = async root => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
      assert.equal((await refresh(reset)).refresh.accepted, 3);
      assert.equal((await refresh(older)).refresh.accepted, 1);
      assert.equal((await refresh(reset)).refresh.skipped, 3);
      assert.equal(service.reported.size, 4);
    });
  }

  for (const mixed of [false, true]) for (const reverse of [false, true]) {
    test('a reset retains its earliest repeated observation, ' + [mode, mixed, reverse], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const usage = snapshot(11, 1, 0);
      const second = event => ({ ...event, payload: { ...event.payload, turn_id: 'turn-2', model: 'gpt-5.4-mini' } });
      const repeat = second(cumulative(usage, at(1999)));
      const reset = checkpointFixture(t, [cumulative(snapshot(22, 2, 0)), cumulative(snapshot(0, 0, 0), at(1000)),
        second(cumulative(usage, at(2000))), repeat,
        ...(mixed ? [second({ ...record('new', usage), timestamp: at(2001) })] : [])]);
      const tail = checkpointFixture(t, [repeat]);
      const service = nativeService();
      const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
      const first = await refresh(reverse ? [tail, reset] : [reset, tail]);
      assert.equal(first.refresh.accepted, 2);
      const entry = [...service.reported.values()].find(row => row.in === 11);
      assert.equal(entry.t, at(mixed ? 2001 : 2000));
      assert.ok(entry.agent.endsWith(mixed ? '.-1001.r' : '.-1000.r'));
      service.requests.length = 0;
      await assert.rejects(refresh([tail]), /Conflicting native reported/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
      assert.equal(service.reported.size, 2);
    });
  }

  for (const mixed of [false, true]) for (const observed of [false, true]) {
    for (const offset of [-1, 0, 1, 999]) for (const changeTurn of [false, true]) {
      test('late repeat respects the explicit zero boundary, ' + [mode, mixed, observed, offset, changeTurn], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const usage = snapshot(11, 1, 0);
        const turn = (event, id = 'turn-2') => ({ ...event, payload: { ...event.payload, turn_id: id, model: 'gpt-5.4-mini' } });
        const events = [cumulative(snapshot(22, 2, 0)), cumulative(snapshot(0, 0, 0), at(1000)),
          turn(cumulative(usage, at(2000)))];
        if (mixed) events.push(turn({ ...record('new', usage), timestamp: at(2001) }));
        const repeat = turn(cumulative(usage, at(1000 + offset)), changeTurn ? 'turn-3' : 'turn-2');
        const service = nativeService();
        const refresh = async records => refreshNoriUsage({
          config: await read(t, [checkpointFixture(t, records)]), bounds, now, fetchImpl: service.fetchImpl,
        });
        assert.equal((await refresh(events)).refresh.accepted, 2);
        if (observed && offset >= 0) assert.equal((await refresh([...events, repeat])).refresh.skipped, 2);
        service.requests.length = 0;
        if (offset < 0) {
          assert.equal((await refresh([repeat])).refresh.accepted, 1);
        } else {
          await assert.rejects(refresh([repeat]), /Conflicting native reported/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
        }
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), offset < 0 ? 48 : 36);
      });
    }
  }

  for (const mixed of [false, true]) for (const observed of [false, true]) {
    test('a hidden overnight reset cannot prove the earlier repeat independent, ' + [mode, mixed, observed], async t => {
      const earlier = calendarDayBounds({ date: '2026-11-04' });
      const at = ms => new Date(Date.parse(bounds.start) + ms).toISOString();
      const usage = snapshot(11, 1, 0);
      const second = event => ({ ...event, payload: { ...event.payload, turn_id: 'turn-2', model: 'gpt-5.4-mini' } });
      const events = [cumulative(snapshot(22, 2, 0), at(-2000)), cumulative(snapshot(0, 0, 0), at(-1000)),
        second(cumulative(usage, at(1)))];
      if (mixed) events.push(second({ ...record('new', usage), timestamp: at(2) }));
      const repeat = second(cumulative(usage, at(-1)));
      const service = nativeService();
      const refresh = async (records, day) => refreshNoriUsage({
        config: await read(t, [checkpointFixture(t, records)], day), bounds: day, now, fetchImpl: service.fetchImpl,
      });
      assert.equal((await refresh(events, bounds)).refresh.accepted, 1);
      if (observed) assert.equal((await refresh([...events, repeat], bounds)).refresh.skipped, 1);
      service.requests.length = 0;
      await assert.rejects(refresh([repeat], earlier), /Conflicting native reported/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
      assert.equal(service.reported.size, 1);
    });
  }

  for (const gap of [-1, 0, 1]) for (const reverse of [false, true]) {
    for (const layout of ['alone', 'tail', 'prefix', 'local']) for (const repeat of [false, true]) {
      test('mixed endpoint follows physical decreases, ' + [mode, gap, reverse, layout, repeat], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const before = snapshot(22, 2, 0), after = snapshot(11, 1, 0);
        const initial = [{ ...record('before', before), timestamp: at(990) }, cumulative(before, at(1000))];
        const events = [...initial, { ...record('after', after), timestamp: at(1001) }, cumulative(after, at(1000 + gap))];
        if (repeat) events.push(cumulative(after, at(1002)));
        const full = checkpointFixture(t, events), tail = checkpointFixture(t, [events.at(-1)]);
        const roots = [full];
        if (layout === 'local') codexJournal(full.codexRoots[0].root, reverse ? 'a.jsonl' : 'z.jsonl', { events: [events.at(-1)] });
        if (layout === 'tail') roots.push(tail);
        if (layout === 'prefix') roots.push(checkpointFixture(t, initial), tail);
        if (reverse) roots.reverse();
        const service = nativeService();
        const refresh = async sources => refreshNoriUsage({ config: await read(t, sources), bounds, now, fetchImpl: service.fetchImpl });
        const first = await refresh(roots);
        assert.equal(first.refresh.accepted, 2);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 2);
        service.requests.length = 0;
        await assert.rejects(refresh([tail]), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 36);
      });
    }
  }

  for (const kind of ['legacy', 'model', 'provider', 'reasoning', 'cached']) for (const reverse of [false, true]) {
    test('mixed direct reset copy preserves conflicts, ' + [mode, kind, reverse], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const before = snapshot(22, 2, 0), after = { ...snapshot(11, 1, 0), cached_input_tokens: 0 };
      const full = checkpointFixture(t, [record('before', before), cumulative(before, at(1000)),
        { ...record('after', after), timestamp: at(1001) }, cumulative(after, at(999))]);
      const tail = checkpointFixture(t, []);
      const evidence = { ...after };
      if (kind === 'reasoning') evidence.reasoning_output_tokens = 1;
      if (kind === 'cached') evidence.cached_input_tokens = 1;
      const root = tail.codexRoots[0].root;
      codexJournal(root, 'checkpoints.jsonl', { events: [cumulative(evidence, at(999))],
        model: kind === 'model' ? 'other-model' : 'gpt-5.4-mini' });
      if (kind === 'provider') {
        const path = join(root, 'sessions/2026/11/05/checkpoints.jsonl');
        writeFileSync(path, readFileSync(path, 'utf8').replace('pilot-openai', 'another-provider'));
      }
      const config = await read(t, reverse ? [tail, full] : [full, tail]);
      const service = nativeService();
      if (kind === 'legacy') priorStep(service, at(999), 11, 1);
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl }),
        kind === 'legacy' ? /Conflicting native reported/ : /Incomplete owned/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
    });
  }

  for (const zero of [false, true]) for (const changeTurn of [false, true]) {
    for (const layout of ['alone', 'tail', 'prefix', 'both']) for (const first of ['fresh', 'prefix', 'legacy']) {
      test('a reset sequence may reach the original total again, ' + [mode, zero, changeTurn, layout, first], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const total = snapshot(22, 2, 0);
        const start = cumulative(total);
        const decrease = cumulative(snapshot(11, 1, 0), at(2)), last = cumulative(total, at(3));
        if (changeTurn) for (const event of [decrease, last]) {
          event.payload.turn_id = 'turn-2';
          event.payload.model = 'gpt-5.4-mini';
        }
        const events = [start, ...(zero ? [cumulative(snapshot(0, 0, 0), at(1))] : []), decrease, last];
        const prefix = checkpointFixture(t, [start]), tail = checkpointFixture(t, [last]);
        const roots = [checkpointFixture(t, events)];
        if (layout === 'tail' || layout === 'both') roots.push(tail);
        if (layout === 'prefix' || layout === 'both') roots.push(prefix);
        const service = nativeService();
        const refresh = async sources => refreshNoriUsage({ config: await read(t, sources), bounds, now, fetchImpl: service.fetchImpl });
        if (first === 'prefix') assert.equal((await refresh([prefix])).refresh.accepted, 1);
        if (first === 'legacy') priorStep(service, time, 22, 2);
        const result = await refresh(roots);
        assert.deepEqual([result.refresh.accepted, result.refresh.skipped], first === 'fresh' ? [3, 0] : [2, 1]);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 3);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 48);
        service.requests.length = 0;
        await assert.rejects(refresh([tail]), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
      });
    }
    for (const reverse of [false, true]) for (const direct of [false, true]) {
      test('a detached repeat has no proof of a reset, ' + [mode, zero, changeTurn, reverse, direct], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const total = snapshot(22, 2, 0);
        const last = cumulative(total, at(4));
        if (changeTurn) Object.assign(last.payload, { turn_id: 'turn-2', model: 'gpt-5.4-mini' });
        const roots = [checkpointFixture(t, [cumulative(snapshot(33, 3, 0)),
          ...(zero ? [cumulative(snapshot(0, 0, 0), at(1))] : []),
          ...(direct ? [] : [cumulative(snapshot(11, 1, 0), at(2))]), cumulative(total, at(3))]), checkpointFixture(t, [last])];
        const config = await read(t, reverse ? roots.reverse() : roots), service = nativeService();
        await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl }), /Incomplete owned/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
      });
    }
  }

  for (const zero of [false, true]) for (const skew of [-1, 0, 1]) for (const kind of ['advance', 'repeat', 'extra']) {
    const repeat = kind !== 'advance';
    if (repeat && !skew) continue;
    for (const layout of ['local', 'split', 'reverse']) for (const proof of ['none', 'tail', 'forward', 'backward', 'both']) {
      test('opposite ACP joins across a reset require an unambiguous history, ' +
        [mode, zero, skew, layout, proof, kind], async t => {
        const start = cumulative(snapshot(33, 3, 0));
        const shifted = new Date(Date.parse(time) + skew).toISOString();
        const middle = cumulative(snapshot(22, 2, 0), repeat ? time : shifted);
        const a = [start, ...(zero ? [cumulative(snapshot(0, 0, 0))] : []), cumulative(snapshot(11, 1, 0)), middle];
        const b = [middle];
        if (kind === 'extra') b.push(cumulative(snapshot(25, 3, 0)));
        if (repeat) b.push(cumulative(snapshot(33, 3, 0), shifted));
        b.push(start);
        const roots = [checkpointFixture(t, a)];
        if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'second.jsonl', { events: b });
        else roots.push(checkpointFixture(t, b));
        if (proof === 'tail') roots.push(checkpointFixture(t, [start]));
        if (proof === 'both') roots.push(checkpointFixture(t, [...a, ...b.slice(1)]), checkpointFixture(t, [...b, ...a.slice(1)]));
        if (proof === 'forward' || proof === 'backward') {
          const events = proof === 'forward' ? [...a, ...b.slice(1)] : [...b, ...a.slice(1)];
          if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'complete.jsonl', { events });
          else roots.push(checkpointFixture(t, events));
        }
        if (layout === 'reverse') roots.reverse();
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        if (proof === 'none' || proof === 'tail' || proof === 'both') {
          const receipt = await collectNoriUsageSources({ config: await read(t, roots), bounds, readNativePrices: false });
          assert.equal(receipt.coverage.complete, false);
          assert.ok(receipt.rows.every(row => row.in !== 22 && row.in !== 33));
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        const amounts = kind === 'extra' ? [4, 8, 12, 12] : [12, 12, 12];
        amounts.push(proof === 'forward' ? 36 : 24);
        assert.equal((await refresh()).refresh.accepted, amounts.length);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, amounts.length);
        assert.deepEqual([...service.reported.values()].map(r => r.in + r.out).sort((a, b) => a - b), amounts);
      });
    }
  }

  for (const order of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
    for (const zero of [false, true]) for (const repeat of [false, true]) for (const proof of ['none', 'forward', 'backward']) {
      test('three ACP fragments cannot decide the first charge across a reset, ' +
        [mode, order, zero, repeat, proof], async t => {
        const start = cumulative(snapshot(33, 3, 0)), reset = cumulative(snapshot(11, 1, 0));
        const middle = cumulative(snapshot(22, 2, 0));
        const a = [start, ...(zero ? [cumulative(snapshot(0, 0, 0))] : []), reset];
        const b = [reset, middle], c = [middle];
        if (repeat) c.push(cumulative(snapshot(33, 3, 0), new Date(Date.parse(time) - 1).toISOString()));
        c.push(start);
        const roots = [...order].map(key => checkpointFixture(t, { a, b, c }[key]));
        if (proof === 'forward') roots.push(checkpointFixture(t, [...a, middle, ...c.slice(1)]));
        if (proof === 'backward') roots.push(checkpointFixture(t, [...c, ...a.slice(1), middle]));
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        if (proof === 'none') {
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          const receipt = await collectNoriUsageSources({ config: await read(t, roots), bounds, readNativePrices: false });
          assert.equal(receipt.coverage.complete, false);
          assert.ok(receipt.rows.every(row => row.in !== 22 && row.in !== 33));
          return;
        }
        assert.equal((await refresh()).refresh.accepted, 4);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, 4);
        const amounts = [...service.reported.values()].map(row => row.in + row.out).sort((x, y) => x - y);
        assert.deepEqual(amounts, [12, 12, 12, proof === 'forward' ? 36 : 24]);
      });
    }
  }

  for (const zero of [false, true]) for (const reverse of [false, true]) for (const independent of [false, true]) {
    for (const variant of ['alone', 'tail', 'copy', 'prefix', 'mixed', 'third', 'conflict', 'old', 'legacy', 'offset', 'anchored']) {
      test('identical ACP increments after a same-clock reset, ' + [mode, zero, reverse, independent, variant], async t => {
        const half = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
        const segment = [cumulative(half), cumulative(total)];
        const reset = zero ? [cumulative(snapshot(0, 0, 0))] : [];
        const events = [...segment, ...reset, ...segment];
        if (variant === 'third') events.push(...reset, ...segment);
        const count = variant === 'third' ? 6 : 4;
        if (variant === 'mixed') events.unshift(...Array.from({ length: count }, (_, i) => record('actual-' + i, half)));
        const roots = [checkpointFixture(t, events)];
        if (variant === 'copy') roots.push(checkpointFixture(t, events));
        const tail = checkpointFixture(t, [cumulative(snapshot(22, 2, variant === 'conflict' ? 1 : 0))]);
        if (variant !== 'alone') roots.push(tail);
        if (variant === 'offset' || variant === 'anchored') {
          roots.push(checkpointFixture(t, [segment[1], ...reset, ...segment]));
          if (variant === 'anchored') roots.push(checkpointFixture(t, [segment[1], ...reset, ...events]));
        }
        if (independent) codexJournal(roots[0].codexRoots[0].root, 'other.jsonl', {
          thread: 'independent', events: [cumulative(snapshot(44, 4, 0)), cumulative(snapshot(33, 3, 0))],
        });
        if (reverse) roots.reverse();
        const service = nativeService();
        const refresh = async files => refreshNoriUsage({ config: await read(t, files), bounds, now, fetchImpl: service.fetchImpl });
        if (variant === 'legacy' || variant === 'old') priorStep(service, time, 11, 1, variant === 'old' ? [0, 0] : undefined);
        if (variant === 'conflict' || variant === 'legacy' || variant === 'offset') {
          await assert.rejects(refresh(roots), variant === 'legacy' ? /Conflicting native/ : /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        const prior = variant === 'prefix' ? 2 : Number(variant === 'old');
        if (prior === 2) assert.equal((await refresh([checkpointFixture(t, segment)])).refresh.accepted, prior);
        const size = count + Number(variant === 'anchored') + (independent ? 2 : 0);
        assert.equal((await refresh(roots)).refresh.accepted, size - prior);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, size);
        assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), count * 12 + (variant === 'anchored' ? 24 : 0) + (independent ? 84 : 0));
        service.requests.length = 0;
        if (variant === 'anchored') {
          assert.equal((await refresh([tail])).refresh.skipped, 1);
          assert.equal(service.reported.size, size);
        } else {
          await assert.rejects(refresh([tail]), /Conflicting native reported/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
        }
      });
    }
  }

  for (const reverse of [false, true]) for (const split of [false, true]) for (const zero of [false, true]) {
    for (const repeats of [2, 3, 5]) for (const variant of ['short', 'proven', 'copy']) {
      test('overlapping ACP resets need a consistent initial charge, ' + [mode, reverse, split, zero, repeats, variant], async t => {
        const half = cumulative(snapshot(11, 1, 0)), total = cumulative(snapshot(22, 2, 0));
        const origin = cumulative(snapshot(0, 0, 0));
        const events = [half, total, ...(zero ? [origin] : []), half];
        for (let i = 1; i < repeats; i++) events.push(origin, half);
        const base = checkpointFixture(t, events);
        const roots = [base, checkpointFixture(t, [half])];
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        const charged = () => [...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0);
        if (reverse) roots.reverse();
        const size = 2 + repeats;
        assert.equal((await refresh()).refresh.accepted, size);
        assert.equal(charged(), 12 * size);
        service.requests.length = 0;
        const add = (file, events) => {
          if (split) roots.push(checkpointFixture(t, events));
          else codexJournal(base.codexRoots[0].root, file, { events });
        };
        add('short.jsonl', variant === 'copy' ? events : events.slice(1));
        if (variant === 'proven') add('history.jsonl', [total, origin, ...events]);
        if (reverse) roots.reverse();
        if (variant === 'short') {
          await assert.rejects(refresh(), /Incomplete owned/);
          roots.reverse();
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          assert.equal(charged(), 12 * size);
          return;
        }
        const extra = Number(variant === 'proven');
        assert.equal((await refresh()).refresh.accepted, extra);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, size + extra);
        assert.equal(charged(), 12 * size + 24 * extra);
      });
    }
  }

  for (const reverse of [false, true]) for (const split of [false, true]) {
    for (const [history, offset] of [[[1, 2, 0, 2], 1], [[1, 0, 1, 2, 1], 3], [[3, 1, 2, 1], 2], [[2, 1, 3, 1], 2]]) {
      test('an ACP suffix cannot charge its first total across shifted resets, ' + [mode, reverse, split, history], async t => {
        const events = history.map(n => cumulative(snapshot(n * 11, n, 0)));
        const base = checkpointFixture(t, events), roots = [base, checkpointFixture(t, [events.at(-1)])];
        if (split) roots.push(checkpointFixture(t, events.slice(offset)));
        else codexJournal(base.codexRoots[0].root, 'short.jsonl', { events: events.slice(offset) });
        if (reverse) roots.reverse();
        const service = nativeService();
        const config = await read(t, roots);
        await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl }), /Incomplete owned/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
      });
    }
  }

  for (const order of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
    for (const skew of [-1, 0, 1]) for (const variant of ['short', 'copy', 'proven']) {
      test('ACP reset ownership survives a different local cutoff, ' + [mode, order, skew, variant], async t => {
        const half = cumulative(snapshot(11, 1, 0)), total = cumulative(snapshot(22, 2, 0));
        const zero = cumulative(snapshot(0, 0, 0), new Date(Date.parse(time) + skew).toISOString());
        const events = [half, total, zero, total];
        const files = {
          a: checkpointFixture(t, events),
          b: checkpointFixture(t, variant === 'copy' ? events : events.slice(1)),
          c: checkpointFixture(t, [total]),
        };
        const roots = [...order].map(key => files[key]);
        const service = nativeService();
        const refresh = async configs => refreshNoriUsage({ config: await read(t, configs), bounds, now, fetchImpl: service.fetchImpl });
        const charged = () => [...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0);
        assert.equal((await refresh([files.a, files.c])).refresh.accepted, 3);
        assert.equal(charged(), 48);
        service.requests.length = 0;
        if (variant === 'short') {
          await assert.rejects(refresh(roots), /Incomplete owned/);
          await assert.rejects(refresh(roots.reverse()), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          assert.equal(charged(), 48);
          return;
        }
        const extra = Number(variant === 'proven');
        if (extra) roots.push(checkpointFixture(t, [...events, zero, total]));
        assert.equal((await refresh(roots)).refresh.accepted, extra);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 3 + extra);
        assert.equal(charged(), 48 + extra * 24);
      });
    }
  }

  for (const order of ['ab', 'ba', 'abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
    for (const skew of [-1, 1]) for (const kind of ['cycle', 'charged', 'only', 'valid']) {
      test('ACP repeated observations cannot remove both starting charges, ' + [mode, order, skew, kind], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const total = snapshot(22, 2, 0);
        const events = [cumulative(total), cumulative(total, at(skew)), cumulative(total, at(kind === 'valid' ? 2 : 0))];
        if (kind !== 'only') events.push(cumulative(snapshot(33, 3, 0), at(3)));
        const files = {
          a: checkpointFixture(t, events),
          b: checkpointFixture(t, events.slice(1)),
          c: checkpointFixture(t, [events.at(-1)]),
        };
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        const roots = [...order].map(key => files[key]);
        const charged = () => [...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0);
        if (kind === 'valid') {
          assert.equal((await refresh(roots)).refresh.accepted, 2);
          assert.equal((await refresh(roots.reverse())).refresh.skipped, 2);
          assert.equal(charged(), 36);
          return;
        }
        if (kind === 'charged') assert.equal((await refresh([files.a, files.c])).refresh.accepted, 2);
        service.requests.length = 0;
        await assert.rejects(refresh(roots), /Incomplete owned/);
        await assert.rejects(refresh(roots.reverse()), /Incomplete owned/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal(charged(), kind === 'charged' ? 36 : 0);
        const receipt = await collectNoriUsageSources({ config: await read(t, roots), bounds, now, readNativePrices: false });
        assert.equal(receipt.coverage.complete, false);
        assert.deepEqual(receipt.rows, []);
      });
    }
  }

  for (const order of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
    for (const midnight of [false, true]) for (const cycle of [false, true]) {
      test('ACP repeated totals across three files require an acyclic order, ' + [mode, order, midnight, cycle], async t => {
        const start = midnight ? Date.parse(bounds.start) : Date.parse(time);
        const point = ms => cumulative(snapshot(22, 2, 0), new Date(start + ms).toISOString());
        const files = {
          a: checkpointFixture(t, [point(0), point(midnight ? -1 : 1)]),
          b: checkpointFixture(t, [point(midnight ? -1 : 1), point(2)]),
          c: checkpointFixture(t, [point(2), point(cycle ? 0 : 3)]),
        };
        codexJournal(files.a.codexRoots[0].root, 'independent.jsonl', {
          thread: 'independent', events: [cumulative(snapshot(44, 4, 0))],
        });
        const service = nativeService();
        const config = await read(t, [...order].map(key => files[key]));
        const refresh = refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
        if (cycle) {
          await assert.rejects(refresh, /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          const receipt = await collectNoriUsageSources({ config, bounds, now, readNativePrices: false });
          assert.deepEqual(receipt.rows.map(row => row.in), [44]);
        } else {
          assert.equal((await refresh).refresh.accepted, 2);
          assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), 72);
        }
      });
    }
  }

  for (const order of ['ab', 'ba', 'abcd', 'abdc', 'acbd', 'acdb', 'adbc', 'adcb', 'bacd', 'badc', 'bcad', 'bcda', 'bdac', 'bdca',
    'cabd', 'cadb', 'cbad', 'cbda', 'cdab', 'cdba', 'dabc', 'dacb', 'dbac', 'dbca', 'dcab', 'dcba']) {
    for (const alternate of order.length === 2 ? [true] : [false, true]) for (const proof of ['none', 'lower', 'higher', 'both']) {
      test('a circular ACP history needs a proven start, ' + [mode, order, alternate, proof], async t => {
        const [one, two, three, four] = [1, 2, 3, 4].map(n => cumulative(snapshot(11 * n, n, 0)));
        const lower = alternate ? [three, two, four, one, three] : [two, four, three, one, two];
        const higher = alternate ? [four, one, three, two, four] : [four, three, one, two, four];
        const files = order.length === 2 ? { a: lower.slice(0, 3), b: lower.slice(2) }
          : { a: lower.slice(0, 2), b: lower.slice(1, 3), c: lower.slice(2, 4), d: lower.slice(3) };
        const roots = [...order].map(key => checkpointFixture(t, files[key]));
        if (proof === 'lower' || proof === 'both') roots.push(checkpointFixture(t, lower));
        if (proof === 'higher' || proof === 'both') roots.push(checkpointFixture(t, higher));
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        if (proof === 'none' || proof === 'both') {
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          const receipt = await collectNoriUsageSources({ config: await read(t, roots), bounds, readNativePrices: false });
          assert.equal(receipt.coverage.complete, false);
          assert.ok(receipt.rows.every(row => row.in !== 44 && (!alternate || row.in !== 33)));
          return;
        }
        assert.equal((await refresh()).refresh.accepted, 5);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, 5);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), proof === 'higher' ? 132 : alternate ? 120 : 108);
      });
    }
  }

  for (const history of ['start', 'resume', 'advance']) for (const zero of [false, true])
    for (const reverse of [false, true]) for (const variant of ['same-turn', 'other-turn', 'same-time']) {
    test('a copied reset connects the earlier and later parts of the sequence, ' + [mode, zero, reverse, variant, history], async t => {
      const resumed = history !== 'start';
      const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
      const start = cumulative(snapshot(33, 3, 0));
      const reset = cumulative(snapshot(11, 1, 0), at(2));
      const later = [cumulative(snapshot(22, 2, 0), at(3)), cumulative(snapshot(33, 3, 0), variant === 'same-time' ? time : at(4))];
      if (variant === 'other-turn') for (const event of later) Object.assign(event.payload, { turn_id: 'turn-2', model: 'gpt-5.4-mini' });
      const middle = cumulative(snapshot(44, 4, 0), at(1));
      const extra = history === 'advance' ? [cumulative(snapshot(55, 5, 0), at(1))] : [];
      const segment = [resumed ? middle : start, ...extra, ...(zero ? [cumulative(snapshot(0, 0, 0), at(1))] : []), reset];
      const roots = [checkpointFixture(t, segment),
        checkpointFixture(t, [reset, ...later]), checkpointFixture(t, [later.at(-1)])];
      if (resumed) roots.unshift(checkpointFixture(t, [start, middle]));
      if (reverse) roots.reverse();
      const service = nativeService();
      const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
      const count = (resumed ? 5 : 4) + extra.length;
      if (resumed && variant === 'same-time') {
        // The final (33,3) also starts the (33,3) → (44,4) fragment.
        // Either order fits, even with the standalone (33,3) copy.
        await assert.rejects(refresh(), /Incomplete owned/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        const other = nativeService();
        const opposite = [...roots, checkpointFixture(t, [...segment, ...later, middle])];
        const config = await read(t, opposite);
        assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl: other.fetchImpl })).refresh.accepted, count);
        const retry = await read(t, opposite.reverse());
        assert.equal((await refreshNoriUsage({ config: retry, bounds, now, fetchImpl: other.fetchImpl })).refresh.skipped, count);
        assert.equal([...other.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 96 + extra.length * 12);
        roots.push(checkpointFixture(t, [start, ...segment, ...later]));
      }
      assert.equal((await refresh()).refresh.accepted, count);
      roots.reverse();
      assert.equal((await refresh()).refresh.skipped, count);
      assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), (resumed ? 84 : 72) + extra.length * 12);
    });
  }

  for (const skew of [0, 1, -1]) for (const twice of [false, true]) {
    for (const reverse of [false, true]) for (const copy of [false, true]) {
      test('mixed journals preserve the first charge across a shared reset, ' + [mode, skew, twice, reverse, copy], async t => {
        const total = snapshot(22, 2, 0), shared = snapshot(11, 1, 0), small = snapshot(4, 1, 0);
        const end = new Date(Date.parse(time) + skew).toISOString();
        const last = cumulative(total, end);
        const a = [record('first', total), cumulative(total), record('second', shared), cumulative(shared)];
        const b = [cumulative(shared), ...(twice ? [record('third', small), cumulative(small)] : []),
          { ...record('last', twice ? snapshot(18, 1, 0) : shared), timestamp: end }, last];
        const root = checkpointFixture(t, reverse ? b : a);
        codexJournal(root.codexRoots[0].root, 'second.jsonl', { events: reverse ? a : b });
        if (copy) codexJournal(root.codexRoots[0].root, 'tail.jsonl', { events: [last] });
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
        const count = twice ? 4 : 3;
        assert.equal((await refresh()).refresh.accepted, count);
        assert.equal((await refresh()).refresh.skipped, count);
        assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), twice ? 60 : 48);
        service.requests.length = 0;
        const rotated = await read(t, [checkpointFixture(t, [last])]);
        await assert.rejects(refreshNoriUsage({ config: rotated, bounds, now, fetchImpl: service.fetchImpl }),
          /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal((await refresh()).refresh.skipped, count);
      });
    }
  }

  for (const skew of [-1, 0, 1]) for (const input of [11, 4]) for (const reverse of [false, true]) {
    for (const copy of [false, true]) for (const layout of ['shared', 'repeat', 'append', 'bridge']) {
      test('a copied ordinary step still precedes a mixed reset on rotation, ' + [mode, skew, input, reverse, copy, layout], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0), reset = snapshot(input, 1, 0);
        const earlier = cumulative(total, at(1500)), shared = cumulative(total, at(2000));
        const repeated = layout === 'repeat' || layout === 'bridge';
        const last = cumulative(reset, at((repeated ? 1500 : 2000) + skew));
        const a = [record('one', usage), cumulative(usage), { ...record('two', usage), timestamp: at(1000) },
          ...(repeated ? [earlier] : []), ...(layout === 'bridge' ? [] : [shared])];
        const b = [shared, { ...record('three', reset), timestamp: at(2001) }, last];
        const service = nativeService();
        const refresh = async root => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
        if (layout === 'append') assert.equal((await refresh(checkpointFixture(t, a))).refresh.accepted, 2);
        const root = checkpointFixture(t, reverse ? b : a);
        codexJournal(root.codexRoots[0].root, 'second.jsonl', { events: reverse ? a : b });
        if (layout === 'bridge') codexJournal(root.codexRoots[0].root, 'middle.jsonl', { events: [earlier, shared] });
        if (copy) codexJournal(root.codexRoots[0].root, 'tail.jsonl', { events: [last] });
        assert.equal((await refresh(root)).refresh.accepted, layout === 'append' ? 1 : 3);
        assert.equal((await refresh(root)).refresh.skipped, 3);
        service.requests.length = 0;
        await assert.rejects(refresh(checkpointFixture(t, [last])), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal((await refresh(root)).refresh.skipped, 3);
        assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), 25 + input);
      });
    }
  }

  for (const reverse of [false, true]) for (const change of ['missing', 'extra', 'model', 'reasoning']) {
    test('mixed journals still reject disputed usage across a shared reset, ' + [mode, reverse, change], async t => {
      const total = snapshot(22, 2, 0), shared = snapshot(11, 1, 0);
      const last = structuredClone(shared);
      if (change === 'missing') delete last.output_tokens;
      if (change === 'extra') last.input_tokens++;
      const a = [record('first', total), cumulative(total), record('second', shared), cumulative(shared)];
      const b = [cumulative(shared), record('last', last), cumulative(total)];
      const root = checkpointFixture(t, reverse ? b : a);
      codexJournal(root.codexRoots[0].root, 'second.jsonl', { events: reverse ? a : b });
      codexJournal(root.codexRoots[0].root, 'tail.jsonl', {
        events: [cumulative(snapshot(22, 2, change === 'reasoning' ? 1 : 0))],
        model: change === 'model' ? 'another-model' : 'gpt-5.4-mini',
      });
      const service = nativeService(), config = await read(t, [root]);
      await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl }), /Incomplete owned/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
    });
  }

  for (const zero of [false, true]) for (const layout of ['local', 'mixed', 'split', 'reverse']) {
    for (const advance of [false, true]) for (const skew of [-1, 0, 1])
      for (const variant of ['alone', 'tail', 'conflict', 'prior']) {
      if (layout === 'mixed' && variant === 'prior') continue;
      test('a repeated checkpoint bridges two files across a real reset, ' + [mode, zero, layout, advance, skew, variant], async t => {
        const total = snapshot(22, 2, 0);
        const shared = cumulative(total, new Date(Date.parse(time) + skew).toISOString());
        const prefix = [cumulative(total), shared], suffix = [shared];
        if (advance) suffix.push(cumulative(snapshot(33, 3, 0)));
        if (zero) suffix.push(cumulative(snapshot(0, 0, 0)));
        suffix.push(cumulative(snapshot(11, 1, 0)), cumulative(total));
        if (layout === 'mixed') {
          prefix.unshift(record('first', total));
          if (advance) suffix.unshift(record('extra', snapshot(11, 1, 0)));
          suffix.unshift(record('second', snapshot(11, 1, 0)), record('third', snapshot(11, 1, 0)));
        }
        if (variant === 'conflict') suffix[0] = cumulative(snapshot(22, 2, 1), shared.timestamp);
        const roots = [checkpointFixture(t, prefix)];
        if (layout === 'local' || layout === 'mixed') codexJournal(roots[0].codexRoots[0].root, 'second.jsonl', { events: suffix });
        else roots.push(checkpointFixture(t, suffix));
        if (variant === 'tail') roots.push(checkpointFixture(t, [suffix.at(-1)]));
        if (layout === 'reverse') roots.reverse();
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        if (variant === 'conflict') {
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        if (variant === 'prior') priorStep(service, time, 22, 2, [0, 0]);
        const expected = advance ? [12, 12, 12, 24] : [12, 12, 24];
        assert.equal((await refresh()).refresh.accepted, expected.length - Number(variant === 'prior'));
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, expected.length);
        assert.deepEqual([...service.reported.values()].map(r => r.in + r.out).sort((a, b) => a - b), expected);
      });
    }
  }

  for (const zero of [false, true]) for (const layout of ['local', 'split']) {
    for (const skew of [-1, 0, 1]) for (const extra of [false, true]) {
      test('a repeated checkpoint bridges three files across a real reset, ' + [mode, zero, layout, skew, extra], async t => {
        const total = snapshot(22, 2, 0);
        const shared = cumulative(total, new Date(Date.parse(time) + skew).toISOString());
        const prefix = [cumulative(total), shared], suffix = [shared];
        if (zero) suffix.push(cumulative(snapshot(0, 0, 0)));
        suffix.push(cumulative(snapshot(11, 1, 0)), cumulative(total));
        const middle = cumulative(total, new Date(Date.parse(time) + 12).toISOString());
        suffix[0] = middle;
        const roots = [checkpointFixture(t, prefix)];
        if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'second.jsonl', { events: suffix });
        else roots.push(checkpointFixture(t, suffix));
        roots.push(checkpointFixture(t, [shared, middle]));
        if (extra) roots.push(checkpointFixture(t, [suffix.at(-1)]));
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        // An independent export of prefix + suffix has already merged
        // the initial row before seeing the middle file's observation.
        if (layout === 'local' && skew && (mode === 'daily' || mode === 'wide')) {
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        assert.equal((await refresh()).refresh.accepted, 3);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, 3);
        assert.deepEqual([...service.reported.values()].map(r => r.in + r.out).sort((a, b) => a - b), [12, 12, 24]);
      });
    }
  }

  for (const zero of [false, true]) for (const layout of ['single', 'split', 'reverse']) {
    for (const skew of [-1, 0, 1]) for (const before of [false, true]) for (const mixed of [false, true]) {
      test('same-clock repeats belong to their own increment across a reset, ' +
        [mode, zero, layout, skew, before, mixed], async t => {
        const observed = new Date(Date.parse(time) + skew).toISOString();
        const total = snapshot(22, 2, 0), half = snapshot(11, 1, 0);
        const events = [cumulative(total)];
        if (before) events.push(cumulative(total, observed));
        if (zero) events.push(cumulative(snapshot(0, 0, 0)));
        events.push(cumulative(half), cumulative(total), cumulative(total, observed));
        if (mixed) events.unshift(record('first', total), record('second', half), record('third', half));
        const roots = [checkpointFixture(t, events)];
        if (layout !== 'single') roots.push(checkpointFixture(t, [events.at(-1)]));
        if (layout === 'reverse') roots.reverse();
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        assert.equal((await refresh()).refresh.accepted, 3);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, 3);
        assert.deepEqual([...service.reported.values()].map(r => r.in + r.out).sort((a, b) => a - b), [12, 12, 24]);
      });
    }
  }

  for (const skew of [-1, 0, 1]) for (const zero of [false, true]) for (const variant of ['distinct', 'reasoning', 'cache', 'model']) {
    test('same-clock repeat evidence stays within the reset sequence, ' + [mode, skew, zero, variant], async t => {
      const observed = new Date(Date.parse(time) + skew).toISOString();
      const initial = { ...snapshot(22, 2, 0), cached_input_tokens: 0 };
      const final = { ...snapshot(22, 2, 1), cached_input_tokens: 3 };
      const repeat = cumulative({ ...final }, observed);
      if (variant === 'reasoning') repeat.payload.info.total_token_usage.reasoning_output_tokens = 0;
      if (variant === 'cache') repeat.payload.info.total_token_usage.cached_input_tokens = 2;
      if (variant === 'model') repeat.payload.model = 'other-model';
      const events = [cumulative(initial), cumulative(initial, observed)];
      if (zero) events.push(cumulative(snapshot(0, 0, 0)));
      events.push(cumulative({ ...snapshot(11, 1, 0), cached_input_tokens: 0 }), cumulative(final), repeat);
      const root = checkpointFixture(t, events);
      const service = nativeService();
      const refresh = async () => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
      if (variant !== 'distinct') {
        await assert.rejects(refresh(), /Incomplete owned/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        return;
      }
      assert.equal((await refresh()).refresh.accepted, 3);
      assert.equal((await refresh()).refresh.skipped, 3);
      assert.deepEqual([...service.reported.values()].map(r => [r.in, r.cache_read, r.reasoning]).sort(),
        [[22, 0, 0], [11, 0, 0], [8, 3, 1]].sort());
    });
  }

  for (const skew of [0, 1, -1]) for (const zero of [false, true]) {
    for (const layout of ['single', 'local', 'split', 'reverse']) for (const copy of [false, true]) {
      test('an initial total survives two linked resets at the same clock, ' + [mode, skew, zero, layout, copy], async t => {
        const total = snapshot(22, 2, 0), shared = cumulative(snapshot(11, 1, 0));
        const last = cumulative(total, new Date(Date.parse(time) + skew).toISOString());
        const zeros = () => zero ? [cumulative(snapshot(0, 0, 0))] : [];
        const prefix = [cumulative(total), ...zeros(), shared];
        const suffix = [shared, ...zeros(), cumulative(snapshot(4, 1, 0)), last];
        if (layout === 'single') prefix.push(...suffix.slice(1));
        const roots = [checkpointFixture(t, prefix)];
        if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'second.jsonl', { events: suffix });
        if (layout === 'split' || layout === 'reverse') roots.push(checkpointFixture(t, suffix));
        if (copy) roots.push(checkpointFixture(t, [last]));
        if (layout === 'reverse') roots.reverse();
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        assert.equal((await refresh()).refresh.accepted, 4);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, 4);
        assert.deepEqual([...service.reported.values()].map(row => row.in + row.out).sort((a, b) => a - b), [5, 12, 19, 24]);
      });
    }
  }

  for (const order of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
    for (const history of ['legacy', 'later', 'gap', 'branch']) {
      test('reset ancestry across three journals requires an exact path, ' + [mode, order, history], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const total = snapshot(22, 2, 0), shared = cumulative(snapshot(11, 1, 0));
        const bridge = cumulative(snapshot(4, 1, 0));
        const last = cumulative(total, at(1));
        const journals = {
          a: checkpointFixture(t, [cumulative(total), shared]),
          b: checkpointFixture(t, [shared, cumulative(snapshot(15, 2, 0)), bridge]),
          c: checkpointFixture(t, [history === 'gap' ? { ...bridge, timestamp: at(-1) } : bridge,
            cumulative(snapshot(3, 1, 0)), last]),
        };
        const roots = [...order].map(key => journals[key]);
        const service = nativeService();
        const refresh = async files => refreshNoriUsage({ config: await read(t, files), bounds, now, fetchImpl: service.fetchImpl });
        if (history === 'branch') roots.push(checkpointFixture(t, [shared, cumulative(snapshot(7, 1, 0))]));
        if (history === 'branch' || history === 'gap') {
          await assert.rejects(refresh(roots), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        if (history === 'legacy') priorStep(service, time, 22, 2);
        else assert.equal((await refresh([journals.c])).refresh.accepted, 3);
        const result = await refresh(roots);
        assert.equal(result.refresh.accepted, history === 'legacy' ? 5 : 3);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 6);
        assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), 70);
      });
    }
  }

  for (const zero of [false, true]) for (const repeat of [false, true]) {
    for (const mixed of [false, true]) for (const layout of ['alone', 'local', 'split']) {
      test('the pre-reset observation shares a clock with the final copy, ' + [mode, zero, repeat, mixed, layout], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const total = snapshot(22, 2, 0), increment = snapshot(11, 1, 0);
        const start = cumulative(total);
        const events = [start, ...(zero ? [cumulative(snapshot(0, 0, 0), at(1))] : []),
          cumulative(increment, at(2)), ...(repeat ? [cumulative(total, at(3))] : []), cumulative(total)];
        if (mixed) events.push(record('first', total), { ...record('second', increment), timestamp: at(2) },
          { ...record('third', increment), timestamp: at(3) });
        const full = checkpointFixture(t, events), roots = [full];
        if (layout === 'local') codexJournal(full.codexRoots[0].root, 'tail.jsonl', { events: [start] });
        if (layout === 'split') roots.push(checkpointFixture(t, [start]));
        const service = nativeService();
        const refresh = async () => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        if (mixed && zero && !repeat) {
          // The only closing snapshot is dated before the explicit
          // zero, but the matching response belongs to the other side.
          // As on the baseline, do not move calls across that boundary.
          await assert.rejects(refresh(), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        assert.equal((await refresh()).refresh.accepted, 3);
        roots.reverse();
        assert.equal((await refresh()).refresh.skipped, 3);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 48);
      });
    }
  }

  for (const zero of [false, true]) for (const reverse of [false, true]) {
    for (const copy of [false, true]) for (const history of ['matched', 'legacy', 'different']) {
      test('restore pre-reset history after the later sequence was charged, ' + [mode, zero, reverse, copy, history], async t => {
        const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
        const total = snapshot(22, 2, 0), increment = snapshot(11, 1, 0);
        const reset = cumulative(increment, at(2)), last = cumulative(total, at(3));
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        if (history === 'legacy') {
          priorStep(service, at(2), 11, 1);
          priorStep(service, at(3), 11, 1);
        } else {
          const suffix = checkpointFixture(t, [reset, history === 'different' ? cumulative(total, at(4)) : last]);
          assert.equal((await refresh([suffix])).refresh.accepted, 2);
        }
        const full = checkpointFixture(t, [cumulative(total), ...(zero ? [cumulative(snapshot(0, 0, 0), at(1))] : []), reset, last]);
        const roots = copy ? [full, checkpointFixture(t, [last])] : [full];
        if (reverse) roots.reverse();
        service.requests.length = 0;
        if (history === 'different') {
          await assert.rejects(refresh(roots), /Conflicting native reported/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        const result = await refresh(roots);
        assert.deepEqual([result.refresh.accepted, result.refresh.skipped], [1, 2]);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 3);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 48);
      });
    }
  }

  for (const mixed of [true, false]) for (const reverse of [false, true]) {
    for (const offset of [-2000, -1, 0, 1]) for (const first of ['together', 'earlier', 'later']) {
      test('separate roots meet at a known reset boundary, ' + [mode, mixed, reverse, offset, first], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
        const second = event => ({ ...event, payload: { ...event.payload, turn_id: 'turn-2', model: 'gpt-5.4-mini' } });
        const reset = checkpointFixture(t, [cumulative(snapshot(33, 3, 0), at(1000)), cumulative(snapshot(0, 0, 0), at(2000)),
          second(cumulative(usage, at(3000))), second(cumulative(total, at(4000))),
          ...(mixed ? [second({ ...record('a', usage), timestamp: at(3001) }),
            second({ ...record('b', usage), timestamp: at(4001) })] : [])]);
        const earlier = checkpointFixture(t, [cumulative(total, at(2000 + offset))]);
        const service = nativeService();
        const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
        const count = first === 'earlier' ? 1 : first === 'later' ? 3 : 0;
        if (count) assert.equal((await refresh([first === 'earlier' ? earlier : reset])).refresh.accepted, count);
        service.requests.length = 0;
        const roots = reverse ? [earlier, reset] : [reset, earlier];
        if (offset >= 0) {
          await assert.rejects(refresh(roots), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          return;
        }
        const result = await refresh(roots);
        assert.deepEqual([result.refresh.accepted, result.refresh.skipped], [4 - count, count]);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 4);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), 84);
      });
    }
  }

  for (const reverse of [false, true]) for (const earlier of [false, true]) for (const mixed of [false, true]) {
    test('a previously charged reset keeps the earliest boundary, ' + [mode, reverse, earlier, mixed], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const second = event => ({ ...event, payload: { ...event.payload, turn_id: 'turn-2', model: 'gpt-5.4-mini' } });
      const reset = ms => checkpointFixture(t, [cumulative(snapshot(33, 3, 0), at(1000)), cumulative(snapshot(0, 0, 0), at(ms)),
        second(cumulative(usage, at(3000))), second(cumulative(total, at(4000))),
        ...(mixed ? [second({ ...record('a', usage), timestamp: at(3001) }),
          second({ ...record('b', usage), timestamp: at(4001) })] : [])]);
      const service = nativeService();
      const refresh = async roots => refreshNoriUsage({ config: await read(t, roots), bounds, now, fetchImpl: service.fetchImpl });
      assert.equal((await refresh([reset(2000)])).refresh.accepted, 3);
      const roots = [reset(2500), checkpointFixture(t, [cumulative(total, at(earlier ? 1999 : 2000))])];
      if (reverse) roots.reverse();
      service.requests.length = 0;
      if (earlier) {
        assert.equal((await refresh(roots)).refresh.accepted, 1);
        assert.equal((await refresh(roots.reverse())).refresh.skipped, 4);
      } else {
        await assert.rejects(refresh(roots), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
      }
    });
  }

  for (const reverse of [false, true]) for (const layout of ['alone', 'local', 'split']) {
    for (const reset of ['none', 'zero', 'decrease']) for (const repeat of [false, true]) {
      test('mixed charges survive removal of calls with cumulative history intact, ' +
          [mode, reverse, layout, reset, repeat], async t => {
        const at = ms => new Date(Date.parse(time) + ms).toISOString();
        const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
        const earlier = cumulative(snapshot(33, 3, 0), at(-2000));
        earlier.payload.turn_id = 'prior';
        earlier.payload.model = 'gpt-5.4-mini';
        const checkpoints = [...(reset === 'none' ? [] : [earlier]),
          ...(reset === 'zero' ? [cumulative(snapshot(0, 0, 0), at(-1000))] : []),
          cumulative(usage), cumulative(total, at(1000)), ...(repeat ? [cumulative(total, at(999))] : [])];
        const records = [record('first', usage), { ...record('second', usage), timestamp: at(repeat ? 1001 : 1000) }];
        const tail = checkpointFixture(t, [checkpoints.at(-1)]);
        const service = nativeService();
        const refresh = async (mixed, flip) => {
          const full = checkpointFixture(t, [...(mixed ? records : []), ...checkpoints]);
          const roots = [full];
          if (layout === 'local') codexJournal(full.codexRoots[0].root, 'tail.jsonl', { events: [checkpoints.at(-1)] });
          if (layout === 'split') roots.push(tail);
          const config = await read(t, flip ? roots.reverse() : roots);
          return refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
        };
        const count = reset === 'none' ? 2 : 3;
        assert.equal((await refresh(true, reverse)).refresh.accepted, count);
        service.requests.length = 0;
        await assert.rejects(refresh(false, !reverse), /Conflicting native reported/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
        assert.equal((await refresh(true, !reverse)).refresh.skipped, count);
        assert.equal([...service.reported.values()].reduce((sum, row) => sum + row.in + row.out, 0), count === 2 ? 24 : 60);
      });
    }
  }

  for (const zero of [false, true]) for (const reverse of [false, true]) {
    test('equal totals in an independent sequence after mixed charges, ' + [mode, zero, reverse], async t => {
      const at = ms => new Date(Date.parse(time) + ms).toISOString();
      const usage = snapshot(11, 1, 0), total = snapshot(22, 2, 0);
      const mixed = checkpointFixture(t, [record('first', usage), { ...record('second', usage), timestamp: at(1000) },
        cumulative(usage), cumulative(total, at(1000))]);
      const later = checkpointFixture(t, [cumulative(snapshot(33, 3, 0), at(2000)),
        ...(zero ? [cumulative(snapshot(0, 0, 0), at(3000))] : []),
        cumulative(usage, at(4000)), cumulative(total, at(5000))]);
      const service = nativeService();
      const refresh = async root => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
      const roots = reverse ? [later, mixed] : [mixed, later];
      for (const root of roots) assert.equal((await refresh(root)).refresh.accepted, root === mixed ? 2 : 3);
      for (const root of roots) assert.equal((await refresh(root)).refresh.skipped, root === mixed ? 2 : 3);
      assert.equal(service.reported.size, 5);
    });
  }

  for (const gap of [3600000, 25 * 3600000 - 1, 25 * 3600000, 25 * 3600000 + 1]) {
    for (const layout of ['alone', 'copy', 'reverse']) for (const mixed of [false, true]) for (const laterFirst of [false, true]) {
      test('equal daily totals separated by an overnight reset, ' + [mode, gap, layout, mixed, laterFirst], async t => {
        const early = calendarDayBounds({ date: gap < 86400000 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
        const usage = snapshot(8, 2, 0), last = cumulative(usage, at(gap));
        const events = [cumulative(usage, at(-1800000)), cumulative(snapshot(0, 0, 0), at(-900000)), last];
        if (mixed) events.push({ ...record('after-reset', usage), timestamp: at(gap) });
        const roots = [checkpointFixture(t, events)];
        if (layout !== 'alone') roots.push(checkpointFixture(t, [last]));
        if (layout === 'reverse') roots.reverse();
        const service = nativeService();
        const refresh = async day => refreshNoriUsage({ config: await read(t, roots, day), bounds: day, now, fetchImpl: service.fetchImpl });
        const days = laterFirst ? [bounds, early] : [early, bounds];
        for (const day of days) assert.equal((await refresh(day)).refresh.accepted, 1);
        roots.reverse();
        for (const day of days) assert.equal((await refresh(day)).refresh.skipped, 1);
        assert.deepEqual([...service.reported.values()].map(row => [row.t, row.in, row.out]).sort(),
          [[at(-1800000), 8, 2], [at(gap), 8, 2]]);
      });
    }
  }

  for (const side of [-1, 1]) for (const reverse of [false, true]) for (const repeated of [false, true]) {
    test('neighboring suffix keys round-trip alongside an independent thread, ' + [mode, side, reverse, repeated], async t => {
      const at = ms => new Date(Date.parse(side < 0 ? bounds.start : bounds.end) + side * 3000 + ms).toISOString();
      const total = snapshot(22, 2, 0), last = cumulative(total, at(0));
      const full = [cumulative(snapshot(11, 1, 0), at(-2000)), ...(repeated ? [cumulative(total, at(-1000))] : []), last];
      const root = checkpointFixture(t, reverse ? [last] : full);
      const dir = root.codexRoots[0].root;
      codexJournal(dir, 'second.jsonl', { events: reverse ? full : [last] });
      codexJournal(dir, 'independent.jsonl', { thread: 'independent', events: [cumulative(snapshot(33, 3, 0))] });
      const service = nativeService();
      const refresh = async () => refreshNoriUsage({ config: await read(t, [root]), bounds, now, fetchImpl: service.fetchImpl });
      assert.equal((await refresh()).refresh.accepted, 1);
      assert.equal((await refresh()).refresh.skipped, 1);
      assert.deepEqual([...service.reported.values()].map(row => row.in + row.out), [36]);
    });
  }

  for (const gap of [1000, 25 * 3600000 - 1, 25 * 3600000, 25 * 3600000 + 1]) {
    for (const layout of ['local', 'split', 'reverse', 'repeat', 'repeat-reverse']) for (const zero of [false, true]) for (const laterFirst of [false, true]) {
      test('an ordinary checkpoint copy connects an overnight reset, ' + [mode, gap, layout, zero, laterFirst], async t => {
        const early = calendarDayBounds({ date: gap < 86400000 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
        const total = snapshot(22, 2, 0), shared = cumulative(snapshot(33, 3, 0), at(-2000));
        const repeated = layout.startsWith('repeat');
        const prefix = [cumulative(total, at(-4000)), repeated ? cumulative(snapshot(33, 3, 0), at(-3000)) : shared];
        const suffix = [shared, ...(zero ? [cumulative(snapshot(0, 0, 0), at(-1000))] : []), cumulative(total, at(gap))];
        const roots = [checkpointFixture(t, prefix)];
        if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'continuation.jsonl', { events: suffix });
        else roots.push(checkpointFixture(t, suffix));
        if (repeated) roots.push(checkpointFixture(t, [prefix[1], shared]));
        if (layout.endsWith('reverse')) roots.reverse();
        const service = nativeService();
        const refresh = async day => refreshNoriUsage({ config: await read(t, roots, day), bounds: day, now, fetchImpl: service.fetchImpl });
        const days = laterFirst ? [bounds, early] : [early, bounds];
        for (const day of days) assert.equal((await refresh(day)).refresh.accepted, day === early ? 2 : 1);
        roots.reverse();
        for (const day of days) assert.equal((await refresh(day)).refresh.skipped, day === early ? 2 : 1);
        assert.deepEqual([...service.reported.values()].map(row => row.in + row.out).sort((a, b) => a - b), [12, 24, 24]);
      });
    }
  }

  for (const gap of [1000, 25 * 3600000 - 1, 25 * 3600000, 25 * 3600000 + 1]) {
    for (const layout of ['local', 'split', 'reverse']) for (const zero of [false, true]) for (const laterFirst of [false, true]) {
      test('a copied reset step continues on another date, ' + [mode, gap, layout, zero, laterFirst], async t => {
        const early = calendarDayBounds({ date: gap < 86400000 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
        const total = snapshot(22, 2, 0), shared = cumulative(snapshot(11, 1, 0), at(gap));
        const prefix = [cumulative(total, at(-3000)), ...(zero ? [cumulative(snapshot(0, 0, 0), at(-2000))] : []), shared];
        const suffix = [shared, cumulative(total, at(gap + 1000))];
        const roots = [checkpointFixture(t, prefix)];
        if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'continuation.jsonl', { events: suffix });
        else roots.push(checkpointFixture(t, suffix));
        if (layout === 'reverse') roots.reverse();
        const service = nativeService();
        const refresh = async day => refreshNoriUsage({ config: await read(t, roots, day), bounds: day, now, fetchImpl: service.fetchImpl });
        const days = laterFirst ? [bounds, early] : [early, bounds];
        for (const day of days) assert.equal((await refresh(day)).refresh.accepted, day === early ? 1 : 2);
        roots.reverse();
        for (const day of days) assert.equal((await refresh(day)).refresh.skipped, day === early ? 1 : 2);
        assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), 48);
      });
    }
  }

  for (const gap of [1000, 25 * 3600000 - 1, 25 * 3600000, 25 * 3600000 + 1]) {
    for (const layout of ['single', 'local', 'split', 'reverse']) for (const zero of [false, true]) for (const laterFirst of [false, true]) {
      test('two consecutive resets share a step across files, ' + [mode, gap, layout, zero, laterFirst], async t => {
        const early = calendarDayBounds({ date: gap < 86400000 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
        const total = snapshot(22, 2, 0), shared = cumulative(snapshot(11, 1, 0), at(-2000));
        const prefix = [cumulative(total, at(-3000)), ...(zero ? [cumulative(snapshot(0, 0, 0), at(-2500))] : []), shared];
        const suffix = [shared, cumulative(snapshot(0, 0, 0), at(-1000)), cumulative(total, at(gap))];
        if (layout === 'single') prefix.push(...suffix.slice(1));
        const roots = [checkpointFixture(t, prefix)];
        if (layout === 'local') codexJournal(roots[0].codexRoots[0].root, 'second.jsonl', { events: suffix });
        if (layout === 'split' || layout === 'reverse') roots.push(checkpointFixture(t, suffix));
        if (layout === 'reverse') roots.reverse();
        const service = nativeService();
        const refresh = async day => refreshNoriUsage({ config: await read(t, roots, day), bounds: day, now, fetchImpl: service.fetchImpl });
        const days = laterFirst ? [bounds, early] : [early, bounds];
        for (const day of days) assert.equal((await refresh(day)).refresh.accepted, day === early ? 2 : 1);
        roots.reverse();
        for (const day of days) assert.equal((await refresh(day)).refresh.skipped, day === early ? 2 : 1);
        assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), 60);
      });
    }
  }

  for (const gap of [1000, 25 * 3600000]) for (const order of ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']) {
    for (const change of ['linked', 'gap', 'wrong turn']) {
      test('a cross-file reset chain needs each intervening step, ' + [mode, gap, order, change], async t => {
        const early = calendarDayBounds({ date: gap < 86400000 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
        const total = snapshot(22, 2, 0);
        const left = cumulative(snapshot(11, 1, 0), at(-4000));
        const right = cumulative(snapshot(4, 1, 0), at(gap));
        const bridge = structuredClone(right);
        if (change === 'wrong turn') bridge.payload.turn_id = 'another-turn';
        if (change === 'gap') bridge.timestamp = at(gap - 1);
        const journals = {
          a: checkpointFixture(t, [cumulative(total, at(-5000)), left]),
          b: checkpointFixture(t, [left, cumulative(snapshot(33, 3, 0), at(-3000)),
            cumulative(snapshot(0, 0, 0), at(-2000)), bridge]),
          c: checkpointFixture(t, [right, cumulative(total, at(gap + 1))]),
        };
        const service = nativeService();
        const refresh = async (files, day) => refreshNoriUsage({
          config: await read(t, [...files].map(key => journals[key]), day), bounds: day, now, fetchImpl: service.fetchImpl,
        });
        assert.equal((await refresh('c', bounds)).refresh.accepted, 2);
        service.requests.length = 0;
        if (change === 'linked') {
          assert.equal((await refresh(order, early)).refresh.accepted, 3);
          assert.equal((await refresh(order, early)).refresh.skipped, 3);
          assert.equal([...service.reported.values()].reduce((n, row) => n + row.in + row.out, 0), 84);
        } else {
          await assert.rejects(refresh(order, early), /Conflicting native reported|Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
        }
      });
    }
  }

  for (const gap of [1000, 25 * 3600000]) for (const mixed of [false, true]) for (const reverse of [false, true]) {
    for (const change of ['match', 'clock', 'turn', 'missing']) {
      test('reset continuation needs the same physical transition, ' + [mode, gap, mixed, reverse, change], async t => {
        const early = calendarDayBounds({ date: gap < 86400000 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
        const total = snapshot(22, 2, 0), usage = snapshot(11, 1, 0);
        const original = cumulative(usage, at(gap));
        const later = [original, cumulative(total, at(gap + 2))];
        if (mixed) later.push({ ...record('later', total), timestamp: at(gap + 3) });
        const service = nativeService();
        const refresh = async (roots, day) => refreshNoriUsage({
          config: await read(t, roots, day), bounds: day, now, fetchImpl: service.fetchImpl,
        });
        const suffix = checkpointFixture(t, later);
        assert.equal((await refresh([suffix], bounds)).refresh.accepted, mixed ? 1 : 2);
        const shared = cumulative(usage, at(change === 'clock' ? gap + 1 : gap));
        if (change === 'turn') shared.payload.turn_id = 'other-turn';
        const prefix = checkpointFixture(t, [cumulative(total, at(-3000)), cumulative(snapshot(0, 0, 0), at(-2000)), shared]);
        const roots = change === 'missing' ? [prefix] : [prefix, suffix];
        if (reverse) roots.reverse();
        service.requests.length = 0;
        // At the excluded endpoint this mixed whole-file export is
        // already invalid on the baseline, before any ledger comparison.
        if (change === 'match' && mode === 'combined' && mixed && gap === 25 * 3600000) {
          await assert.rejects(refresh(roots, early), error =>
            error.safeSummary?.includes('Exporter reported incomplete coverage'));
          assert.ok(service.requests.every(r => r.method !== 'POST'));
        } else if (change === 'match') {
          assert.equal((await refresh(roots, early)).refresh.accepted, 1);
        } else {
          await assert.rejects(refresh(roots, early), /Conflicting native reported|Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
        }
      });
    }
  }

  for (const mixed of [false, true]) for (const gap of [3600000, 25 * 3600000]) {
    for (const change of ['earlier', 'later', 'detached', 'additional', 'increment']) {
      test('an overnight reset separates only its proven physical pair, ' + [mode, mixed, gap, change], async t => {
        const early = calendarDayBounds({ date: gap < 86400000 ? '2026-11-04' : '2026-11-03' });
        const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
        const usage = snapshot(8, 2, 0);
        const journal = (first, last) => [
          cumulative(usage, at(first)), cumulative(snapshot(0, 0, 0), at(-900000)),
          ...(change === 'increment' ? [cumulative(snapshot(4, 1, 0), at(last - 1))] : []),
          cumulative(usage, at(last)),
          ...(mixed ? [{ ...record('later', usage), timestamp: at(last) }] : []),
        ];
        const service = nativeService();
        const refresh = async (events, day) => refreshNoriUsage({
          config: await read(t, [checkpointFixture(t, events)], day), bounds: day, now, fetchImpl: service.fetchImpl,
        });
        const original = journal(-1800000, gap);
        // Start without the earlier history. Otherwise a wide export
        // already proves independence by the explicit reset timestamp.
        assert.equal((await refresh(original.slice(2), bounds)).refresh.accepted, change === 'increment' && !mixed ? 2 : 1);
        if (change === 'increment' || change === 'earlier') {
          const restored = change === 'increment' ? original : journal(-1800001, gap);
          assert.equal((await refresh(restored, early)).refresh.accepted, 1);
          return;
        }
        if (change === 'additional') {
          // A second, unlinked charge at the same total must still veto.
          const other = nativeService();
          const config = await read(t, [checkpointFixture(t, [cumulative(usage, at(gap + 1))])], bounds);
          assert.equal((await refreshNoriUsage({ config, bounds, now, fetchImpl: other.fetchImpl })).refresh.accepted, 1);
          for (const [id, row] of other.reported) service.reported.set(id, row);
        }
        const next = change === 'detached' ? [original[0]] :
          journal(-1800000, change === 'later' ? gap + 1 : gap);
        service.requests.length = 0;
        await assert.rejects(refresh(next, early), /Conflicting native reported|Incomplete owned/);
        assert.ok(service.requests.every(r => r.method !== 'POST'));
      });
    }
  }

  for (const side of [-1, 1]) for (const offset of [-1, 0, 1]) for (const reverse of [false, true]) {
    for (const first of ['call', 'step', 'legacy']) for (const reset of ['after', 'between', 'at']) {
      // A leading zero cannot establish a reset before the first step.
      if (side < 0 && reset !== 'after') continue;
      test('ledger guards follow the reset on either side of the cutoff, ' +
        [mode, side, offset, reverse, first, reset], async t => {
        const early = calendarDayBounds({ date: '2026-11-03' });
        const stepAt = Date.parse(side > 0 ? early.end : bounds.start) - side * 1800000;
        const callAt = Date.parse(side > 0 ? early.end : bounds.start) + side * (25 * 3600000 + offset);
        const zeroAt = reset === 'after' ? Math.max(stepAt, callAt) + 100000 : callAt - (reset === 'between' ? 1 : 0);
        const timestamp = new Date(stepAt).toISOString();
        const step = cumulative(snapshot(8, 2, 0), timestamp);
        const zero = cumulative(snapshot(0, 0, 0), new Date(zeroAt).toISOString());
        const call = { ...record('distant', snapshot(8, 2, 0)), timestamp: new Date(callAt).toISOString() };
        const roots = [checkpointFixture(t, [step, zero]), checkpointFixture(t, [call])];
        if (reverse) roots.reverse();
        const service = nativeService();
        const refresh = async day => refreshNoriUsage({ config: await read(t, roots, day), bounds: day, now, fetchImpl: service.fetchImpl });
        const [stepDay, callDay] = side > 0 ? [early, bounds] : [bounds, early];
        // A combined wide export already refuses the day with the
        // distant counterpart on the baseline. It cannot seed this order.
        const outside = side > 0 ? offset >= 0 : offset > 0;
        if (mode === 'combined' && first === 'step' && reset === 'after' && outside) {
          await assert.rejects(refresh(stepDay), /Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          assert.equal((await refresh(callDay)).refresh.accepted, 1);
          return;
        }
        if (first === 'legacy') priorStep(service, timestamp, 8, 2);
        else assert.equal((await refresh(first === 'step' ? stepDay : callDay)).refresh.accepted, 1);
        service.requests.length = 0;
        roots.reverse();
        const second = first === 'call' ? stepDay : callDay;
        if (reset === 'after') {
          await assert.rejects(refresh(second), /Conflicting native reported|Incomplete owned/);
          assert.ok(service.requests.every(r => r.method !== 'POST'));
          assert.equal(service.reported.size, 1);
        } else {
          assert.equal((await refresh(second)).refresh.accepted, 1);
          assert.equal((await refresh(second)).refresh.skipped, 1);
          assert.equal(service.reported.size, 2);
        }
      });
    }
  }

  for (const first of ['step', 'call', 'legacy']) for (const offset of [-1, 0, 1]) for (const reverse of [false, true]) {
    test('ledger dates straddle the private 25-hour cutoff, ' + [mode, first, offset, reverse], async t => {
      const early = calendarDayBounds({ date: '2026-11-03' });
      const timestamp = new Date(Date.parse(early.end) + 25 * 3600000 + offset).toISOString();
      const step = cumulative(snapshot(8, 2, 0), timestamp);
      const call = { ...record('adjacent', snapshot(8, 2, 0)), timestamp: new Date(Date.parse(early.end) - 1800000).toISOString() };
      const roots = [checkpointFixture(t, [step]), checkpointFixture(t, [call])];
      if (reverse) roots.reverse();
      const service = nativeService();
      const refresh = async day => refreshNoriUsage({ config: await read(t, roots, day), bounds: day, now, fetchImpl: service.fetchImpl });
      // A combined wide file already refuses the earlier day when
      // only its enclosing inventory can see the distant checkpoint.
      if (mode === 'combined' && offset >= 0 && first === 'call') {
        await assert.rejects(refresh(early), /Incomplete owned/);
        assert.equal((await refresh(bounds)).refresh.accepted, 1);
        assert.equal(service.reported.size, 1);
        return;
      }
      if (first === 'legacy') priorStep(service, timestamp, 8, 2);
      else assert.equal((await refresh(first === 'step' ? bounds : early)).refresh.accepted, 1);
      service.requests.length = 0;
      await assert.rejects(refresh(first === 'call' ? bounds : early), /Conflicting native reported|Incomplete owned/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
      assert.equal(service.reported.size, 1);
    });
  }
}

for (const change of ['valid', 'missing', 'extra', 'short', 'long', 'invalid']) {
  test('protected ledger guard validates private reset membership, ' + change, async t => {
    const early = calendarDayBounds({ date: '2026-11-03' });
    const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
    const timestamp = at(25 * 3600000);
    const call = { ...record('outside', snapshot(8, 2, 0)), timestamp };
    const step = cumulative(snapshot(8, 2, 0), at(-1800000));
    const zero = cumulative(snapshot(0, 0, 0), at(25 * 3600000 + 1));
    const roots = [checkpointFixture(t, [call]), checkpointFixture(t, [step, zero])];
    const config = await readRoots(t, roots, true, early);
    const path = config.imports[0].path, data = JSON.parse(readFileSync(path));
    assert.ok(!JSON.stringify(data).includes(timestamp));
    const [guard] = data.ledgerGuards;
    assert.equal(Buffer.from(guard[3], 'base64').length, 27 * 32);
    if (change === 'missing') guard.pop();
    if (change === 'extra') guard.push(null);
    if (change === 'short') guard[3] = Buffer.alloc(26 * 32).toString('base64');
    if (change === 'long') guard[3] = Buffer.alloc(28 * 32).toString('base64');
    if (change === 'invalid') guard[3] = {};
    writeFileSync(path, JSON.stringify(data));
    const service = nativeService();
    const result = refreshNoriUsage({ config, bounds: early, now, fetchImpl: service.fetchImpl });
    if (change === 'valid') assert.equal((await result).refresh.accepted, 1);
    else {
      await assert.rejects(result, /Incomplete owned/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
    }
  });
}

for (const change of ['match', 'absent', 'reversed', 'self', 'cycle', 'parents', 'children', 'short', 'extra', 'object']) {
  test('protected reset continuation requires an unambiguous link, ' + change, async t => {
    const early = calendarDayBounds({ date: '2026-11-03' });
    const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
    const total = snapshot(22, 2, 0), shared = cumulative(snapshot(11, 1, 0), at(25 * 3600000));
    const prefix = checkpointFixture(t, [cumulative(total, at(-3000)), cumulative(snapshot(0, 0, 0), at(-2000)), shared]);
    const suffix = checkpointFixture(t, [shared, cumulative(total, at(25 * 3600000 + 1))]);
    const service = nativeService();
    const refresh = (config, day) => refreshNoriUsage({ config, bounds: day, now, fetchImpl: service.fetchImpl });
    assert.equal((await refresh(suffix, bounds)).refresh.accepted, 2);
    const config = await readRoots(t, [prefix, suffix], true, early);
    const path = config.imports[1].path, data = JSON.parse(readFileSync(path));
    assert.ok(!JSON.stringify(data).includes(shared.timestamp));
    for (const rid of service.reported.keys()) {
      const stepId = Buffer.from(rid.slice('nori-usage:g1.'.length), 'base64url').toString('hex', 0, 32);
      assert.ok(!JSON.stringify(data).includes(stepId));
    }
    const [[step, prior]] = data.ledgerLinks;
    if (change === 'match') {
      assert.equal((await refresh(config, early)).refresh.accepted, 1);
      return;
    }
    const other = 'f'.repeat(64);
    if (change === 'absent') delete data.ledgerLinks;
    if (change === 'reversed') data.ledgerLinks = [[prior, step]];
    if (change === 'self') data.ledgerLinks = [[step, step]];
    if (change === 'cycle') data.ledgerLinks.push([prior, step]);
    if (change === 'parents') data.ledgerLinks.push([step, other]);
    if (change === 'children') data.ledgerLinks.push([other, prior]);
    if (change === 'short') data.ledgerLinks = [[step, prior.slice(0, 24)]];
    if (change === 'extra') data.ledgerLinks = [[step, prior, other]];
    if (change === 'object') data.ledgerLinks = {};
    writeFileSync(path, JSON.stringify(data));
    service.requests.length = 0;
    await assert.rejects(refresh(config, early), /Conflicting native reported|Incomplete owned/);
    assert.ok(service.requests.every(r => r.method !== 'POST'));
  });
}

for (const change of ['match', 'absent', 'wrong', 'short', 'extra', 'object', 'truncated marker',
  'reversed', 'cycle', 'ambiguous', 'ordinary', 'conflicting kind']) {
  test('protected cross-day reset needs both complete transition identities, ' + change, async t => {
    const early = calendarDayBounds({ date: '2026-11-04' });
    const at = ms => new Date(Date.parse(early.end) + ms).toISOString();
    const usage = snapshot(8, 2, 0);
    const events = [cumulative(usage, at(-2000)), cumulative(snapshot(0, 0, 0), at(-1000)),
      cumulative(usage, at(1000)), { ...record('after', usage), timestamp: at(1001) }];
    const root = checkpointFixture(t, events), service = nativeService();
    const run = (config, day) => refreshNoriUsage({ config, bounds: day, now, fetchImpl: service.fetchImpl });
    assert.equal((await run(root, bounds)).refresh.accepted, 1);
    const config = await journalReader(t, root, true)(early);
    const path = config.imports[0].path, data = JSON.parse(readFileSync(path));
    assert.equal(data.ledgerResets.length, 1);
    const [[step, prior]] = data.ledgerResets;
    for (const link of [step, prior]) assert.match(link, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(data).includes(at(1000)));
    if (change === 'match') {
      assert.equal((await run(config, early)).refresh.accepted, 1);
      return;
    }
    if (change === 'absent') delete data.ledgerResets;
    if (change === 'wrong') data.ledgerResets = [[step, 'f'.repeat(64)]];
    if (change === 'short') data.ledgerResets[0][1] = prior.slice(0, 24);
    if (change === 'reversed') data.ledgerResets = [[prior, step]];
    if (change === 'cycle') data.ledgerResets.push([prior, step]);
    if (change === 'ambiguous') data.ledgerResets.push([step, 'f'.repeat(64)]);
    if (change === 'ordinary' || change === 'conflicting kind') data.ledgerLinks = [[step, prior]];
    if (change === 'ordinary') delete data.ledgerResets;
    if (change === 'extra') data.ledgerResets.push(null);
    if (change === 'object') data.ledgerResets = {};
    if (change === 'truncated marker') {
      const [row] = service.reported.values();
      row.agent = row.agent.replace(/(:acp-step-[0-9a-f]{24})[0-9a-f]{40}/, '$1');
    }
    writeFileSync(path, JSON.stringify(data));
    service.requests.length = 0;
    await assert.rejects(run(config, early), /Conflicting native reported|Incomplete owned/);
    assert.ok(service.requests.every(r => r.method !== 'POST'));
  });
}

for (const change of ['before', 'end', 'fraction', 'absent']) {
  test('validate protected checkpoint clock, ' + change, async t => {
    const root = checkpointFixture(t, [cumulative(snapshot(11, 1, 0))]);
    const config = await journalReader(t, root, true)(bounds);
    const path = config.imports[0].path, data = JSON.parse(readFileSync(path));
    const origin = data.origins[0];
    assert.equal(origin[4], Date.parse(time));
    if (change === 'absent') origin.pop();
    else origin[4] = { before: Date.parse(bounds.start) - 1, end: Date.parse(bounds.end), fraction: Date.parse(time) + 0.5 }[change];
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config, change === 'absent' ? [11, 0, 0, 1, 0] : undefined);
  });
}

for (const change of ['before', 'after', 'fraction', 'implicit', 'absent']) {
  test('validate protected reset boundary, ' + change, async t => {
    const at = ms => new Date(Date.parse(time) + ms).toISOString();
    const root = checkpointFixture(t, [cumulative(snapshot(22, 2, 0)), cumulative(snapshot(0, 0, 0), at(1000)),
      cumulative(snapshot(0, 0, 0), at(1500)), cumulative(snapshot(11, 1, 0), at(2000))]);
    const config = await journalReader(t, root, true)(bounds);
    const path = config.imports[0].path, data = JSON.parse(readFileSync(path));
    const origin = data.origins.find(([step, key]) => step === key);
    assert.equal(origin[5], Date.parse(at(1000)));
    if (change === 'absent') origin.pop();
    else if (change === 'implicit') data.origins.find(([, key]) => !key).push(Date.parse(time));
    else origin[5] = { before: Date.parse(bounds.start) - 1, after: origin[4] + 1, fraction: origin[5] + 0.5 }[change];
    writeFileSync(path, JSON.stringify(data));
    const service = nativeService();
    const result = refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
    if (change === 'absent') assert.equal((await result).refresh.accepted, 2);
    else {
      await assert.rejects(result, /Incomplete owned/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
    }
  });
}

for (const order of [[0, 0], [1, 0], [-1], [2], [0.5], '0']) {
  test('validate protected mixed step order, ' + JSON.stringify(order), async t => {
    const before = snapshot(22, 2, 0), after = snapshot(11, 1, 0);
    const root = checkpointFixture(t, [record('before', before), cumulative(before), record('after', after),
      cumulative(after, new Date(Date.parse(time) - 1).toISOString())]);
    const config = await journalReader(t, root, true)(bounds);
    const path = config.imports[0].path, data = JSON.parse(readFileSync(path));
    assert.deepEqual(data.allocations[0][2], [0]);
    data.allocations[0][2] = order;
    writeFileSync(path, JSON.stringify(data));
    await checkNative(config);
  });
}

for (const reverse of [false, true]) for (const change of ['match', 'turn', 'step']) {
  test('protected ACP reset ownership must agree across copies, ' + [reverse, change], async t => {
    const zero = cumulative(snapshot(0, 0, 0), new Date(Date.parse(time) + 1).toISOString());
    const total = cumulative(snapshot(22, 2, 0));
    const events = [cumulative(snapshot(11, 1, 0)), total, zero, total];
    const config = await readRoots(t, [checkpointFixture(t, events), checkpointFixture(t, events)], true);
    const path = config.imports[1].path, data = JSON.parse(readFileSync(path));
    const [sequence] = data.sequences;
    const other = 'f'.repeat(64);
    if (change === 'turn') sequence[0] = other;
    if (change === 'step') {
      const [[, reset]] = data.resetPairs;
      data.endpoints.find(([id]) => id === reset)[1] = other;
    }
    writeFileSync(path, JSON.stringify(data));
    if (reverse) config.imports.reverse();
    const service = nativeService();
    const refresh = refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl });
    if (change === 'match') assert.equal((await refresh).refresh.accepted, 3);
    else {
      await assert.rejects(refresh, /Incomplete owned/);
      assert.ok(service.requests.every(r => r.method !== 'POST'));
    }
  });
}

for (const change of ['absent', 'unknown', 'reverse', 'increment', 'self', 'truncated', 'extra']) {
  test('protected reset relationship must link the first step to a confirmed reset, ' + change, async t => {
    const at = i => new Date(Date.parse(time) + i * 1000).toISOString();
    const root = checkpointFixture(t, [cumulative(snapshot(22, 2, 0)), cumulative(snapshot(11, 1, 0), at(1)),
      cumulative(snapshot(22, 2, 0), at(2))]);
    const config = await journalReader(t, root, true)(bounds);
    const path = config.imports[0].path, data = JSON.parse(readFileSync(path));
    const [[first, reset]] = data.resetPairs;
    const [increment] = data.origins.find(([step, key]) => key && step !== key);
    if (change === 'absent') delete data.resetPairs;
    else data.resetPairs = [{ unknown: ['f'.repeat(64), reset], reverse: [reset, first], increment: [first, increment],
      self: [reset, reset], truncated: [first], extra: [first, reset, increment] }[change]];
    writeFileSync(path, JSON.stringify(data));
    const service = nativeService();
    await assert.rejects(refreshNoriUsage({ config, bounds, now, fetchImpl: service.fetchImpl }), /Incomplete owned/);
    assert.ok(service.requests.every(r => r.method !== 'POST'));
  });
}
