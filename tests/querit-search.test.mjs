import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  QUERIT_CREDENTIAL_PATH,
  QUERIT_SEARCH_SCHEMA,
  publicQueritKey,
  QUERIT_MAX_COUNT,
  QUERIT_SNIPPET_MAX_CHARS,
  QUERIT_TOTAL_TEXT_MAX_CHARS,
  buildQueritSearchRequest,
  resolveQueritEndpoint,
  shapeQueritResults,
} from '../plugins/rein-querit-search/querit-search.mjs';

const today = new Date('2026-12-08T12:00:00Z');
const build = (args, opts = {}) => buildQueritSearchRequest(args, { today, ...opts });

test('manifest, package and credential path agree on the plugin and provider ids', () => {
  const manifest = JSON.parse(readFileSync(new URL('../plugins/rein-querit-search/openclaw.plugin.json', import.meta.url)));
  const pkg = JSON.parse(readFileSync(new URL('../plugins/rein-querit-search/package.json', import.meta.url)));
  assert.equal(manifest.id, 'rein-querit-search');
  assert.deepEqual(manifest.contracts.webSearchProviders, ['querit']);
  assert.equal(manifest.activation.onStartup, false);
  assert.deepEqual(pkg.openclaw.extensions, ['./index.ts']);
  assert.equal(QUERIT_CREDENTIAL_PATH, 'plugins.entries.rein-querit-search.config.webSearch.apiKey');
  assert.deepEqual(Object.keys(manifest.configSchema.properties.webSearch.properties).sort(), ['apiKey', 'baseUrl']);
});

test('the shared search guide uses native Querit arguments and scopes the example to official docs', () => {
  const guide = readFileSync(new URL('../workspace/skills/nori-web-search/SKILL.md', import.meta.url), 'utf8');
  const args = JSON.parse(guide.match(/```json\s+([\s\S]*?)```/)[1]);
  for (const key of Object.keys(args)) assert.ok(Object.hasOwn(QUERIT_SEARCH_SCHEMA.properties, key), key);
  assert.deepEqual(build(args).body.filters.sites.include, ['docs.python.org']);
});

test('builds a minimal request with the default count', () => {
  assert.deepEqual(build({ query: '  nonprofit grants  ' }), { count: 5, body: { query: 'nonprofit grants', count: 5 } });
  assert.equal(build({ query: 'x' }, { defaultCount: 8 }).count, 8);
  assert.equal(build({ query: 'x', count: '3' }).count, 3);
});

test('caps count at the plan maximum and rejects invalid counts', () => {
  assert.equal(build({ query: 'x', count: 50 }).count, QUERIT_MAX_COUNT);
  assert.equal(build({ query: 'x', count: 0 }).error.error, 'invalid_count');
  assert.equal(build({ query: 'x', count: 2.5 }).error.error, 'invalid_count');
});

test('requires a query', () => {
  assert.equal(build({}).error.error, 'missing_query');
  assert.equal(build({ query: '   ' }).error.error, 'missing_query');
});

test('maps freshness and date ranges to Querit time filters', () => {
  assert.deepEqual(build({ query: 'x', freshness: 'Week' }).body.filters, { timeRange: { date: 'w1' } });
  assert.deepEqual(build({ query: 'x', date_after: '2026-11-01', date_before: '2026-12-01' }).body.filters,
    { timeRange: { date: '2026-11-01to2026-12-01' } });
  assert.deepEqual(build({ query: 'x', date_after: '2026-11-01' }).body.filters, { timeRange: { date: '2026-11-01to2026-12-08' } });
  assert.deepEqual(build({ query: 'x', date_before: '2020-01-31' }).body.filters, { timeRange: { date: '1990-01-01to2020-01-31' } });
  assert.equal(build({ query: 'x', freshness: 'hour' }).error.error, 'invalid_freshness');
  assert.equal(build({ query: 'x', freshness: 'day', date_after: '2026-01-01' }).error.error, 'conflicting_time_filters');
  assert.equal(build({ query: 'x', date_after: '2026-02-30' }).error.error, 'invalid_date');
  assert.equal(build({ query: 'x', date_after: '2026-12-02', date_before: '2026-12-01' }).error.error, 'invalid_date_range');
});

test('maps language and country codes or names, and rejects unsupported ones', () => {
  assert.deepEqual(build({ query: 'x', language: 'DE', country: 'us' }).body.filters,
    { languages: { include: ['german'] }, geo: { countries: { include: ['united states'] } } });
  assert.deepEqual(build({ query: 'x', language: 'japanese', country: 'South Korea' }).body.filters,
    { languages: { include: ['japanese'] }, geo: { countries: { include: ['south korea'] } } });
  assert.equal(build({ query: 'x', country: 'GB' }).body.filters.geo.countries.include[0], 'united kingdom');
  assert.equal(build({ query: 'x', language: 'zh' }).error.error, 'unsupported_language');
  assert.equal(build({ query: 'x', country: 'CN' }).error.error, 'unsupported_country');
});

test('normalizes site filters to bare hostnames under filters.sites', () => {
  const { body } = build({ query: 'x', include_domains: ['https://WHO.int/news', 'who.int', 'un.org:443'], exclude_domains: ['example.com'] });
  assert.deepEqual(body.filters, { sites: { include: ['who.int', 'un.org'], exclude: ['example.com'] } });
  assert.equal(build({ query: 'x', include_domains: 'who.int' }).error.error, 'invalid_domains');
  assert.equal(build({ query: 'x', include_domains: ['not a host'] }).error.error, 'invalid_domains');
  assert.equal(build({ query: 'x', include_domains: [] }).body.filters, undefined);
});

test('resolves the search endpoint and only accepts https overrides', () => {
  assert.equal(resolveQueritEndpoint(), 'https://api.querit.ai/v1/search');
  assert.equal(resolveQueritEndpoint('https://proxy.example/querit/'), 'https://proxy.example/querit/v1/search');
  assert.equal(resolveQueritEndpoint('https://api.querit.ai/v1/search'), 'https://api.querit.ai/v1/search');
  assert.equal(resolveQueritEndpoint('http://api.querit.ai'), undefined);
  assert.equal(resolveQueritEndpoint('not a url'), undefined);
});

// Shape taken from a live Querit response (values shortened).
const live = {
  cost: { currency: 'USD', total: 0 },
  took: '1102ms',
  error_code: 200,
  error_msg: '',
  search_id: 4014227669271204470,
  query_context: { query: 'OpenClaw web search provider plugin' },
  results: { result: [
    { url: 'https://docs.openclaw.ai/tools/firecrawl', page_age: '2026-11-11T16:00:00Z', title: 'Firecrawl - OpenClaw', snippet: 'OpenClaw can use Firecrawl in three ways.', site_name: 'openclaw.ai' },
    { url: 'javascript:alert(1)', title: 'bad', snippet: 'dropped' },
    { url: 'https://example.org/a', title: 'No date', snippet: 'Second.', page_age: 'yesterday' },
    { url: 'https://example.org/b', title: 'Third', snippet: 'Third.', page_age: '1970-01-01T00:00:00Z' },
  ] },
};

test('maps live-shaped results, wraps page text and drops unsafe URLs', () => {
  const wrap = text => `<<${text}>>`;
  assert.equal(shapeQueritResults(live, { count: 3 }).results[2].published, undefined, 'epoch page_age means unknown');
  const shaped = shapeQueritResults(live, { count: 2, wrap });
  assert.deepEqual(shaped.results, [
    { title: '<<Firecrawl - OpenClaw>>', url: 'https://docs.openclaw.ai/tools/firecrawl', snippet: '<<OpenClaw can use Firecrawl in three ways.>>', published: '2026-11-11T16:00:00.000Z' },
    { title: '<<No date>>', url: 'https://example.org/a', snippet: '<<Second.>>' },
  ]);
  assert.equal(shaped.truncated, true);
  assert.equal(shaped.costUsd, 0);
});

test('bounds each snippet and the total text', () => {
  const long = 'word '.repeat(2_000);
  const result = Array.from({ length: 12 }, (_, i) => ({ url: `https://example.org/${i}`, title: `t${i}`, snippet: long }));
  const shaped = shapeQueritResults({ error_code: 200, results: { result } }, { count: 10 });
  assert.equal(shaped.truncated, true);
  assert.ok(shaped.results[0].snippet.length <= QUERIT_SNIPPET_MAX_CHARS + 1);
  const total = shaped.results.reduce((n, r) => n + r.title.length + r.snippet.length, 0);
  assert.ok(total <= QUERIT_TOTAL_TEXT_MAX_CHARS + shaped.results.length * 2, `total ${total}`);
});

test('returns an empty list when Querit finds nothing', () => {
  assert.deepEqual(shapeQueritResults({ error_code: 200, results: {} }, { count: 5 }), { results: [], truncated: false });
});

test('throws on an error inside an HTTP 200 body, with the code as a string or number', () => {
  assert.throws(() => shapeQueritResults({ error_code: '429', error_msg: 'Too many requests' }, { count: 5 }),
    /Querit Search error \(429\): Too many requests/);
  assert.throws(() => shapeQueritResults({ error_code: 400, error_msg: 'Missing request parameter(query)' }, { count: 5 }), /\(400\)/);
  assert.throws(() => shapeQueritResults(null, { count: 5 }), /non-object/);
});

test('CMO public search only falls back to the gateway key after provider and endpoint checks', () => {
  const env = { QUERIT_API_KEY: '  synthetic-env  ' };
  const entry = { enabled: true };
  const plugins = { entries: { 'rein-querit-search': entry } };
  const key = () => publicQueritKey({ plugins }, env);
  assert.equal(key(), 'synthetic-env');
  const webSearch = { apiKey: '  ' };
  entry.config = { webSearch };
  assert.equal(key(), 'synthetic-env');
  webSearch.apiKey = 'explicit';
  assert.equal(key(), 'explicit');
  webSearch.apiKey = { source: 'env', provider: 'default', id: 'SYNTHETIC_OTHER' };
  assert.equal(key(), webSearch.apiKey);
  delete webSearch.apiKey;
  assert.equal(publicQueritKey({ plugins }, {}), undefined);
  webSearch.baseUrl = 'https://other.example.org';
  assert.equal(key(), undefined);
  delete webSearch.baseUrl;
  plugins.deny = ['rein-querit-search'];
  assert.equal(key(), undefined);
  delete plugins.deny;
  plugins.allow = ['firecrawl'];
  assert.equal(key(), undefined);
  delete plugins.allow;
  entry.enabled = false;
  assert.equal(key(), undefined);
});
