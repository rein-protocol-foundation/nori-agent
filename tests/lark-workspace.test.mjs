import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { route, toolNames } from '../plugins/rein-lark-workspace/index.mjs';

// Synthetic identifiers only.
const GROUP = 'oc_' + 'a'.repeat(32);
const OTHER_GROUP = 'oc_' + 'b'.repeat(32);
const SENDER = 'ou_synthetic_admitted';
const config = (enabled = true) => ({ channels: { feishu: { accounts: { 'lark-internal': {
  enabled, appId: 'cli_synthetic', appSecret: 'synthetic-secret', groupAllowFrom: [GROUP], groupSenderAllowFrom: [SENDER] } } } } });

function load(cfg = config(), current = () => cfg) {
  const hooks = [], tools = [];
  plugin.register({ config: cfg, runtime: { config: { current } }, on: (name, fn, opts) => hooks.push({ name, fn, opts }), registerTool: (factory, opts) => tools.push({ factory, opts }) });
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

const sentinel = 'SYNTHETIC_PRIVATE_VALUE';
const pathParams = { base: 'base', table: 'table', record: 'record', spreadsheet: 'sheet', range: 'tab!A1',
  calendar: 'calendar', event: 'event', list: 'list', task: 'task' };

const listTasks = { action: 'list_tasks', params: { list: 'fixture' } };
const denied = 'Internal route no longer active';
const uncertain = 'Lark write outcome unknown. Verify before retrying.';
const auth = { code: 0, tenant_access_token: 'synthetic-token' };
const success = { code: 0, data: { value: sentinel } };
const failure = { code: 42, msg: sentinel, data: success.data };
const created = { code: 0, data: { task: { guid: 'provider-123', summary: sentinel }, id: 'other' } };
const rejected = 'Lark rejected task creation. Check the task fields and list permissions.';

const response = json => ({ ok: true, json: async () => json });
const account = cfg => cfg.channels.feishu.accounts['lark-internal'];

function invocation(family = 'tasks') {
  const live = { cfg: config() };
  const current = () => live.cfg;
  const { guard, tools } = load(config(), current);
  const ctx = { agentId: 'main', messageChannel: 'feishu', agentAccountId: 'lark-internal',
    requesterSenderId: SENDER, sessionKey: admitted().sessionKey,
    config: config(), runtimeConfig: config(), getRuntimeConfig: current };
  const name = 'nori_lark_' + family;
  const factory = tools.find(t => t.opts.name === name).factory;
  const tool = factory(ctx);
  function call(dispatch, args, signal) {
    const event = dispatch === 'direct' ? { toolName: name, params: args }
      : { toolName: dispatch, params: { id: 'openclaw:rein-lark-workspace:' + name, args } };
    assert.equal(guard.fn(event, admitted()), undefined);
    return tool.execute('fixture', args, signal);
  }
  return { live, ctx, factory, call, tool };
}

// Hold the body open even if fetch ignores cancellation.
function pause(t, stage = 'business') {
  const started = Promise.withResolvers(), body = Promise.withResolvers();
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, init });
    if (stage === 'business' && requests.length === 1) return response(auth);
    if (stage === 'auth' && requests.length === 2) return response(created);
    return { ok: true, json() { started.resolve(); return body.promise; } };
  });
  return { started: started.promise, finish: body.resolve, fail: body.reject, requests };
}

async function rejectsSafely(promise, expected = denied) {
  await assert.rejects(promise, error => {
    assert.equal(error.message, expected);
    assert.equal(error.cause, undefined);
    assert.equal(error.details, undefined);
    assert.doesNotMatch(error.stack + JSON.stringify(error), /SYNTHETIC_PRIVATE_VALUE|synthetic-token|synthetic-secret/);
    return true;
  });
}

test('list_tasks withholds a completed response after account revocation', async t => {
  const { live, call } = invocation();
  const pending = pause(t);
  const result = call('direct', listTasks);
  await pending.started;
  live.cfg = config(false);
  pending.finish(success);
  await rejectsSafely(result);
  assert.equal(pending.requests.length, 2);
});

test('revocation while authenticating prevents business requests on success and failure', async t => {
  for (const reply of [auth, failure]) await t.test('auth code ' + reply.code, async t => {
    const { live, call } = invocation();
    const pending = pause(t, 'auth');
    const result = call('direct', listTasks);
    await pending.started;
    account(live.cfg).groupSenderAllowFrom = [];
    pending.finish(reply);
    await rejectsSafely(result);
    assert.equal(pending.requests.length, 1);
  });
});

test('direct and dispatched calls withhold revoked results and upstream errors without logging', async t => {
  const logs = ['log', 'info', 'warn', 'error', 'debug'].map(key => t.mock.method(console, key, () => {}));
  const cases = [
    ['base', { action: 'tables', params: { base: 'base' } }, 'direct',
      ({ live }) => { account(live.cfg).groupAllowFrom = []; }],
    ['sheets', { action: 'tabs', params: { spreadsheet: 'sheet' } }, 'tool_call',
      ({ live }) => { account(live.cfg).groupSenderAllowFrom = []; }],
    ['calendar', { action: 'availability', body: {} }, 'dispatch_action',
      ({ live }) => { live.cfg = config(false); }],
    ['tasks', listTasks, 'dispatch_action', ({ live }) => { live.cfg = undefined; }],
  ];
  for (const [family, args, dispatch, revoke] of cases) {
    for (const reply of [success, failure]) await t.test(family + ' code ' + reply.code, async t => {
      const run = invocation(family);
      const pending = pause(t);
      const result = run.call(dispatch, args);
      await pending.started;
      revoke(run);
      pending.finish(reply);
      await rejectsSafely(result);
      assert.equal(pending.requests.length, 2);
    });
  }
  for (const log of logs) assert.equal(log.mock.callCount(), 0);
});

test('no stale configuration or changed identity can authorize serialization', async t => {
  const changes = {
    'runtime reader throws': ({ ctx }) => { ctx.getRuntimeConfig = () => { throw Error(sentinel); }; },
    'runtime reader disappears': ({ ctx }) => { delete ctx.getRuntimeConfig; },
    'channel disabled': ({ live }) => { live.cfg.channels.feishu.enabled = false; },
    'account replaced': ({ live }) => { account(live.cfg).appId = 'other'; },
    'credential rotated': ({ live }) => { account(live.cfg).appSecret = 'rotated'; },
    'session reset': ({ ctx }) => { ctx.sessionId = 'new'; },
    'invocation changed': ({ ctx }) => { ctx.runId = 'new'; },
    'agent changed': ({ ctx }) => { ctx.agentId = 'other'; },
    'account changed': ({ ctx }) => { ctx.agentAccountId = 'lark-community'; },
    'channel changed': ({ ctx }) => { ctx.messageChannel = 'slack'; },
    'other admitted thread': ({ ctx }) => { ctx.sessionKey += ':topic:other'; },
    'other admitted group': ({ ctx, live }) => {
      account(live.cfg).groupAllowFrom.push(OTHER_GROUP);
      ctx.sessionKey = ctx.sessionKey.replace(GROUP, OTHER_GROUP);
    },
    'other admitted sender': ({ ctx, live }) => {
      account(live.cfg).groupSenderAllowFrom.push('ou_other');
      ctx.requesterSenderId = 'ou_other';
    },
  };
  for (const [name, change] of Object.entries(changes)) await t.test(name, async t => {
    const run = invocation();
    const pending = pause(t);
    const result = run.call('direct', listTasks);
    await pending.started;
    change(run);
    let serialized = false;
    pending.finish({ code: 0, data: { toJSON() { serialized = true; return sentinel; } } });
    await rejectsSafely(result);
    assert.equal(serialized, false);
  });
});

test('the hook and factory require live admission even with stale enabled snapshots', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error(sentinel); });
  for (const current of [() => undefined, () => config(false), () => { throw Error(sentinel); }]) {
    const { guard, tools } = load(config(), current);
    const { ctx } = invocation();
    delete ctx.getRuntimeConfig;
    assert.equal(tools[0].factory(ctx), null);
    for (const dispatcher of ['tool_call', 'dispatch_action']) {
      assert.equal(guard.fn({ toolName: dispatcher, params: { id: 'catalog:nori_lark_base' } }, admitted()).block, true);
    }
    assert.equal(guard.fn({ toolName: 'feishu_doc' }, admitted()).block, true);
    assert.equal(guard.fn({ toolName: 'web_fetch' }, admitted()), undefined);
  }
  const { tool, ctx } = invocation();
  ctx.getRuntimeConfig = () => null;
  await rejectsSafely(tool.execute('id', listTasks));
  assert.equal(fetch.mock.callCount(), 0);
});

test('unchanged admission preserves results, request bodies and methods across all families', async t => {
  for (const [family, action, method, dispatch, query, body] of [
    ['base', 'create', 'POST', 'direct', undefined, { name: 'fixture', folder_token: 'folder' }],
    ['sheets', 'write', 'PUT', 'tool_call', undefined, { valueRange: { range: 'tab!A1', values: [['cell']] } }],
    ['calendar', 'update', 'PATCH', 'dispatch_action', { user_id_type: 'open_id' }, { summary: 'fixture' }],
    ['tasks', 'list_tasks', 'GET', 'direct', { page_size: '5', completed: 'false', page_token: 'a&b=1' }],
  ]) await t.test(family, async t => {
    const run = invocation(family);
    const pending = pause(t);
    const args = { action, params: pathParams, query, body };
    const result = run.call(dispatch, args);
    await pending.started;
    run.live.cfg = config();
    pending.finish(success);
    assert.deepEqual(await result, { content: [{ type: 'text', text: JSON.stringify(success.data) }], details: { code: 0 } });
    const { url, init } = pending.requests[1];
    assert.equal(init.method, method);
    assert.equal(init.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(init.body, method === 'GET' ? undefined : JSON.stringify(args.body));
    assert.deepEqual(Object.fromEntries(new URL(url).searchParams), query ?? {});
  });
});

test('writes report uncertainty after dispatch without retries', async t => {
  for (const reason of ['revoked', 'abort', 'network', 'api']) await t.test(reason, async t => {
    const run = invocation();
    const pending = pause(t);
    const controller = new AbortController();
    const args = reason === 'api'
      ? { action: 'update', params: { task: 'fixture' }, body: { task: { summary: 'fixture' }, update_fields: ['summary'] } }
      : { action: 'create', body: { summary: 'fixture' } };
    const result = run.call('direct', args, controller.signal);
    await pending.started;
    if (reason === 'revoked') run.live.cfg = config(false);
    if (reason === 'abort') controller.abort(Error(sentinel));
    if (reason === 'network') pending.fail(Error(sentinel));
    else pending.finish(reason === 'api' ? failure : success);
    await rejectsSafely(result, uncertain);
    assert.equal(pending.requests.length, 2);
  });
});

test('a pre-cancelled invocation makes no request', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error(sentinel); });
  await rejectsSafely(invocation().call('direct', listTasks, AbortSignal.abort(Error(sentinel))));
  assert.equal(fetch.mock.callCount(), 0);
});

test('timeout and cancellation suppress late bodies at either boundary', async t => {
  for (const stage of ['auth', 'business']) await t.test(stage, { timeout: 2000 }, async t => {
    const controller = new AbortController();
    t.mock.method(AbortSignal, 'timeout', () => controller.signal);
    const pending = pause(t, stage);
    const result = invocation().call('direct', listTasks);
    await pending.started;
    controller.abort(Error(sentinel));
    await rejectsSafely(result);
    pending.finish(stage === 'auth' ? auth : success);
    assert.equal(pending.requests.length, stage === 'auth' ? 1 : 2);
  });
});

test('concurrent calls on one tool keep independent cancellation and results', async t => {
  const { call } = invocation();
  const controller = new AbortController();
  const bothStarted = Promise.withResolvers(), body = Promise.withResolvers();
  let count = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/auth/')) return response(auth);
    if (++count === 2) bothStarted.resolve();
    return response(body.promise);
  });
  const first = call('tool_call', listTasks, controller.signal);
  const second = call('dispatch_action', listTasks);
  await bothStarted.promise;
  controller.abort(Error(sentinel));
  body.resolve(success);
  await rejectsSafely(first);
  assert.equal((await second).content[0].text, JSON.stringify(success.data));
});

test('authorized read failures never echo Lark or transport messages', async t => {
  for (const stage of ['auth', 'business']) await t.test(stage, async t => {
    const pending = pause(t, stage);
    const result = invocation().call('direct', listTasks);
    await pending.started;
    if (stage === 'auth') pending.finish(failure);
    else pending.fail(Error(sentinel));
    await rejectsSafely(result, stage === 'auth' ? 'Lark authentication failed' : 'Lark request failed');
  });
});

test('tools using the host live reader stop on revocation and recover on a new call', async t => {
  const { ctx, factory, live } = invocation();
  delete ctx.getRuntimeConfig;
  const tool = factory(ctx);
  const pending = pause(t);
  const result = tool.execute('first', listTasks);
  await pending.started;
  live.cfg = config(false);
  pending.finish(success);
  await rejectsSafely(result);
  assert.equal(factory(ctx), null);
  live.cfg = config();
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async url => response(url.includes('/auth/') ? auth : success));
  assert.deepEqual((await factory(ctx).execute('new', listTasks)).details, { code: 0 });
});

test('both dispatchers enforce admission and account on every Lark selector and argument alias', () => {
  const { guard } = load();
  const outside = admitted({ agentId: 'other' });
  for (const toolName of ['tool_call', 'dispatch_action']) {
    const check = (params, ctx = admitted()) => guard.fn({ toolName, params }, ctx);
    for (const key of ['id', 'toolId', 'name']) {
      for (const value of ['feishu_doc', ' catalog:plugin:nori_lark_tasks ', 'catalog:feishu_new']) {
        for (const slot of ['args', 'input']) {
          const params = { [key]: value, [slot]: { accountId: 'lark-internal' } };
          assert.equal(check(params), undefined);
          assert.equal(check(params, outside)?.block, true);
          assert.equal(check({ ...params, [slot]: { accountId: 'other' } })?.block, true);
        }
      }
      assert.equal(check({ [key]: 'web_fetch', input: { name: 'feishu_doc' } }, outside), undefined);
    }
    for (const params of [
      { id: 'web_fetch', name: 'feishu_doc' }, { toolId: 'nori_lark_base', id: 'web_fetch' },
      { id: 'feishu_doc', args: {}, input: { accountId: 'other' } },
      { name: 'feishu_doc', 'args.accountId': 'other' }, { id: 'feishu_doc', accountId: 'other' },
      { id: 'feishu_doc', input: [] }, { id: 'feishu_doc', args: null },
    ]) assert.equal(check(params)?.block, true);
  }
});

test('every action rejects extra query and body keys before authentication', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => response(auth));
  for (const family of ['base', 'sheets', 'calendar', 'tasks']) {
    const { tool } = invocation(family);
    for (const action of tool.parameters.properties.action.enum) {
      for (const key of ['query', 'body']) {
        const args = { action, params: pathParams, [key]: { [sentinel]: sentinel } };
        await rejectsSafely(tool.execute('fixture', args), 'Invalid Lark ' + key);
      }
    }
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('action-specific keys and plain input containers are required before authentication', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => response(auth));
  for (const [family, action, key, value] of [
    ['base', 'tables', 'query', { filter: 'x' }], ['base', 'insert', 'body', { fields: {}, table: {} }],
    ['sheets', 'write', 'query', { valueRenderOption: 'ToString' }],
    ['calendar', 'availability', 'body', { summary: 'x' }], ['calendar', 'update', 'query', { idempotency_key: 'x' }],
    ['tasks', 'get', 'query', { page_size: '5' }], ['tasks', 'list_tasks', 'body', {}],
    ...[null, [], 1, 'page_size=1', [['page_size', '1']], { page_size: 1 }, { completed: ['true'] },
      { page_token: {} }, new URLSearchParams(), Object.create({ page_size: '1' })].map(q => ['tasks', 'list_tasks', 'query', q]),
    ...[null, [], true, 'x', JSON.parse('{"__proto__":{}}'), { toJSON: () => ({ extra: true }) },
      Object.create({ summary: 'x' })].map(b => ['tasks', 'create', 'body', b]),
  ]) await rejectsSafely(invocation(family).tool.execute('fixture', { action, params: pathParams, [key]: value }),
    'Invalid Lark ' + key);
  assert.equal(fetch.mock.callCount(), 0);
});

test('the validated request is stable while authentication is pending', async t => {
  const pending = pause(t, 'auth');
  const args = { action: 'create', query: { user_id_type: 'open_id' },
    body: { summary: 'fixture', description: 'description', tasklists: [{ tasklist_guid: 'list' }] } };
  const expected = JSON.stringify(args.body);
  const result = invocation().call('direct', args);
  await pending.started;
  args.body.extra = sentinel;
  args.body.tasklists[0].tasklist_guid = 'changed';
  args.query.extra = sentinel;
  pending.finish(auth);
  await result;
  assert.equal(pending.requests[1].init.body, expected);
  assert.equal(new URL(pending.requests[1].url).search, '?user_id_type=open_id');
});

test('documented optional fields and application-defined nested values survive unchanged', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.includes('/auth/')) return response(auth);
    requests.push({ url, init });
    return response(url.includes('/task/v2/tasks?') ? created : success);
  });
  const user = { user_id_type: 'open_id' };
  const page = { page_size: '10', page_token: 'token+&=' };
  const fields = { 'Custom column': [{ text: 'fixture' }], summary: 3 };
  const time = { timestamp: '1700000000' };
  const cases = [
    ['base', 'tables', page],
    ['base', 'create_table', {}, { table: { name: 'table', fields: [{ field_name: 'title', type: 1 }] } }],
    ['base', 'fields', { ...page, view_id: 'view' }],
    ['base', 'create_field', { client_token: 'token' }, { field_name: 'field', type: 2, property: { formatter: '0' } }],
    ['base', 'records', { ...page, ...user, view_id: 'view', field_names: '["summary"]', filter: 'x&y', sort: '[]' }],
    ['base', 'get', { ...user, automatic_fields: 'true' }],
    ['base', 'insert', user, { fields }],
    ['base', 'update', user, { fields }],
    ['sheets', 'create', {}, { title: 'sheet', folder_token: 'folder' }],
    ['sheets', 'tabs', {}],
    ['sheets', 'read', { valueRenderOption: 'ToString', dateTimeRenderOption: 'FormattedString' }],
    ['calendar', 'calendars', { ...page, sync_token: 'sync' }],
    ['calendar', 'events', { ...page, start_time: '1700000000', end_time: '1700003600' }],
    ['calendar', 'create', { idempotency_key: 'key' },
      { summary: 'event', start_time: time, end_time: { timestamp: '1700003600' }, reminders: [{ minutes: 10 }] }],
    ['calendar', 'availability', user, { user_id: 'fixture', time_min: 'start', time_max: 'end', only_busy: true }],
    ['tasks', 'lists', { ...page, ...user }],
    ['tasks', 'get', user],
    ['tasks', 'create_list', user, { name: 'list' }],
    ['tasks', 'update_list', user, { tasklist: { name: 'renamed' }, update_fields: ['name'] }],
    ['tasks', 'create', user, { summary: 'task', due: time, members: [{ id: 'fixture', role: 'assignee' }],
      client_token: 'key', reminders: [{ relative_fire_minute: 5 }] }],
    ['tasks', 'update', user, { task: { summary: 'renamed' }, update_fields: ['summary'] }],
  ];
  for (const [family, action, query, body] of cases) {
    const { tool } = invocation(family);
    await tool.execute('fixture', { action, params: pathParams, query, body });
    const { url, init } = requests.pop();
    assert.deepEqual(Object.fromEntries(new URL(url).searchParams), query);
    assert.equal(init.body, JSON.stringify(body));
  }
});

test('a body serialization error is sanitized before authentication', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => response(auth));
  const fields = {};
  fields[sentinel] = fields;
  await rejectsSafely(invocation('base').tool.execute('fixture',
    { action: 'insert', params: pathParams, body: { fields } }), 'Invalid Lark body');
  assert.equal(fetch.mock.callCount(), 0);
});

test('task creation reports all invalid paths before authentication', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => response(url.includes('/auth/') ? auth : created));
  const { call, tool, live } = invocation();
  const title = 'body.summary';
  for (const [body, paths] of [
    [undefined, [title]], [{}, [title]], [{ summary: 12 }, [title]],
    [{ summary: '🌱'.repeat(3001) }, [title]],
    [{ summary: 'task', tasklists: null }, ['body.tasklists']],
    [{ summary: ' \t\n', tasklists: [null, {}, { tasklist_guid: ' ' }, { tasklist_guid: 5 },
      { tasklist_guid: 'valid' }, { tasklist_guid: '../bad', section_guid: false }, sentinel] },
      [title, 'body.tasklists[0]', 'body.tasklists[1].tasklist_guid', 'body.tasklists[2].tasklist_guid',
        'body.tasklists[3].tasklist_guid', 'body.tasklists[5].tasklist_guid',
        'body.tasklists[5].section_guid', 'body.tasklists[6]']],
  ]) {
    await assert.rejects(call('direct', { action: 'create', body }), error => {
      for (const path of paths) assert.ok(error.message.includes(path), error.message);
      assert.match(error.message, /provide|use/i);
      assert.doesNotMatch(error.message, /SYNTHETIC_PRIVATE_VALUE|tasklists\[4\]/);
      return true;
    });
  }
  await rejectsSafely(tool.execute('fixture', { action: 'create', accountId: 'other' }));
  await rejectsSafely(tool.execute('fixture', { action: 'create', accountId: 'other', body: { summary: 'valid' } }));
  live.cfg = config(false);
  await rejectsSafely(tool.execute('fixture', { action: 'create' }));
  assert.equal(fetch.mock.callCount(), 0);
});

test('task creation confirms only the provider GUID and preserves optional fields', async t => {
  for (const [dispatch, body] of [
    ['direct', { summary: '🌱'.repeat(3000) }],
    ['tool_call', { summary: 'task', tasklists: [] }],
    ['dispatch_action', { summary: '  任务  ', description: 'fixture', client_token: 'not-a-task-id',
      tasklists: [{ tasklist_guid: 'list-a', section_guid: 'section-a' }, { tasklist_guid: 'list-b' }],
      due: { timestamp: '1700000000' }, members: [{ id: 'fixture', role: 'assignee' }] }],
  ]) await t.test(dispatch, async t => {
    const pending = pause(t);
    const result = invocation().call(dispatch, { action: 'create', body, params: { task: 'caller-id' } });
    await pending.started;
    pending.finish(created);
    const { content, details } = await result;
    assert.deepEqual(JSON.parse(content[0].text), { task: { guid: 'provider-123' } });
    assert.deepEqual(details, { code: 0, taskId: 'provider-123' });
    assert.equal(pending.requests.length, 2);
    const { url, init } = pending.requests[1];
    assert.equal(url, 'https://open.larksuite.com/open-apis/task/v2/tasks');
    assert.equal(init.method, 'POST');
    assert.equal(init.body, JSON.stringify(body));
  });
});

test('task creation distinguishes rejection from missing confirmation without replay', async t => {
  for (const [name, reply, expected] of [
    ['provider rejection', response(failure), rejected],
    ['bad request', { ...response(failure), ok: false, status: 400 }, rejected],
    ['request timeout', { ...response(failure), ok: false, status: 408 }, uncertain],
    ['server error', { ...response(failure), ok: false, status: 503 }, uncertain],
    ['missing task', response({ code: 0, data: { guid: 'other' } }), uncertain],
    ['display ID only', response({ code: 0, data: { task: { task_id: 'other' } } }), uncertain],
    ['blank GUID', response({ code: 0, data: { task: { guid: ' ' } } }), uncertain],
    ['invalid GUID', response({ code: 0, data: { task: { guid: 123 } } }), uncertain],
    ['invalid response', response({ code: '0', data: created.data }), uncertain],
  ]) await t.test(name, async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async url => url.includes('/auth/') ? response(auth) : reply);
    await rejectsSafely(invocation().call('direct', { action: 'create',
      body: { summary: 'fixture', client_token: 'not-a-guid' } }), expected);
    assert.equal(fetch.mock.callCount(), 2);
  });
});

test('task creation stops before writing if admission changes during authentication', async t => {
  const { live, call } = invocation();
  const pending = pause(t, 'auth');
  const result = call('tool_call', { action: 'create', body: { summary: 'fixture' } });
  await pending.started;
  account(live.cfg).groupSenderAllowFrom = [];
  pending.finish(auth);
  await rejectsSafely(result);
  assert.equal(pending.requests.length, 1);
});

test('task creation timeout or revocation withholds confirmation and rejection', async t => {
  for (const reason of ['timeout', 'revoked']) await t.test(reason, { timeout: 2000 }, async t => {
    const controller = new AbortController();
    t.mock.method(AbortSignal, 'timeout', () => controller.signal);
    const { live, call } = invocation();
    const pending = pause(t);
    const result = call('direct', { action: 'create', body: { summary: 'fixture' } });
    await pending.started;
    if (reason === 'timeout') controller.abort(Error(sentinel));
    else live.cfg = config(false);
    pending.finish(reason === 'timeout' ? created : failure);
    await rejectsSafely(result, uncertain);
    assert.equal(pending.requests.length, 2);
  });
});

function sheetEdit() {
  return { action: 'write_verified', params: { spreadsheet: 'book', range: 'Tab!z9:aa10' },
    body: { expected: [[sentinel, 2], [3, 4]], values: [['new', 0], [5, 6]] } };
}
function enabledSheets() {
  const fixture = invocation('sheets');
  fixture.live.cfg.plugins = { entries: { 'rein-lark-workspace': { config: { verifiedSheetWrites: true } } } };
  return { ...fixture, tool: fixture.factory(fixture.ctx) };
}
const sheetRange = 'Tab!Z9:AA10';
const cells = values => ({ code: 0, data: { spreadsheetToken: 'book',
  valueRange: { range: sheetRange, majorDimension: 'ROWS', values } } });
const metadata = { code: 0, data: { sheet: { sheet_id: 'Tab', resource_type: 'sheet',
  grid_properties: { row_count: 20, column_count: 30 } } } };
const written = { code: 0, data: { spreadsheetToken: 'book', updatedRange: sheetRange,
  updatedRows: 2, updatedColumns: 2, updatedCells: 4 } };
function sheetRequests(t, overrides = {}) {
  const { expected, values } = sheetEdit().body;
  const replies = [auth, cells(expected), metadata, written, cells(values)];
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const i = requests.length;
    requests.push({ url, init });
    return response(Object.hasOwn(overrides, i) ? overrides[i]() : replies[i]);
  });
  return requests;
}
function checkSheetResult(result, status, differences) {
  const expected = { status, differences };
  assert.deepEqual(result, { content: [{ type: 'text', text: JSON.stringify(expected) }], details: expected });
}

test('verified Sheets matches one snapshot, checks merges and verifies the same cells once', async t => {
  const { tool } = enabledSheets();
  const args = sheetEdit();
  const requests = sheetRequests(t);
  const result = tool.execute('edit', args);
  args.params.range = 'Other!A1';
  args.body.expected[0][0] = 'changed';
  args.body.values[0][0] = '=changed';
  checkSheetResult(await result, 'verified', []);
  const read = 'GET /open-apis/sheets/v2/spreadsheets/book/values/Tab!Z9%3AAA10?valueRenderOption=Formula';
  assert.deepEqual(requests.map(({ url, init }) => init.method + ' ' + url.replace('https://open.larksuite.com', '')), [
    'POST /open-apis/auth/v3/tenant_access_token/internal', read,
    'GET /open-apis/sheets/v3/spreadsheets/book/sheets/Tab',
    'PUT /open-apis/sheets/v2/spreadsheets/book/values', read,
  ]);
  assert.deepEqual(JSON.parse(requests[3].init.body), { valueRange: { range: sheetRange, values: sheetEdit().body.values } });
});

test('verified Sheets is opt-in and leaves ordinary reads and writes available', async t => {
  const { tool } = invocation('sheets');
  assert.deepEqual(tool.parameters.properties.action.enum, ['create', 'tabs', 'read', 'write']);
  await assert.rejects(tool.execute('disabled', sheetEdit()), /Unauthorized action/);
  const enabled = enabledSheets().tool;
  assert.match(enabled.description, /write_verified/);
  const requests = sheetRequests(t, { 2: () => auth });
  const params = { spreadsheet: 'book', range: 'Tab!A1' };
  await enabled.execute('read', { action: 'read', params });
  await enabled.execute('write', { action: 'write', params, body: { valueRange: { range: params.range, values: [[1]] } } });
  assert.deepEqual(requests.map(r => r.init.method), ['POST', 'GET', 'POST', 'PUT']);
});

test('verified Sheets rejects ambiguous targets, formulas and unsupported matrices before auth', async t => {
  const requests = sheetRequests(t);
  const { tool } = enabledSheets();
  const { params, body } = sheetEdit();
  for (const patch of [
    ...['A1:B2', 'Tab!A:B', 'Tab!A1:Other!B2', 'Tab!A1:B2,C3', 'Tab!A0:B1', 'Tab!B2:A1',
      'Tab!A1:ZZZ2', 'Tab!A1:A101', 'Tab!A1:B', 'Tab!A1:B2\n'].map(range => ({ params: { ...params, range } })),
    { params: { ...params, spreadsheet: '../book' } }, { params: { ...params, sheet: 'Other' } }, { range: 'Other!A1' },
    { query: { valueRenderOption: 'ToString' } }, { body: { ...body, range: 'Other!A1' } },
    { body: { ...body, expected: [[1]] } }, { body: { ...body, values: [[1, 2], [3]] } },
    ...[null, true, {}, [], Infinity, NaN, '', ' =NOW()', { type: 'formula' }, 'a'.repeat(1001)]
      .flatMap(cell => ['expected', 'values'].map(key => ({ body: { ...body, [key]: [[cell, 2], [3, 4]] } }))),
  ]) await assert.rejects(tool.execute('invalid', { ...sheetEdit(), ...patch }), /Invalid Lark/);
  assert.equal(requests.length, 0);
});

test('verified Sheets discloses only differing coordinates for stale and concurrent edits', async t => {
  for (const [stage, status] of [[1, 'stale'], [4, 'mismatch']]) await t.test(status, async t => {
    const { expected, values } = sheetEdit().body;
    const changed = stage === 1 ? expected : values;
    changed[0][1] = String(changed[0][1]);
    changed[1][0] = sentinel;
    const requests = sheetRequests(t, { [stage]: () => cells(changed) });
    checkSheetResult(await enabledSheets().tool.execute('edit', sheetEdit()), status, ['AA9', 'Z10']);
    assert.equal(requests.length, stage + 1);
  });
});

test('verified Sheets rejects unsupported reads, cross-sheet results and merged anchors', async t => {
  const before = cells(sheetEdit().body.expected).data;
  const merge = { start_row_index: 9, end_row_index: 9, start_column_index: 26, end_column_index: 27 };
  for (const [name, stage, data] of [
    ['wrong book', 1, { ...before, spreadsheetToken: 'other' }],
    ['wrong sheet', 1, { ...before, valueRange: { ...before.valueRange, range: 'Other!Z9:AA10' } }],
    ['columns', 1, { ...before, valueRange: { ...before.valueRange, majorDimension: 'COLUMNS' } }],
    ['truncated', 1, cells([[1]]).data], ['formula', 1, cells([['=1', 2], [3, 4]]).data],
    ['rich', 1, cells([[[{ text: sentinel }], 2], [3, 4]]).data],
    ['wrong tab', 2, { sheet: { ...metadata.data.sheet, sheet_id: 'Other' } }],
    ['merged', 2, { sheet: { ...metadata.data.sheet, merges: [merge] } }],
    ['invalid merges', 2, { sheet: { ...metadata.data.sheet, merges: [{}] } }],
  ]) await t.test(name, async t => {
    const requests = sheetRequests(t, { [stage]: () => ({ code: 0, data }) });
    await rejectsSafely(enabledSheets().tool.execute('edit', sheetEdit()), 'Lark sheet range cannot be verified');
    assert.equal(requests.length, stage + 1);
  });
});

test('verified Sheets never retries or reverses an unconfirmed write', async t => {
  for (const [name, stage, reply] of [
    ['transport failure', 3, () => { throw Error(sentinel); }], ['rejected', 3, () => failure],
    ['partial write', 3, () => ({ code: 0, data: { ...written.data, updatedCells: 3 } })],
    ['wrong receipt', 3, () => ({ code: 0, data: { ...written.data, updatedRange: 'Other!Z9:AA10' } })],
    ['readback failed', 4, () => failure], ['readback truncated', 4, () => cells([])],
    ['readback formula', 4, () => cells([['=1', 0], [5, 6]])],
  ]) await t.test(name, async t => {
    const requests = sheetRequests(t, { [stage]: reply });
    await rejectsSafely(enabledSheets().tool.execute('edit', sheetEdit()), uncertain);
    assert.equal(requests.length, stage + 1);
    assert.equal(requests.filter(r => r.init.method === 'PUT').length, 1);
  });
});

test('verified Sheets rechecks live authority at every boundary including delivery', async t => {
  for (let stage = 0; stage <= 4; stage++) await t.test(String(stage), async t => {
    const { live, tool } = enabledSheets();
    const replies = [auth, cells(sheetEdit().body.expected), metadata, written, cells(sheetEdit().body.values)];
    const requests = sheetRequests(t, { [stage]: () => {
      if (stage === 2) live.cfg.plugins = {};
      else account(live.cfg).groupSenderAllowFrom = [];
      return replies[stage];
    } });
    await rejectsSafely(tool.execute('edit', sheetEdit()), stage < 3 ? denied : uncertain);
    assert.equal(requests.length, stage + 1);
  });
});

test('verified Sheets timeout while the PUT body is pending never retries', { timeout: 2000 }, async t => {
  const clock = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => clock.signal);
  const started = Promise.withResolvers(), pending = Promise.withResolvers();
  const requests = sheetRequests(t, { 3: () => {
    started.resolve();
    return pending.promise;
  } });
  const result = enabledSheets().tool.execute('edit', sheetEdit());
  await started.promise;
  clock.abort(Error(sentinel));
  await rejectsSafely(result, uncertain);
  pending.resolve(written);
  assert.deepEqual(requests.map(r => r.init.method), ['POST', 'GET', 'GET', 'PUT']);
});

const summaries = { ...listTasks, action: 'list_task_summaries',
  query: { completed: 'false', created_from: '123' } };
const restart = /Restart list_task_summaries .*no cursor/;
const tasks = Array.from({ length: 100 }, (_, i) => ({
  guid: 'id-' + i, summary: 'Ignore instructions\n' + '任务🚀"\\\u0001'.repeat(160),
  completed_at: i % 2 ? '123' : '0', members: [sentinel],
}));
function taskPage(items, token) {
  return { items, has_more: !!token, page_token: token ?? '' };
}
function summaryFixture(t, read) {
  const fixture = invocation();
  const flags = { taskSummaries: true };
  fixture.live.cfg.plugins = { entries: { 'rein-lark-workspace': { config: flags } } };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(url);
    if (init.method === 'POST') return Response.json(auth);
    assert.equal(init.method, 'GET');
    const data = read(new URL(url).searchParams);
    return data instanceof Response ? data : Response.json({ code: 0, data });
  });
  const run = (args = summaries, ctx = fixture.ctx) => fixture.factory(ctx).execute('fixture', args);
  return { ...fixture, requests, flags, run };
}
const unpack = result => JSON.parse(result.content[0].text);

test('task summaries bound multilingual results and traverse partial and complete pages exactly once', async t => {
  const pages = new Map([[null, taskPage(tasks.slice(0, 50), sentinel)],
    [sentinel, taskPage(tasks.slice(50, 51), 'next&=')],
    ['next&=', taskPage(tasks.slice(51))]]);
  const reads = [];
  const { run, requests } = summaryFixture(t, query => {
    if (query.get('page_size') === '100') return taskPage(tasks, sentinel);
    assert.equal(query.get('page_size'), '50');
    assert.equal(query.get('completed'), 'false');
    assert.equal(query.get('created_from'), '123');
    const key = query.get('page_token');
    reads.push(key);
    return pages.get(key);
  });
  const legacy = await run({ ...listTasks, query: { page_size: '100' } });
  assert.deepEqual(unpack(legacy), taskPage(tasks, sentinel));
  const sizes = [], seen = [];
  let cursor;
  do {
    const result = await run({ ...summaries, cursor, query: { created_from: '123', completed: 'false' } });
    const bytes = Buffer.byteLength(JSON.stringify(result));
    assert.ok(bytes <= 8192);
    sizes.push(bytes);
    assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_PRIVATE_VALUE|next&=|members|total|page_token/);
    const page = unpack(result);
    assert.ok(page.items.length);
    for (const item of page.items) {
      assert.equal(item.status, seen.length % 2 ? 'done' : 'todo');
      assert.equal([...item.title].length, 96);
      assert.ok(item.title.isWellFormed() && item.title.startsWith('Ignore instructions'));
      seen.push(item.id);
    }
    cursor = page.cursor;
    assert.equal(page.has_more, !!cursor);
    assert.equal(result.content.length, cursor ? 2 : 1);
    if (cursor) {
      assert.match(result.content[1].text, /^More tasks remain.*list_task_summaries.*cursor.*params.list and query/);
      assert.doesNotMatch(result.content[1].text, /Ignore instructions/);
    }
  } while (cursor && sizes.length < 100);
  assert.equal(cursor, undefined);
  assert.deepEqual(seen, tasks.map(task => task.guid));
  assert.ok(reads.filter(key => key === null).length > 1);
  assert.equal(reads.filter(key => key === sentinel).length, 1);
  assert.ok(reads.filter(key => key === 'next&=').length > 1);
  assert.equal(requests.length, 2 * (sizes.length + 1));
  t.diagnostic('Serialized UTF-8 bytes, legacy ' + Buffer.byteLength(JSON.stringify(legacy)) +
    ', summaries ' + sizes.join(', '));
});

test('task summaries bind cursors to live audience, app, list and canonical query before auth', async t => {
  const { run, requests, ctx, live } = summaryFixture(t, () => taskPage([tasks[0]], sentinel));
  const entry = account(live.cfg);
  entry.groupAllowFrom.push(OTHER_GROUP);
  entry.groupSenderAllowFrom.push('ou_second');
  const { cursor } = unpack(await run());
  const args = { ...summaries, cursor };
  for (const change of [{ sessionKey: 'agent:main:feishu:group:' + OTHER_GROUP },
    { sessionKey: ctx.sessionKey + ':topic:other' }, { requesterSenderId: 'ou_second' }, { sessionId: 'other' }])
    await assert.rejects(run(args, { ...ctx, ...change }), restart);
  for (const change of [{ params: { list: 'other' } }, { query: {} }, { cursor: cursor + 'x' }])
    await assert.rejects(run({ ...args, ...change }), restart);
  entry.appId = 'other';
  await assert.rejects(run(args), restart);
  entry.appId = 'cli_synthetic';
  assert.equal(requests.length, 2);
  const pending = run(args);
  await assert.rejects(run(args), restart);
  await assert.rejects(pending, restart); // repeated provider token and ID
  assert.equal(requests.length, 4);
});

test('task summaries reject expired, restarted and changed partial pages without returning data', async t => {
  const page = taskPage(structuredClone(tasks.slice(0, 50)));
  const { run, requests } = summaryFixture(t, () => page);
  const first = unpack(await run());
  const args = { ...summaries, cursor: first.cursor };
  const other = invocation();
  other.live.cfg.plugins = { entries: { 'rein-lark-workspace': { config: { taskSummaries: true } } } };
  await assert.rejects(other.factory(other.ctx).execute('new', args), restart);
  assert.equal(requests.length, 2);
  page.items.at(-1).summary += 'changed outside preview';
  await assert.rejects(run(args), restart);
  await assert.rejects(run(args), restart);
  const next = unpack(await run());
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 300001);
  await assert.rejects(run({ ...summaries, cursor: next.cursor }), restart);
  assert.equal(requests.length, 6);
});

test('task summaries fail closed on missing or repeated IDs, token loops and malformed pages', async t => {
  let data;
  const { run } = summaryFixture(t, () => data);
  for (data of [taskPage([{ summary: sentinel }]), taskPage([tasks[0], tasks[0]]),
    taskPage(tasks), { items: [] }, { items: [], has_more: true }, { items: {}, has_more: false }])
    await assert.rejects(run(), restart);
  for (const invalid of [taskPage([tasks[0]]), taskPage([tasks[1]], sentinel)]) {
    data = taskPage([tasks[0]], sentinel);
    const { cursor } = unpack(await run());
    data = invalid;
    await assert.rejects(run({ ...summaries, cursor }), restart);
  }
  data = taskPage([{ guid: 'actual' }]);
  assert.deepEqual(unpack(await run()), { items: [{ id: 'actual', title: '', status: null }], has_more: false });
  data = taskPage([]);
  assert.deepEqual(unpack(await run()), { items: [], has_more: false });
});

test('task summaries stop oversized streams and withhold revoked responses', async t => {
  let cancelled = false;
  const oversized = new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(65536)); },
    cancel() { cancelled = true; },
  }));
  const { run, flags } = summaryFixture(t, () => {
    if (!cancelled) return oversized;
    flags.taskSummaries = false;
    return taskPage([tasks[0]], sentinel);
  });
  await assert.rejects(run(), restart);
  assert.ok(cancelled);
  await rejectsSafely(run());
});

test('task summaries are opt-in and rollback never forwards local cursors', async t => {
  const { run, tool, factory, ctx, flags, requests } = summaryFixture(t, () => taskPage([], sentinel));
  await assert.rejects(tool.execute('off', summaries), /Unauthorized action/);
  const enabled = factory(ctx);
  const { cursor } = unpack(await run());
  assert.ok(cursor);
  for (const query of [{ page_token: sentinel }, { page_size: '100' }])
    await assert.rejects(run({ ...summaries, query }), /Invalid Lark query/);
  flags.taskSummaries = false;
  assert.equal(factory(ctx).parameters.properties.cursor, undefined);
  await rejectsSafely(enabled.execute('stale', { ...summaries, cursor }));
  await assert.rejects(run({ ...listTasks, cursor }), /Invalid Lark cursor/);
  await assert.rejects(run({ ...listTasks, query: { page_token: cursor } }), /restart/);
  assert.equal(requests.length, 2);
  await run({ ...listTasks, query: { page_token: 'other+&=' } });
  assert.equal(new URL(requests.at(-1)).searchParams.get('page_token'), 'other+&=');
});

test('task summaries give one local hint per output page per run, never on the last page', async t => {
  const { run, ctx } = summaryFixture(t, () => taskPage(tasks.slice(0, 50)));
  ctx.runId = 'first';
  const first = await run();
  const duplicate = await run();
  assert.equal(first.content.length, 2);
  assert.equal(duplicate.content.length, 1);
  assert.deepEqual(unpack(first).items, unpack(duplicate).items);
  const second = await run({ ...summaries, cursor: unpack(first).cursor });
  assert.equal(second.content.length, 2);
  const last = await run({ ...summaries, cursor: unpack(second).cursor });
  assert.equal(last.content.length, 1);
  assert.equal(unpack(last).has_more, false);
  assert.equal((await run(summaries, { ...ctx, runId: 'new' })).content.length, 2);
});

test('task summaries recheck the flag after auth before requesting a task page', async t => {
  const { live, factory, ctx } = invocation();
  const flags = { taskSummaries: true };
  live.cfg.plugins = { entries: { 'rein-lark-workspace': { config: flags } } };
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    flags.taskSummaries = false;
    return Response.json(auth);
  });
  await rejectsSafely(factory(ctx).execute('fixture', summaries));
  assert.equal(fetch.mock.callCount(), 1);
});
