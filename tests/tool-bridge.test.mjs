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

function mount({ config = exampleConfig, payload = {}, response, beforeFetch, failure, env } = {}) {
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
      return { response: response ?? Response.json(payload), release: async () => { released++; } };
    },
    async readJson(res, _label, options) {
      readOpts = options;
      return res.json();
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
  assert.deepEqual(fixture.readOpts, { maxBytes: 16 * 1024 });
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
  await assert.rejects(retained.execute('fixture', lookup), /^Error: rein_tool_bridge_unavailable$/);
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
  await assert.rejects(missing.tool().execute('fixture', lookup), /^Error: rein_tool_bridge_credential_unavailable$/);
  assert.equal(missing.requests.length, 0);

  const reflected = mount({ config, env: { [tokenEnv]: credential }, payload: { displayName: credential } });
  await assert.rejects(reflected.tool().execute('fixture', lookup), /^Error: rein_tool_bridge_unavailable$/);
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
