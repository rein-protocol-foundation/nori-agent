import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { route, toolNames } from '../plugins/rein-lark-workspace/index.mjs';

// Synthetic identifiers only.
const GROUP = 'oc_' + 'a'.repeat(32);
const OTHER_GROUP = 'oc_' + 'b'.repeat(32);
const SENDER = 'ou_synthetic_admitted';
const config = (enabled = true) => ({ channels: { feishu: { accounts: { 'lark-internal': {
  enabled, appId: 'cli_synthetic', appSecret: 'synthetic-secret', groupAllowFrom: [GROUP], groupSenderAllowFrom: [SENDER] } } } } });

function load(cfg = config()) {
  const hooks = [], tools = [];
  plugin.register({ config: cfg, on: (name, fn, opts) => hooks.push({ name, fn, opts }), registerTool: (factory, opts) => tools.push({ factory, opts }) });
  return { guard: hooks.find(h => h.name === 'before_tool_call'), tools };
}
const admitted = (over = {}) => ({ agentId: 'main', sessionKey: `agent:main:feishu:group:${GROUP}`,
  requester: { channel: 'feishu', accountId: 'lark-internal', senderId: SENDER }, ...over });

test('the guard admits only main in an allowlisted internal Lark group from an allowlisted sender', () => {
  const { guard } = load();
  assert.equal(guard.opts.priority, 900);
  assert.equal(guard.fn({ toolName: 'feishu_doc', params: {} }, admitted()), undefined);
  for (const ctx of [
    admitted({ agentId: 'nori-community' }),
    admitted({ sessionKey: `agent:main:feishu:group:${OTHER_GROUP}` }),
    admitted({ requester: { channel: 'feishu', accountId: 'lark-community', senderId: SENDER } }),
    admitted({ requester: { channel: 'feishu', accountId: 'lark-internal', senderId: 'ou_other' } }),
    admitted({ requester: { channel: 'slack', accountId: 'lark-internal', senderId: SENDER } }),
  ]) assert.equal(guard.fn({ toolName: 'feishu_bitable_list_records', params: {} }, ctx)?.block, true, JSON.stringify(ctx));
  assert.equal(load(config(false)).guard.fn({ toolName: 'feishu_doc', params: {} }, admitted())?.block, true, 'disabled account');
  assert.equal(guard.fn({ toolName: 'feishu_doc', params: { accountId: 'lark-community' } }, admitted())?.block, true, 'cross-account args');
  assert.equal(guard.fn({ toolName: 'web_fetch', params: {} }, admitted({ agentId: 'other' })), undefined, 'unrelated tools pass');
});

test('the guard unwraps both Tool Search dispatchers (2026.9 tool_call, 2026.11 dispatch_action)', () => {
  const { guard } = load();
  for (const dispatcher of ['tool_call', 'dispatch_action']) {
    const event = { toolName: dispatcher, params: { id: 'catalog:feishu:feishu_doc', args: {} } };
    assert.equal(guard.fn(event, admitted()), undefined, dispatcher);
    assert.equal(guard.fn(event, admitted({ agentId: 'nori-community' }))?.block, true, dispatcher);
    assert.equal(guard.fn({ toolName: dispatcher, params: { id: 'x:nori_lark_tasks', args: { accountId: 'lark-community' } } }, admitted())?.block, true);
  }
});

test('workspace tools appear only for an admitted context and path parameters cannot traverse', async () => {
  const { tools } = load();
  assert.deepEqual(tools.map(t => t.opts.name).sort(), ['nori_lark_base', 'nori_lark_calendar', 'nori_lark_sheets', 'nori_lark_tasks']);
  assert.ok(tools.every(t => t.opts.optional === true));
  const ctx = { agentId: 'main', messageChannel: 'feishu', agentAccountId: 'lark-internal', requesterSenderId: SENDER,
    sessionKey: `agent:main:feishu:group:${GROUP}`, config: config() };
  assert.equal(tools[0].factory({ ...ctx, agentId: 'nori-community' }), null);
  const tool = tools.find(t => t.opts.name === 'nori_lark_tasks').factory(ctx);
  assert.equal(tool.name, 'nori_lark_tasks');
  assert.ok(tool.parameters.properties.action.enum.includes('create'));
  await assert.rejects(() => tool.execute('id', { action: 'not-an-action' }), /Unauthorized action/);
  assert.equal(route('/task/v2/tasks/:task', { task: 'abc 1' }), '/task/v2/tasks/abc%201');
  for (const bad of ['..', '.', 'a/b', 'a?b', 'a#b', 'a\\b', '', 'x'.repeat(251)])
    assert.throws(() => route('/task/v2/tasks/:task', { task: bad }), /Invalid path parameter/, JSON.stringify(bad));
  assert.throws(() => route('/task/v2/tasks/:task', {}), /Invalid path parameter/);
  assert.ok(toolNames.includes('feishu_bitable_update_record') && toolNames.includes('nori_lark_base'));
});
