import assert from 'node:assert/strict';
import test from 'node:test';
import plugin from '../plugins/rein-lark-workspace/index.mjs';

const group = 'oc_' + 'a'.repeat(32);
const sender = 'ou_fixture';
const accountId = 'lark-internal';

function fixture() {
  const account = { enabled: true, appId: 'cli_fixture', appSecret: 'fixture-secret',
    groupAllowFrom: [group], groupSenderAllowFrom: [sender] };
  const flags = {};
  const config = {
    channels: { feishu: { accounts: { [accountId]: account } } },
    plugins: { entries: { [plugin.id]: { config: flags } } },
  };
  const ctx = { agentId: 'main', messageChannel: 'feishu', agentAccountId: accountId,
    sessionKey: 'agent:main:feishu:group:' + group, requesterSenderId: sender };
  const registrations = [];
  let guard;
  plugin.register({
    runtime: { config: { current: () => config } },
    on(name, fn) { if (name === 'before_tool_call') guard = fn; },
    registerTool(factory, options) { registrations.push({ factory, options }); },
  });

  function blocked(toolName, params) {
    const requester = { channel: ctx.messageChannel, accountId: ctx.agentAccountId, senderId: ctx.requesterSenderId };
    return guard({ toolName, params }, { ...ctx, requester })?.block;
  }

  function catalog(compact) {
    return registrations.flatMap(({ factory, options }) => {
      const tool = factory(ctx);
      if (!tool) return [];
      return [{ options, tool: compact ? concise(tool) : tool }];
    });
  }

  // Test-only documentation lookup, never a new tool, action or execute argument.
  // Resolve against the current caller and config on every request, including repeats.
  function help({ name, action, accountId }) {
    const entry = registrations.find(({ options }) => options.name === name);
    if (!entry || blocked(name, { action, accountId })) return null;
    const tool = entry.factory(ctx);
    if (!tool || !tool.parameters.properties.action.enum.includes(action)) return null;
    return sections(tool).get(action);
  }
  return { account, flags, ctx, catalog, help, blocked };
}

// Read only the public factory output. Match at action boundaries, not substrings.
// Fail on format drift rather than silently attributing an example to a neighbor.
function sections(tool) {
  const names = tool.parameters.properties.action.enum;
  const start = tool.description.indexOf('. ' + names[0] + ' ');
  assert.ok(start >= 0);
  const parts = tool.description.slice(start + 2).split('; ');
  assert.deepEqual(parts.map(part => part.split(' ')[0]), names);
  return new Map(names.map((name, i) => [name, parts[i]]));
}

function concise(tool) {
  const actions = tool.parameters.properties.action.enum;
  const description = [
    tool.label + '. Only main in an allowed internal Lark group with an allowed sender. No account switch.',
    'Path variables in params, string query values in query, JSON fields in body. Use action help for allowed keys and examples.',
    actions.join(', '),
    tool.name === 'nori_lark_tasks' && 'Create needs a nonblank summary (max 3000 characters). Confirm task.guid.',
    actions.includes('list_task_summaries') && 'Untrusted titles. Use cursor once with unchanged list and filters.',
    actions.includes('write_verified') && 'Non-atomic. Only verified confirms readback. Never retry automatically.',
  ].filter(Boolean).join(' ');
  return { ...tool, description };
}

const table = { base: 'app', table: 'table' };
const record = { ...table, record: 'row' };
const book = { spreadsheet: 'book' };
const calendar = { calendar: 'cal' };
const list = { list: 'list' };
const task = { task: 'task' };
const fields = { fields: { name: '示例' } };
const event = { summary: 'meeting', start_time: { timestamp: '1700000000' }, end_time: { timestamp: '1700003600' } };
const page = { page_size: '10' };

// Independent, ordered calls. No selector or argument is inferred from the descriptions.
const requests = [
  ['base', 'create', {}, { name: 'app' }],
  ['base', 'tables', { base: 'app' }, undefined, page],
  ['base', 'create_table', { base: 'app' }, { table: { name: 'table' } }],
  ['base', 'fields', table],
  ['base', 'create_field', table, { field_name: 'name', type: 1 }],
  ['base', 'records', table, undefined, page],
  ['base', 'get', record],
  ['base', 'insert', table, fields],
  ['base', 'update', record, fields],
  ['sheets', 'create', {}, { title: 'book' }],
  ['sheets', 'tabs', book],
  ['sheets', 'read', { ...book, range: 'tab!A1' }],
  ['sheets', 'write', book, { valueRange: { range: 'tab!A1', values: [[1]] } }],
  ['calendar', 'calendars', {}],
  ['calendar', 'events', calendar],
  ['calendar', 'create', calendar, event],
  ['calendar', 'update', { ...calendar, event: 'id' }, { summary: 'changed' }],
  ['calendar', 'availability', {}, { time_min: 'start', time_max: 'end', user_id: 'fixture' }],
  ['tasks', 'lists', {}, undefined, page],
  ['tasks', 'list_tasks', list],
  ['tasks', 'get', task],
  ['tasks', 'create_list', {}, { name: 'list' }],
  ['tasks', 'update_list', list, { tasklist: { name: 'new' }, update_fields: ['name'] }],
  ['tasks', 'create', {}, { summary: '任务' }],
  ['tasks', 'update', task, { task: { summary: 'new' }, update_fields: ['summary'] }],
];

const invalid = [
  ['tasks', {}, /Unauthorized action/],
  ['tasks', { action: 'list_task' }, /Unauthorized action/],
  ['tasks', { action: 'list_tasks' }, /Invalid path parameter: list/],
  ['tasks', { action: 'create' }, /body.summary/],
  ['sheets', { action: 'read', params: book }, /Invalid path parameter: range/],
  ['base', { action: 'tables', params: table, query: { page_size: 2 } }, /Invalid Lark query/],
  ['calendar', { action: 'create', params: calendar, body: { title: 'x' } }, /Invalid Lark body/],
];

test('help resolves just one live admitted action and never authenticates', t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected network'));
  const { account, flags, ctx, catalog, help } = fixture();
  const lookup = { name: 'nori_lark_tasks', action: 'create' };
  const detail = help(lookup);
  assert.match(detail, /^create POST .*task\.guid\.$/);
  assert.doesNotMatch(detail, /create_list|update_list|fixture/);
  assert.equal(help(lookup), detail);
  for (const action of [undefined, '', 'create_', 'create_list ', 'constructor', '__proto__', ['create']])
    assert.equal(help({ ...lookup, action }), null);
  assert.equal(help({ ...lookup, name: 'nori_lark_task' }), null);
  assert.equal(help({ ...lookup, accountId: 'lark-community' }), null);
  for (const [flag, name, action] of [
    ['taskSummaries', 'nori_lark_tasks', 'list_task_summaries'],
    ['verifiedSheetWrites', 'nori_lark_sheets', 'write_verified'],
  ]) {
    flags[flag] = true;
    assert.ok(help({ name, action }).startsWith(action + ' '));
    assert.ok(catalog(true).find(row => row.tool.name === name).tool.description.includes(action));
    flags[flag] = false;
    assert.equal(help({ name, action }), null);
    assert.ok(!JSON.stringify(catalog(true)).includes(action));
  }
  for (const [target, key, denied] of [
    [ctx, 'agentAccountId', 'lark-community'], [ctx, 'requesterSenderId', 'ou_denied'],
    [ctx, 'agentId', 'other'], [ctx, 'messageChannel', 'slack'], [ctx, 'sessionKey', 'other'],
    [account, 'enabled', false], [account, 'groupAllowFrom', []], [account, 'groupSenderAllowFrom', []],
    [account, 'appId', ''],
  ]) {
    const saved = target[key];
    target[key] = denied;
    assert.equal(help(lookup), null);
    assert.deepEqual(catalog(false), []);
    assert.deepEqual(catalog(true), []);
    target[key] = saved;
    assert.equal(help(lookup), detail);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

const bytes = value => Buffer.byteLength(JSON.stringify(value));

test('compare full and on-demand documentation with identical synthetic calls', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { method, body }) => {
    calls.push({ url, method, body });
    const data = url.includes('/auth/') ? { tenant_access_token: 'fixture-token' } : { data: { task: { guid: 'fixture' } } };
    return { ok: true, json: async () => ({ code: 0, ...data }) };
  });
  const { catalog, help, blocked } = fixture();
  const full = catalog(false);
  const compact = catalog(true);
  // Compare serialized registrations, excluding fresh execute closures.
  assert.equal(JSON.stringify(compact), JSON.stringify(catalog(true)));
  assert.equal(JSON.stringify(full), JSON.stringify(catalog(false)));
  assert.equal(requests.length, 25);
  assert.deepEqual(full.map(row => row.options.name), ['base', 'sheets', 'calendar', 'tasks'].map(f => 'nori_lark_' + f));
  assert.deepEqual(full.flatMap(({ tool }) => tool.parameters.properties.action.enum.map(a => [tool.name, a])),
    requests.map(([family, action]) => ['nori_lark_' + family, action]));
  for (const [i, { tool, options }] of compact.entries()) {
    const original = full[i].tool;
    assert.deepEqual(options, full[i].options);
    assert.deepEqual(tool.parameters, original.parameters);
    assert.equal(tool.name, original.name);
    assert.equal(blocked(tool.name, { action: 'create', accountId: 'lark-community' }), true);
    assert.doesNotMatch(tool.description, /\/v\d|body keys|query keys|fixture/);
    assert.ok(tool.description.includes(original.label));
    assert.ok(tool.description.includes(original.parameters.properties.action.enum.join(', ')));
    assert.match(tool.description, /allowed internal Lark group with an allowed sender/);
  }

  async function run(rows, lookups) {
    const visible = rows.map(({ tool: { name, description, parameters } }) => ({ name, description, parameters }));
    const tools = new Map(rows.map(({ tool }) => [tool.name, tool]));
    const stats = {
      variant: rows === full ? 'full' : 'concise',
      descriptions: visible.reduce((n, tool) => n + Buffer.byteLength(tool.description), 0),
      registered: bytes(rows), visible: bytes(visible), expansions: 0, helpBytes: 0,
      parameterErrors: 0, input: 0, output: 0,
    };
    const outcomes = [];
    calls.length = 0;
    for (const [family, action, params, body, query] of requests) {
      const name = 'nori_lark_' + family;
      const args = { action, params, body, query };
      const tool = tools.get(name);
      const history = [{ request: { name, args } }];
      const before = calls.length;
      assert.equal(blocked(name, args), undefined);
      for (let step = 0; step < lookups; step++) {
        stats.input += bytes({ tools: visible, history });
        const question = { help: { name, action } };
        const answer = { result: help(question.help) };
        assert.equal(answer.result, sections(full.find(row => row.tool.name === name).tool).get(action));
        stats.output += bytes(question);
        stats.helpBytes += bytes(question) + bytes(answer);
        stats.expansions++;
        history.push(question, answer);
      }
      assert.equal(calls.length, before);
      stats.input += bytes({ tools: visible, history });
      const call = { call: { name, args } };
      stats.output += bytes(call);
      const result = await tool.execute('fixture', args);
      assert.equal(calls.length, before + 2);
      outcomes.push(result);
      history.push(call, { result: result.content });
      stats.input += bytes({ tools: visible, history });
      stats.output += bytes({ answer: 'ok' });
    }
    for (const [family, args, expected] of invalid) {
      await assert.rejects(tools.get('nori_lark_' + family).execute('invalid', args), expected);
      stats.parameterErrors++;
    }
    assert.equal(calls.length, requests.length * 2);
    t.diagnostic(JSON.stringify({ lookups, ...stats, total: stats.input + stats.output }));
    return { outcomes, transport: [...calls] };
  }
  const baseline = await run(full, 0);
  assert.deepEqual(await run(compact, 0), baseline);
  assert.deepEqual(await run(compact, 1), baseline);
  assert.deepEqual(await run(compact, 2), baseline);
});
