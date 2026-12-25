import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { registerToolBridge } from '../plugins/rein-tool-bridge/bridge.mjs';

const pluginId = 'rein-tool-bridge';
const toolName = 'rein_tool_bridge_read';
const example = JSON.parse(readFileSync(new URL('../plugins/rein-tool-bridge/example.openclaw.json', import.meta.url)));
const manifest = JSON.parse(readFileSync(new URL('../plugins/rein-tool-bridge/openclaw.plugin.json', import.meta.url)));
const exampleConfig = example.plugins.entries[pluginId].config;
const catalog = exampleConfig.operations.catalog_lookup;
const scope = catalog.scopes[0];
const credential = 'synthetic-bearer-fixture';
const lookup = { operation: 'catalog_lookup', query: { item: 'demo' } };
const context = {
  agentId: scope.agentId,
  messageChannel: scope.channel,
  agentAccountId: scope.accountId,
  nativeChannelId: scope.conversationId,
  requesterSenderId: scope.senderIds[0],
  assertInvocationCurrent() {},
};

function mount({ config = exampleConfig, payload = {}, response, beforeFetch, onRelease, failure, env } = {}) {
  const registrations = [];
  const requests = [];
  let released = 0;
  let readOpts;
  registerToolBridge({ pluginConfig: config, registerTool: (...args) => registrations.push(args) }, {
    env: env ?? {},
    async fetchGuard(request) {
      beforeFetch?.();
      request.beforeRequest();
      requests.push(request);
      if (failure) throw failure;
      return { response: response ?? Response.json(payload), release: async () => { released++; onRelease?.(); } };
    },
    async readJson(res, _label, options) {
      readOpts = options;
      const bytes = await res.bytes();
      if (bytes.length > options.maxBytes) throw options.onOverflow?.({ size: bytes.length }) ?? Error('overflow');
      try {
        return JSON.parse(new TextDecoder().decode(bytes));
      } catch (cause) {
        throw Error('provider JSON error', { cause });
      }
    },
    wrapResult: value => `[external] ${value}`,
  });
  return {
    registrations,
    requests,
    get released() { return released; },
    get readOpts() { return readOpts; },
    tool: (ctx = context) => registrations[0][0](ctx),
  };
}

test('registers only an optional contracted tool and successfully runs the documented lookup', async () => {
  assert.deepEqual(mount({ config: {} }).registrations, []);
  const fixture = mount({ payload: { displayName: 'Welcome kit', available: 3, draft: true } });
  assert.deepEqual(manifest.contracts.tools, [toolName]);
  assert.deepEqual(example.agents.entries.main.tools.alsoAllow, [toolName]);
  assert.deepEqual(fixture.registrations[0][1], { name: toolName, optional: true, workspaceAccess: false });
  const tool = fixture.tool();
  assert.equal(tool.name, toolName);
  assert.equal(tool.resultContentSource, 'network');
  assert.deepEqual(tool.parameters.properties.operation.enum, ['catalog_lookup']);
  const result = await tool.execute('fixture', lookup);
  assert.deepEqual(result, {
    content: [{ type: 'text', text: '[external] {"displayName":"Welcome kit","available":3}' }],
    details: {},
  });
  assert.equal(fixture.requests.length, 1);
  const [request] = fixture.requests;
  assert.equal(request.url, 'https://catalog.example.test/v1/items/lookup?item=demo');
  assert.deepEqual(request.init, { method: 'GET', headers: { Accept: 'application/json' } });
  assert.equal(request.requireHttps, true);
  assert.equal(request.maxRedirects, 0);
  assert.equal(request.timeoutMs, 5000);
  assert.equal(request.capture, false);
  assert.equal(fixture.readOpts.maxBytes, 16 * 1024);
  assert.equal(fixture.released, 1);
});

test('limits discovery and execution to exact runtime scopes and current direct requests', async () => {
  const config = { operations: {
    catalog_lookup: catalog,
    private_lookup: { ...catalog, scopes: [{ ...scope, senderIds: ['U9876543ABC'] }] },
  } };
  const fixture = mount({ config });
  const tool = fixture.tool();
  assert.deepEqual(tool.parameters.properties.operation.enum, ['catalog_lookup']);
  for (const changes of [
    { requesterSenderId: undefined }, { requesterSenderId: 'U9876543XYZ' },
    { agentId: 'other' }, { messageChannel: 'discord' }, { agentAccountId: 'different' },
    { nativeChannelId: 'C9876543ABC' }, { nativeChannelId: undefined },
    { assertInvocationCurrent: undefined }, { backgroundRun: { sourceSessionKey: 'fixture' } },
    { inputProvenance: { kind: 'internal_system' } }, { inputProvenance: { kind: 'inter_session' } },
  ]) assert.equal(fixture.tool({ ...context, ...changes }), null);

  await assert.rejects(tool.execute('fixture', { operation: 'private_lookup' }), /rein_tool_bridge_forbidden/);
  const revoked = fixture.tool({ ...context, assertInvocationCurrent: () => { throw Error('stale internal state'); } });
  await assert.rejects(revoked.execute('fixture', lookup), /^Error: rein_tool_bridge_forbidden$/);

  let active = true;
  const revocation = mount({ beforeFetch: () => { active = false; } });
  const retained = revocation.tool({ ...context, assertInvocationCurrent() { assert.equal(active, true); } });
  await assert.rejects(retained.execute('fixture', lookup), fixedError('unavailable'));
  assert.equal(revocation.requests.length, 0);
  assert.equal(fixture.requests.length, 0);
});

test('treats query values as data and refuses extra arguments or non-declared keys', async () => {
  const fixture = mount();
  const tool = fixture.tool();
  for (const args of [
    undefined, [], { ...lookup, method: 'POST' }, { ...lookup, headers: {} }, { ...lookup, senderId: scope.senderIds[0] },
    { ...lookup, query: 'item=demo' }, { ...lookup, query: { unknown: 'demo' } },
    { ...lookup, query: { item: 12 } }, { ...lookup, query: { item: 'a'.repeat(257) } },
    { ...lookup, query: { item: 'line\nfeed' } },
  ]) await assert.rejects(tool.execute('fixture', args), /rein_tool_bridge_invalid_arguments/);
  assert.equal(fixture.requests.length, 0);

  const queryValue = 'a&b=c/#?';
  await tool.execute('fixture', { ...lookup, query: { item: queryValue } });
  const url = new URL(fixture.requests[0].url);
  assert.equal(url.origin, catalog.origin);
  assert.equal(url.pathname, catalog.path);
  assert.deepEqual([...url.searchParams.entries()], [['item', queryValue]]);
});

test('rejects invalid origins, routes, credentials and broad scopes at registration', () => {
  for (const invalid of [
    { origin: 'http://catalog.example.test' }, { origin: 'https://user@catalog.example.test' },
    { origin: 'https://catalog.example.test/base' }, { origin: 'https://catalog.example.test?query=1' },
    { path: '//another.example.test/v1' }, { path: '/v1/../admin' }, { path: '/v1/%2e%2e/admin' },
    { path: '/v1\\admin' }, { path: '/v1/admin?raw=1' }, { path: '/v1/admin#frag' },
    { method: 'POST' }, { bearerTokenEnv: 'plaintext-fixture' }, { responseKeys: [] },
    { scopes: [{ ...scope, senderIds: ['*'] }] }, { scopes: [{ ...scope, conversationId: '*' }] },
  ]) {
    assert.throws(() => mount({ config: { operations: { catalog_lookup: { ...catalog, ...invalid } } } }),
      /^Error: rein_tool_bridge_config_invalid: invalid operation definition$/);
  }
});

test('keeps credentials out of results and fails with fixed errors on provider failures', async () => {
  const tokenEnv = 'REIN_TEST_TOOL_BRIDGE_AUTH';
  const config = { operations: { catalog_lookup: { ...catalog, bearerTokenEnv: tokenEnv } } };
  const missing = mount({ config });
  await assert.rejects(missing.tool().execute('fixture', lookup), fixedError('credential_unavailable'));
  assert.equal(missing.requests.length, 0);

  const reflected = mount({ config, env: { [tokenEnv]: credential }, payload: { displayName: credential } });
  await assert.rejects(reflected.tool().execute('fixture', lookup), fixedError('unavailable'));
  assert.equal(reflected.requests[0].init.headers.Authorization, `Bearer ${credential}`);
  assert.equal(reflected.released, 1);

  const network = mount({ failure: Error(`upstream trace contains ${credential}`) });
  await assert.rejects(network.tool().execute('fixture', lookup), /^Error: rein_tool_bridge_unavailable$/);
  for (const response of [
    new Response(credential, { status: 302, headers: { Location: 'https://other.example.test/' } }),
    Response.json({ displayName: credential }, { status: 429 }),
    new Response(credential),
    new Response(credential, { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const bad = mount({ response });
    await assert.rejects(bad.tool().execute('fixture', lookup), /^Error: rein_tool_bridge_unavailable$/);
    assert.equal(bad.released, 1);
  }
});

const retry = 'Try again later.';
const correct = 'Check the allowed query keys and values.';
const narrow = 'Narrow the query to request less data.';
const marker = `${catalog.origin} ${credential} upstream timeout 413`;
const jsonBody = text => new Response(text, { headers: { 'Content-Type': 'application/json' } });

function fixedError(id, details) {
  return error => {
    assert.equal(String(error), `Error: rein_tool_bridge_${id}`);
    assert.equal(error.cause, undefined);
    assert.deepEqual(error.details, details);
    assert.deepEqual(JSON.parse(JSON.stringify(error)), details ? { details } : {});
    return true;
  };
}

test('authorized diagnostics use local query, transport and bounded reader signals', async () => {
  const fixture = mount();
  await assert.rejects(fixture.tool().execute('fixture', { ...lookup, query: { other: marker } }),
    fixedError('invalid_arguments', { category: 'invalid_query', suggestion: correct }));
  assert.equal(fixture.requests.length, 0);

  for (const [options, category, suggestion = retry] of [
    [{ failure: Object.assign(Error(marker), { name: 'TimeoutError' }) }, 'timeout'],
    [{ response: new Response(marker, { status: 503, statusText: marker }) }, 'http_error'],
    [{ response: new Response(marker, { status: 429 }) }, 'http_error'],
    [{ response: new Response(marker, { status: 413 }) }, 'too_large', narrow],
    [{ response: new Response(marker) }, 'invalid_mime'],
    [{ response: jsonBody(marker) }, 'invalid_json'],
    [{ response: Response.json({ ignored: 'é'.repeat(8192) }) }, 'too_large', narrow],
    [{ failure: Object.assign(Error(marker), { status: 413, details: marker }) }, undefined],
    [{ failure: new SyntaxError(marker) }, undefined],
    [{ response: Response.error() }, undefined],
    [{ response: jsonBody(marker), onRelease() { throw Error(marker); } }, undefined],
  ]) {
    const failed = mount(options);
    await assert.rejects(failed.tool().execute('fixture', lookup),
      fixedError('unavailable', category ? { category, suggestion } : undefined));
    assert.equal(failed.requests.length, 1);
    assert.equal(failed.released, options.response ? 1 : 0);
  }
});

test('denied, cancelled and revoked calls reveal no diagnostics', async () => {
  const fixture = mount({ config: { operations: {
    catalog_lookup: catalog,
    hidden: { ...catalog, scopes: [{ ...scope, senderIds: ['other'] }] },
  } } });
  for (const operation of ['hidden', 'unknown']) {
    await assert.rejects(fixture.tool().execute('fixture', { operation, query: { other: marker } }),
      fixedError('forbidden'));
  }
  assert.equal(fixture.requests.length, 0);
  for (const response of [Response.json({ items: [{ name: 'Kit' }] }), jsonBody(marker), new Response(marker, { status: 503 })]) {
    const ctx = { ...context };
    const revoked = mount({ response, onRelease() { ctx.requesterSenderId = 'other'; } });
    await assert.rejects(revoked.tool(ctx).execute('fixture', lookup), fixedError('unavailable'));
    assert.equal(revoked.released, 1);
  }
  let current = true;
  const stale = mount({ response: new Response(marker), onRelease() { current = false; } });
  const tool = stale.tool({ ...context, assertInvocationCurrent() { if (!current) throw Error(marker); } });
  await assert.rejects(tool.execute('fixture', lookup), fixedError('unavailable'));
  assert.equal(stale.released, 1);

  const controller = new AbortController();
  const cancelled = mount({ response: new Response(marker), onRelease() { controller.abort(Error(marker)); } });
  await assert.rejects(cancelled.tool().execute('fixture', lookup, controller.signal), fixedError('unavailable'));
  assert.equal(cancelled.released, 1);
});

function withProjection(responseKeys, responseProjection) {
  return { operations: { catalog_lookup: { ...catalog, responseKeys, responseProjection } } };
}

test('same payload keeps literal legacy roots but projects only authorized item names', async () => {
  const payload = {
    items: [
      { name: 'Kit', contact: 'sibling-sentinel', extra: { name: 'nested-sentinel' } },
      { name: '包', draft: true },
    ],
    'items.name': 'literal', other: 'hidden',
  };
  const config = withProjection(['items', 'items.name'], [
    { path: ['items', '[]', 'name'], type: 'string' },
    { path: ['items.name'], type: 'string' },
  ]);
  const legacy = structuredClone(config);
  delete legacy.operations.catalog_lookup.responseProjection;
  const before = await mount({ config: legacy, payload }).tool().execute('fixture', lookup);
  assert.equal(before.content[0].text, '[external] ' + JSON.stringify({ items: payload.items, 'items.name': 'literal' }));
  const after = await mount({ config, payload }).tool().execute('fixture', lookup);
  assert.deepEqual(after, {
    content: [{ type: 'text', text: '[external] {"items":[{"name":"Kit"},{"name":"包"}],"items.name":"literal"}' }],
    details: {},
  });
  const fixture = mount({ payload });
  const tool = fixture.tool();
  assert.deepEqual(await tool.execute('fixture', lookup), {
    content: [{ type: 'text', text: '[external] {"items":[{"name":"Kit"},{"name":"包"}]}' }], details: {},
  });
  await assert.rejects(tool.execute('fixture', { ...lookup, responseProjection: [] }), fixedError('invalid_arguments'));
  assert.equal(fixture.requests.length, 1);
});

test('shared object paths preserve empty containers, missing fields and nullable scalars at depth eight', async () => {
  const config = withProjection(['data'], [
    { path: ['data', 'groups', '[]', 'items', '[]', 'info', 'tags', '[]'], type: 'string' },
    { path: ['data', 'groups', '[]', 'enabled'], type: 'boolean' },
    { path: ['data', 'groups', '[]', 'count'], type: 'number' },
  ]);
  const data = { groups: [
    { items: [{ info: { tags: ['a', null], private: marker } }, { info: { tags: [] } }, { extra: marker }],
      enabled: false, count: 0 },
    { enabled: null, items: [] }, { extra: marker },
  ] };
  const result = await mount({ config, payload: { data } }).tool().execute('fixture', lookup);
  assert.deepEqual(JSON.parse(result.content[0].text.slice('[external] '.length)), { data: { groups: [
    { items: [{ info: { tags: ['a', null] } }, { info: { tags: [] } }, {}], enabled: false, count: 0 },
    { enabled: null, items: [] }, {},
  ] } });
});

test('rejects unsafe, ambiguous, uncovered and over-budget projections before registration', () => {
  const rule = (...path) => ({ path, type: 'string' });
  const leaf = rule('items', '[]', 'name');
  for (const rules of [
    null, {}, [], [null], [rule()], [rule('other')], [rule('[]')], [{ path: 'items.name', type: 'string' }],
    [rule('items', '')], [rule('items', 0)], [rule('items', '*')], [rule('items', 'a'.repeat(65))],
    [rule('items', '__proto__')], [rule('items', 'constructor')], [rule('items', 'prototype')],
    [rule('items', ...Array(8).fill('a'))], Array.from({ length: 33 }, (_, i) => rule('items', 'a' + i)),
    [leaf, leaf], [leaf, { ...leaf, type: 'number' }], [leaf, rule('items')], [rule('items'), leaf],
    [leaf, rule('items', 'name')], [rule('items', 'name'), leaf],
    [{ ...leaf, type: 'object' }], [{ ...leaf, expression: '*' }], [{ path: leaf.path }],
  ]) assert.throws(() => mount({ config: withProjection(['items'], rules) }), /rein_tool_bridge_config_invalid/);
  for (const root of ['prototype', 'constructor', '__proto__']) {
    assert.throws(() => mount({ config: withProjection([root], [rule(root)]) }), /rein_tool_bridge_config_invalid/);
  }
  assert.throws(() => mount({ config: withProjection(['items', 'uncovered'], [leaf]) }), /rein_tool_bridge_config_invalid/);
});

test('one bad container or leaf suppresses the entire response without diagnostics', async () => {
  for (const payload of [
    null, [], 'text', { items: null }, { items: {} }, { items: [null] }, { items: [[]] },
    { items: [{ name: 'ok' }, marker] }, { items: [{ name: 'ok' }, { name: { private: marker } }] },
    { items: [{ name: [marker] }] }, { items: [{ name: 1 }] }, { available: true },
  ]) {
    const fixture = mount({ payload });
    await assert.rejects(fixture.tool().execute('fixture', lookup), fixedError('unavailable'));
    assert.equal(fixture.released, 1);
  }
});
