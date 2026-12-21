import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cmoSearch, querit } from '../plugins/rein-cmo/search.mjs';
import { savePair } from '../plugins/rein-cmo/search-trial.mjs';
import { validatePluginConfig, CMO_ID, PLUGIN_ID, SEARCH_TOOL } from '../plugins/rein-cmo/runtime.mjs';

const active = { primary: 'firecrawl', compareUntil: '2099-01-01T00:00:00Z' };
const hit = (name, offset) => ({
  url: 'https://x.com/' + name + '/status/' + (BigInt(Date.now() - 1288834974657 - offset) << 22n),
  title: name, description: 'A useful observation.',
});
const left = hit('builder', 30000);
const right = hit('engineer', 50000);
const output = row => ({ result: { results: [row] } });
const query = 'synthetic test phrase';
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-comparison-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = { cronBindingsPath: join(dir, 'jobs.json'), dbPath: join(dir, 'db'),
    delegates: [{ agentId: 'main', accountId: 'a', channel: 'slack', conversationId: 'c', senderId: 's' }],
    replyDiscoveryEnabled: true, discoverySearch: { ...active } };
  const discovery = { searches: 0, posts: new Map() };
  const host = { agents: { entries: { [CMO_ID]: { tools: { allow: [SEARCH_TOOL] } } } }, plugins: { entries: {
    [PLUGIN_ID]: { enabled: true, config },
    firecrawl: { enabled: true, config: { webSearch: { apiKey: 'synthetic-key' } } },
    'rein-querit-search': { enabled: true, config: { webSearch: { apiKey: 'other-key' } } },
  } } };
  const calls = [];
  const deps = {
    async searchQuerit(_, args, signal, check) { check(); calls.push(['querit', args]); return output(right); },
    async fire({ args, assertCurrent, sandboxed }) { assertCurrent(); assert.ok(sandboxed); calls.push(['fire', args]); return output(left); },
    caller: { actor: { discovery } },
  };
  const run = () => cmoSearch(() => host, async () => deps.caller, deps.fire, deps)
    .create({ agentId: CMO_ID, assertInvocationCurrent() {} }).execute('id', { query, providerId: 'querit', count: 4 });
  return { dir, config, host, discovery, deps, run, calls };
}

test('paired search admits only the primary, with private, query-free, deduplicated evidence', async t => {
  const { config, dir, discovery, deps, run, calls } = setup(t);
  assert.deepEqual(validatePluginConfig(config).discoverySearch, active);
  for (const discoverySearch of [{ primary: 'invalid' }, { compareUntil: 'forever' }, { url: 'other' }])
    assert.throws(() => validatePluginConfig({ ...config, discoverySearch }), /Invalid CMO/);
  const done = Promise.withResolvers();
  deps.record = (meta, results) => savePair(meta, results).then(done.resolve, done.reject);
  const result = await run();
  assert.doesNotMatch(JSON.stringify(result), /engineer|other-key/);
  assert.deepEqual([...discovery.posts.keys()], [left.url]);
  const args = Object.fromEntries(calls);
  assert.equal(args.fire.query, 'site:x.com after:' + args.querit.date_after + ' ' + query);
  assert.equal(args.querit.query, query);
  assert.deepEqual(args.querit.include_domains, ['x.com']);
  assert.equal(args.querit.count, args.fire.count);
  await done.promise;
  const folder = join(dir, 'search-trial');
  const [name] = readdirSync(folder);
  const file = join(folder, name);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const saved = readFileSync(file, 'utf8');
  assert.doesNotMatch(saved, /synthetic|other-key/);
  assert.deepEqual(JSON.parse(saved).pair.map(arm => arm.samples[0].author), ['builder', 'engineer']);
});

test('default and expired policies use one engine, and non-discovery work never enters the trial', async t => {
  const { config, run, calls, deps } = setup(t);
  delete config.discoverySearch;
  await run();
  config.discoverySearch = { compareUntil: '2001-01-01T00:00:00Z', primary: 'querit' };
  assert.equal((await run()).details.results[0].url, right.url);
  config.discoverySearch = { ...active, primary: 'querit' };
  deps.caller = { actor: {} };
  await run();
  assert.deepEqual(calls.map(([id]) => id), ['fire', 'querit', 'fire']);
  assert.equal(calls[2][1].query, query);
  deps.caller = null;
  await assert.rejects(run(), /active assignment/);
});

test('a stalled comparison or unsafe recording path cannot delay or replace the primary', async t => {
  const { dir, run, deps, discovery } = setup(t);
  const unblock = Promise.withResolvers();
  const warning = Promise.withResolvers();
  deps.searchQuerit = () => unblock.promise;
  symlinkSync(dir, join(dir, 'search-trial'));
  deps.warn = warning.resolve;
  assert.equal((await run()).details.results[0].url, left.url);
  unblock.resolve(output(right));
  await warning.promise;
  assert.deepEqual([...discovery.posts.keys()], [left.url]);
  assert.deepEqual(readdirSync(dir), ['search-trial']);
});

test('primary failure never promotes the other arm or exposes provider errors', async t => {
  const { config, run, deps, discovery } = setup(t);
  const saved = Promise.withResolvers();
  deps.record = (_, outcomes) => saved.resolve(outcomes);
  config.discoverySearch.primary = 'querit';
  deps.searchQuerit = () => { throw Error('secret details'); };
  await assert.rejects(run(), /CMO web search failed/);
  assert.equal((await saved.promise).querit.error, 'unavailable');
  assert.equal(discovery.posts.size, 0);
  assert.equal(discovery.searched, undefined);
});

test('Querit adapter fixes the endpoint, bounds the response and wraps untrusted snippets', async t => {
  const { host } = setup(t);
  const args = { query, count: 5, include_domains: ['x.com'], date_after: '2026-01-01' };
  let data = { results: { result: [{ url: right.url, title: right.title, snippet: 'untrusted' }] } };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.querit.ai/v1/search');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.authorization, 'Bearer other-key');
    assert.deepEqual(JSON.parse(init.body).filters.sites.include, ['x.com']);
    return Response.json(data);
  });
  const lookup = () => querit(host, args, undefined, () => {}, {
    readProviderJsonResponse(r, _, opts) { assert.equal(opts.maxBytes, 4194304); return r.json(); },
    wrapWebContent: v => 'wrapped ' + v,
  });
  assert.equal((await lookup()).result.results[0].description, 'wrapped untrusted');
  data = { error_code: 200, results: {} };
  assert.deepEqual((await lookup()).result.results, []);
  data = { error_code: 429, results: {} };
  await assert.rejects(lookup());
  host.plugins.entries['rein-querit-search'].config.webSearch.baseUrl = 'https://example.org';
  await assert.rejects(lookup());
  assert.equal(calls, 3);
});

test('report separates pilot samples, pairs, failures and duplicate links without exposing providers in blind mode', async t => {
  const { importPilot, report } = await import('../scripts/cmo-search-report.mjs');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { dir, config } = setup(t);
  const pilot = join(dir, 'pilot');
  mkdirSync(pilot, { mode: 0o700 });
  const dest = join(dir, 'search-trial');
  const name = join(pilot, '2026-12-21-0.json');
  const sample = { id: '11', title: 'Pilot', description: 'Context', author: 'tester' };
  const pilotRow = { day: '2026-12-21', index: 0, pair: [
    { provider: 'Firecrawl', samples: [sample], returned: 1, ms: 5 }, { provider: 'Querit', samples: [], returned: 0, ms: 10 },
  ] };
  writeFileSync(name, JSON.stringify(pilotRow), { mode: 0o600 });
  writeFileSync(join(pilot, 'private.key'), 'never copy');
  assert.equal(importPilot(dest, pilot).verifiedFiles, 1);
  assert.deepEqual(readdirSync(dest), ['2026-12-21-0.json']);
  importPilot(dest, pilot);
  writeFileSync(name, '{}');
  assert.throws(() => importPilot(dest, pilot), { code: 'EEXIST' });
  const meta = { bindings: config.cronBindingsPath, primary: 'firecrawl', now: Date.now(), count: 5, index: 1 };
  const firecrawl = { result: { results: [left, left] }, ms: 10 };
  await savePair(meta, { firecrawl, querit: { error: 'aborted', ms: 45 } });
  await savePair(meta, { firecrawl, querit: { ...output(right), ms: 18, costUSD: 0 } });
  const blind = report(dest, true);
  assert.equal(Object.keys(blind).length, 3);
  assert.doesNotMatch(JSON.stringify(blind), /Firecrawl|Querit|https:|provider/);
  const key = Object.keys(blind).find(k => blind[k][0] === 'builder');
  writeFileSync(join(dest,'labels-synthetic.json'), JSON.stringify({ [key]: 2 }), { mode: 0o600 });
  const { pilot: original, discovery } = report(dest);
  assert.equal(original.queries, 1);
  assert.equal(discovery.successfulQueries, 1);
  assert.equal(discovery.providers.Firecrawl.all.eligible, 2);
  assert.equal(discovery.providers.Firecrawl.matched.usefulUnique, 1);
  assert.equal(discovery.providers.Querit.all.errors, 1);
  assert.equal(discovery.providers.Querit.matched.costUSD, 0);
  assert.equal(Object.keys(report(dest, true)).length, 2);
});
