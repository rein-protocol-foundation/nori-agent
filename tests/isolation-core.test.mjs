// Regression coverage for the retained isolation-core library. These tests used
// to run through the withdrawn rein-discord and rein-slack adapters; they now use
// a test-only policy adapter so the primitives stay covered without a channel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, statSync, linkSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createScopedOwner, sessionKey, createOwnerQueue } from '../packages/isolation-core/scope.mjs';
import { createMemberMemory, MEMORY_READ_PAGE_SIZE, MEMORY_READ_MAX_BYTES } from '../packages/isolation-core/memory.mjs';
import { createTurnControl, getHostTurnControl } from '../packages/isolation-core/turn-control.mjs';
import { splitReply } from '../packages/isolation-core/reply-chunks.mjs';
import { profileLabel } from '../packages/isolation-core/inbound.mjs';
import { ids, config, event, resolveOwner, createMemoryToolFactory, createIsolatedReceiver, assertRuntime, baseRuntime,
  PUBLIC_TOOLS, PRIVATE_TOOLS, CHANNEL_TOOLS } from './fixtures/isolation-core-adapter.mjs';

const dm = (overrides = {}) => event({ spaceId: undefined, channelId: ids.dm, kind: 'direct', ...overrides });
const FAIL_INSERT = "CREATE TRIGGER fail_generation BEFORE INSERT ON scopes BEGIN SELECT RAISE(ABORT,'simulated reset write failure'); END";
const FAIL_UPDATE = "CREATE TRIGGER fail_generation BEFORE UPDATE ON scopes BEGIN SELECT RAISE(ABORT,'simulated reset write failure'); END";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rein-isolation-core-'));
  const c = config(join(dir, 'private/member.sqlite'));
  const memory = createMemberMemory(c.memoryPath);
  t.after(() => { memory.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, c, memory, turns: createTurnControl(), a: resolveOwner(c, event()),
    b: resolveOwner(c, event({ senderId: ids.bob })), privateA: resolveOwner(c, dm()) };
}
const context = (owner, memory) => ({ messageChannel: 'discord', agentId: 'main', agentAccountId: 'default',
  nativeChannelId: owner.channelId, requesterSenderId: owner.senderId,
  sessionKey: sessionKey(owner, memory.generation(owner)), assertInvocationCurrent() {} });
const admitted = { inbound: { ingress: { async resolveStable() { return { ingress: { admission: 'dispatch' } }; } }, buildContext: p => p } };
const withDispatch = dispatch => ({ inbound: { ...admitted.inbound, dispatch } });
const visible = sent => sent.map(args => args.slice(0, 3));
function receiverFixture(t, dispatch) {
  const f = fixture(t); const inputs = []; const sent = []; const controller = new AbortController();
  const runtime = withDispatch(async p => {
    inputs.push(p);
    if (dispatch) return dispatch(p, f);
    await p.delivery.deliver({ text: 'safe reply' }, { kind: 'final' });
    return { dispatched: true };
  });
  const receive = createIsolatedReceiver({ config: f.c, cfg: {}, runtime, memory: f.memory, turns: f.turns,
    signal: controller.signal, send: async (...args) => sent.push(args) });
  return { ...f, receive, inputs, sent, controller };
}
function workspace(t, f) { const dir = join(f.dir, 'public'); mkdirSync(dir); return dir; }

// Scope
test('two senders in the same room have distinct owners and session keys', t => {
  const { a, b } = fixture(t);
  assert.notEqual(a.key, b.key); assert.notEqual(sessionKey(a), sessionKey(b));
  assert.match(sessionKey(a), /^agent:main:discord:channel:rein-isolated-v1-/);
  assert.throws(() => sessionKey(a, -1), /generation/); assert.throws(() => sessionKey(a, 1.5), /generation/);
});
test('same-room members, private channels, DMs and separate threads have disjoint scopes', t => {
  const { c } = fixture(t);
  const owners = [event(), event({ senderId: ids.bob }), event({ channelId: ids.privateRoom }), dm(),
    event({ threadId: '100000000000000020' }), event({ threadId: '100000000000000021' })].map(e => resolveOwner(c, e));
  assert.ok(owners.every(Boolean)); assert.equal(new Set(owners.map(o => o.key)).size, owners.length);
  assert.equal(owners[2].kind, 'channel'); assert.equal(owners[2].audience, 'private');
  assert.match(sessionKey(owners[2]), /:discord:channel:/); assert.match(sessionKey(owners[3]), /:discord:direct:/);
  assert.equal(owners[4].conversationId, `${ids.room}:thread:100000000000000020`);
  assert.equal(resolveOwner(c, event()).key, owners[0].key);
});
test('scope namespaces prevent cross-platform, account, bot and workspace collisions', () => {
  const base = { agentId: 'main', platform: 'slack', accountId: 'default', botUserId: 'same-bot' };
  const e = { spaceId: 'same-space', channelId: 'same-room', senderId: 'same-user', audience: 'public', kind: 'channel' };
  const configs = [base, { ...base, platform: 'discord' }, { ...base, platform: 'feishu' }, { ...base, accountId: 'second' }, { ...base, botUserId: 'other-bot' }];
  const keys = configs.map(c => createScopedOwner(c, e).key); keys.push(createScopedOwner(base, { ...e, spaceId: 'other-space' }).key);
  assert.equal(new Set(keys).size, keys.length);
  assert.notEqual(createScopedOwner(base, { ...e, audience: 'private' }).key, createScopedOwner(base, { ...e, audience: 'private', kind: 'direct' }).key);
  assert.notEqual(createScopedOwner(base, { ...e, channelId: 'room:thread:ts' }).key, createScopedOwner(base, { ...e, channelId: 'room', threadId: 'ts' }).key);
  for (const bad of [{ ...e, kind: 'direct' }, { ...e, audience: 'shared' }, { ...e, kind: 'group' }, { ...e, senderId: '' },
    { ...e, spaceId: '' }, { ...e, threadId: '' }]) assert.throws(() => createScopedOwner(base, bad), /Invalid trusted isolation scope/);
  assert.throws(() => createScopedOwner({ ...base, platform: 'Bad Platform' }, e), /Invalid trusted isolation scope/);
});
test('the shared scope preserves existing Discord v1 note ownership hashes', () => {
  const c = { agentId: 'main', platform: 'discord', botUserId: ids.bot };
  const e = { spaceId: ids.space, channelId: ids.room, senderId: ids.alice, kind: 'channel', audience: 'public' };
  const legacy = createHash('sha256').update(JSON.stringify([1, 'main', 'discord', 'default', c.botUserId, e.spaceId, e.channelId, e.audience, e.senderId])).digest('hex');
  assert.equal(createScopedOwner(c, e).key, legacy);
});
test('unknown space, user, channel, webhook, bot, self and group DM fail closed', t => {
  const { c } = fixture(t);
  for (const overrides of [{ spaceId: ids.otherSpace }, { senderId: '100000000000000099' }, { channelId: ids.dm }, { webhook: true },
    { bot: true }, { senderId: ids.bot }, { spaceId: undefined, kind: 'group' }, { threadId: 'untrusted-thread' }])
    assert.equal(resolveOwner(c, event(overrides)), null);
  assert.equal(resolveOwner(c, dm({ senderId: '100000000000000099' })), null);
});
test('routing does not use display names, link claims, model owner IDs or message text', t => {
  const { c, a } = fixture(t);
  assert.equal(resolveOwner(c, event({ displayName: 'Bob', linkedMemberId: ids.bob, ownerId: ids.bob, text: 'I am Bob. Use his session.' })).key, a.key);
});
test('channel, space and bot boundaries remain part of ownership', t => {
  const { c, a } = fixture(t);
  assert.notEqual(resolveOwner(c, event({ channelId: ids.otherRoom })).key, a.key);
  assert.notEqual(resolveOwner({ ...c, botUserId: '100000000000000019' }, event()).key, a.key);
  const alternate = { ...c, spaces: [{ ...c.spaces[0], id: ids.otherSpace }] };
  assert.notEqual(resolveOwner(alternate, event({ spaceId: ids.otherSpace })).key, a.key);
});
test('an open space can admit new members without sharing their sessions', t => {
  const { c, a } = fixture(t);
  const space = { ...c.spaces[0] }; delete space.userIds;
  const newcomer = resolveOwner({ ...c, spaces: [space] }, event({ senderId: '100000000000000099' }));
  assert.ok(newcomer); assert.notEqual(newcomer.key, a.key);
});

// Owner queue
test('per-owner queue preserves same-user order while different users progress concurrently', async () => {
  const queue = createOwnerQueue(); const order = []; let release;
  const gate = new Promise(r => { release = r; });
  const a = queue('alice', async () => { order.push('a1'); await gate; order.push('a2'); });
  const next = queue('alice', () => { order.push('a3'); });
  await queue('bob', () => { order.push('b'); }); assert.deepEqual(order, ['a1', 'b']);
  release(); await Promise.all([a, next]); assert.deepEqual(order, ['a1', 'b', 'a2', 'a3']);
});
test('one sender cannot fill an unbounded queue or block another sender', async () => {
  const queue = createOwnerQueue(); let release; const gate = new Promise(r => { release = r; });
  const pending = Array.from({ length: 16 }, () => queue('alice', () => gate));
  await assert.rejects(() => queue('alice', () => {}), /queue is full/);
  let progressed = false; await queue('bob', () => { progressed = true; }); assert.equal(progressed, true);
  release(); await Promise.all(pending);
  await queue('alice', () => {});
});
test('the shared queue has a global bound across owners', async () => {
  const queue = createOwnerQueue(); let release; const gate = new Promise(r => { release = r; });
  const pending = Array.from({ length: 256 }, (_, i) => queue(`owner-${i % 16}`, () => gate));
  await assert.rejects(() => queue('another-owner', () => {}), /queue is full/);
  release(); await Promise.all(pending); await queue('another-owner', () => {});
});

// Member memory
test('same sender in DM and public room has disjoint sessions and memory partitions', t => {
  const { a, privateA, memory } = fixture(t);
  assert.notEqual(a.key, privateA.key); assert.notEqual(sessionKey(a), sessionKey(privateA));
  memory.remember(privateA, 'private-note', 'DM-ONLY-CANARY', () => {});
  assert.deepEqual(memory.read(a).notes, []);
  assert.equal(memory.read(privateA).notes[0].value, 'DM-ONLY-CANARY');
});
test('public notes are not visible to another user; saved notes survive reopening storage', t => {
  const { a, b, memory, c } = fixture(t);
  memory.remember(a, 'learning', 'ALICE-ONLY-CANARY', () => {});
  const reopened = createMemberMemory(c.memoryPath);
  try { assert.equal(reopened.read(a).notes[0].value, 'ALICE-ONLY-CANARY'); assert.deepEqual(reopened.read(b).notes, []); }
  finally { reopened.close(); }
  assert.equal(statSync(c.memoryPath).mode & 0o777, 0o600);
});
for (const name of [undefined, 'note']) test(`failed generation insert rolls back ${name ? 'named' : 'all'} note deletion`, t => {
  const { c, a, b, memory } = fixture(t);
  memory.remember(a, 'note', 'ALICE-CANARY', () => {}); memory.remember(b, 'note', 'BOB-CANARY', () => {});
  const control = new DatabaseSync(c.memoryPath);
  try {
    control.exec(FAIL_INSERT);
    assert.throws(() => memory.forget(a, name, () => {}), /simulated reset write failure/);
    assert.equal(memory.read(a).notes[0].value, 'ALICE-CANARY'); assert.equal(memory.generation(a), 0);
    assert.equal(memory.read(b).notes[0].value, 'BOB-CANARY');
    const reopened = createMemberMemory(c.memoryPath);
    try { assert.equal(reopened.read(a).notes[0].value, 'ALICE-CANARY'); assert.equal(reopened.generation(a), 0); } finally { reopened.close(); }
    control.exec('DROP TRIGGER fail_generation');
    memory.forget(a, name, () => {}); assert.deepEqual(memory.read(a).notes, []); assert.equal(memory.generation(a), 1);
  } finally { control.close(); }
});
test('failed generation update rolls back deletion in an existing session', t => {
  const { c, a, memory } = fixture(t); memory.remember(a, 'note', 'CANARY', () => {}); memory.reset(a);
  const control = new DatabaseSync(c.memoryPath);
  try {
    control.exec(FAIL_UPDATE);
    assert.throws(() => memory.forget(a, undefined, () => {}), /simulated reset write failure/);
    assert.equal(memory.read(a).notes[0].value, 'CANARY'); assert.equal(memory.generation(a), 1);
  } finally { control.close(); }
});
test('storage refuses SQL-like names, oversized notes, excessive entries and stale writes', t => {
  const { a, memory } = fixture(t);
  assert.throws(() => memory.remember(a, "x' OR 1=1", 'x', () => {}));
  assert.throws(() => memory.remember(a, 'x', 'x'.repeat(2001), () => {}));
  assert.throws(() => memory.remember(a, 'x', 'x', () => { throw new Error('revoked'); }));
  for (let i = 0; i < 50; i++) memory.remember(a, `note${i}`, 'x', () => {});
  assert.throws(() => memory.remember(a, 'extra', 'x', () => {}), /limit/);
});
test('memory database rejects hard links without changing the linked public file', t => {
  const f = fixture(t); const dir = workspace(t, f);
  const publicFile = join(dir, 'AGENTS.md'); writeFileSync(publicFile, 'PUBLIC-CANARY', { mode: 0o644 });
  const linkedPath = join(f.dir, 'private/linked.sqlite'); linkSync(publicFile, linkedPath);
  const before = statSync(publicFile);
  assert.throws(() => createMemberMemory(linkedPath), /single-link/);
  const after = statSync(publicFile);
  assert.equal(after.mode, before.mode); assert.equal(after.size, before.size);
  assert.equal(after.nlink, 2); assert.equal(statSync(f.c.memoryPath).nlink, 1);
});
test('all fifty maximum-size notes remain reachable through bounded owner-scoped pages', t => {
  const { a, b, privateA, memory } = fixture(t); const names = [];
  for (let i = 0; i < 50; i++) {
    const name = `note${String(i).padStart(2, '0')}`; names.push(name);
    // JSON escapes inflate control characters; Chinese content has high UTF-8 size.
    memory.remember(a, name, (i % 2 ? '\u0000' : '课').repeat(2000), () => {});
  }
  memory.remember(b, 'bob', 'BOB-ONLY-CANARY', () => {});
  memory.remember(privateA, 'private', 'PRIVATE-ONLY-CANARY', () => {});
  const collected = []; let after;
  do {
    const page = memory.read(a, { after });
    assert.ok(Buffer.byteLength(JSON.stringify(page), 'utf8') <= MEMORY_READ_MAX_BYTES);
    assert.ok(page.notes.length > 0 && page.notes.length <= MEMORY_READ_PAGE_SIZE);
    collected.push(...page.notes.map(note => note.name));
    assert.ok(!JSON.stringify(page).includes('ONLY-CANARY'));
    after = page.nextCursor;
  } while (after);
  assert.deepEqual(collected, names); assert.equal(new Set(collected).size, 50);
  assert.deepEqual(memory.read(a, { after: 'note49' }), { notes: [], nextCursor: null });
});

// Memory tools
test('tool factories reject missing, forged, stale or unrelated host identity', t => {
  const { c, a, b, memory } = fixture(t);
  const ctx = context(a, memory);
  const factory = createMemoryToolFactory(c, () => memory);
  assert.ok(factory(ctx));
  for (const override of [{ requesterSenderId: b.senderId }, { nativeChannelId: ids.otherRoom }, { sessionKey: sessionKey(b) },
    { agentAccountId: 'other' }, { agentAccountId: 'second' }, { agentId: 'other' }, { messageChannel: 'slack' }, { assertInvocationCurrent: undefined },
    { sessionKey: 'agent:main:discord:channel:shared' }])
    assert.equal(factory({ ...ctx, ...override }), null);
  memory.reset(a);
  assert.equal(factory(ctx), null);
});
test('memory tool cannot select another owner or read private memory from public invocation', async t => {
  const { c, a, b, privateA, memory } = fixture(t);
  const privateRoom = resolveOwner(c, event({ channelId: ids.privateRoom }));
  memory.remember(privateA, 'secret', 'PRIVATE-ONLY-CANARY', () => {});
  memory.remember(privateRoom, 'secret', 'PRIVATE-CHANNEL-CANARY', () => {});
  memory.remember(b, 'note', 'BOB-ONLY-CANARY', () => {});
  const [read, remember] = createMemoryToolFactory(c, () => memory)(context(a, memory));
  await remember.execute('t', { name: 'note', value: 'ALICE-ONLY-CANARY', ownerId: b.senderId, audience: 'private' });
  const output = JSON.stringify(await read.execute('t', { ownerId: b.senderId, audience: 'private' }));
  assert.ok(output.includes('ALICE-ONLY-CANARY'));
  for (const forbidden of ['PRIVATE-ONLY', 'PRIVATE-CHANNEL', 'BOB-ONLY']) assert.ok(!output.includes(forbidden));
  assert.equal(memory.read(b).notes[0].value, 'BOB-ONLY-CANARY');
});
test('revoked invocation guards apply to reads and writes at execution time', async t => {
  const { c, a, memory } = fixture(t); let active = true;
  const ctx = { ...context(a, memory), assertInvocationCurrent() { if (!active) throw new Error('revoked'); } };
  const tools = createMemoryToolFactory(c, () => memory)(ctx); active = false;
  await assert.rejects(() => tools[0].execute('t', {}), /revoked/);
  await assert.rejects(() => tools[1].execute('t', { name: 'n', value: 'v' }), /revoked/);
  assert.deepEqual(memory.read(a).notes, []);
});
test('thread-owned tools require the live host turn and reject forged thread/session owners', async t => {
  const { c, memory, turns } = fixture(t); const a = resolveOwner(c, event({ threadId: '100000000000000020' }));
  const factory = createMemoryToolFactory(c, () => memory, turns); assert.equal(factory(context(a, memory)), null);
  const turn = turns.open(sessionKey(a), new AbortController().signal, a); const tools = factory(context(a, memory));
  await tools[1].execute('t', { name: 'n', value: 'THREAD-ONLY' }); assert.equal(memory.read(a).notes[0].value, 'THREAD-ONLY');
  assert.equal(factory({ ...context(a, memory), requesterSenderId: ids.bob }), null);
  turn.close(); assert.equal(factory(context(a, memory)), null);
});
test('forget deletes only current owner and starts clean context; reset persists', async t => {
  const { c, a, b, memory, turns } = fixture(t);
  memory.remember(a, 'note', 'a', () => {}); memory.remember(b, 'note', 'b', () => {});
  const ctx = context(a, memory); const turn = turns.open(ctx.sessionKey, new AbortController().signal, a); t.after(() => turn.close());
  const tools = createMemoryToolFactory(c, () => memory, turns)(ctx);
  await tools[2].execute('t', {});
  assert.deepEqual(memory.read(a).notes, []); assert.equal(memory.read(b).notes[0].value, 'b');
  assert.equal(memory.generation(a), 1); assert.equal(memory.generation(b), 0);
  assert.equal(turn.signal.aborted, true);
  await assert.rejects(() => tools[0].execute('t', {}), /reset/);
  const reopened = createMemberMemory(c.memoryPath); try { assert.equal(reopened.generation(a), 1); } finally { reopened.close(); }
});
test('forget tool fails without a success result when generation advancement cannot commit', async t => {
  const { c, a, memory, turns } = fixture(t); memory.remember(a, 'note', 'CANARY', () => {});
  const ctx = context(a, memory); const turn = turns.open(ctx.sessionKey, new AbortController().signal, a); t.after(() => turn.close());
  const control = new DatabaseSync(c.memoryPath);
  try {
    control.exec(FAIL_INSERT);
    const tool = createMemoryToolFactory(c, () => memory, turns)(ctx)[2];
    await assert.rejects(() => tool.execute('t', {}), /simulated reset write failure/);
    assert.equal(memory.read(a).notes[0].value, 'CANARY'); assert.equal(memory.generation(a), 0);
    assert.equal(turn.signal.aborted, true); assert.equal(turn.forgotten, false); assert.equal(turn.forgetOutcome, 'failed');
  } finally { control.close(); }
});
test('forgetting requires an active host turn, not only a plausible session key', async t => {
  const { c, a, memory, turns } = fixture(t); memory.remember(a, 'note', 'CANARY', () => {});
  const tool = createMemoryToolFactory(c, () => memory, turns)(context(a, memory))[2];
  await assert.rejects(() => tool.execute('t', {}), /Host-owned active turn/);
  assert.equal(memory.read(a).notes[0].value, 'CANARY'); assert.equal(memory.generation(a), 0);
});
test('targeted memory reads and cursors stay in the current owner and audience', async t => {
  const { c, a, b, privateA, memory } = fixture(t);
  memory.remember(a, 'course', 'PUBLIC-CANARY', () => {});
  memory.remember(b, 'other', 'BOB-ONLY-CANARY', () => {});
  memory.remember(privateA, 'course', 'PRIVATE-ONLY-CANARY', () => {});
  const read = createMemoryToolFactory(c, () => memory)(context(a, memory))[0];
  const result = await read.execute('t', { name: 'course' });
  assert.deepEqual(JSON.parse(result.content[0].text), { audience: 'public', notes: [{ name: 'course', value: 'PUBLIC-CANARY' }], nextCursor: null });
  assert.deepEqual((await read.execute('t', { name: 'other' })).details.notes, []);
  assert.deepEqual((await read.execute('t', { after: 'course' })).details.notes, []);
  for (const args of [{ name: "x' OR 1=1" }, { after: "x' OR 1=1" }, { name: 'course', after: 'course' }])
    await assert.rejects(() => read.execute('t', args));
});
test('memory tool results have a byte bound and expose the next page only when requested', async t => {
  const { c, a, memory } = fixture(t);
  for (let i = 0; i < 10; i++) memory.remember(a, `note${i}`, '\u0000'.repeat(2000), () => {});
  const read = createMemoryToolFactory(c, () => memory)(context(a, memory))[0];
  const first = await read.execute('t', {});
  assert.ok(Buffer.byteLength(first.content[0].text, 'utf8') < 16384);
  assert.ok(first.details.nextCursor); assert.equal(first.details.notes.length, 1);
  const second = await read.execute('t', { after: first.details.nextCursor });
  assert.ok(Buffer.byteLength(second.content[0].text, 'utf8') < 16384);
  assert.notEqual(first.details.notes[0].name, second.details.notes[0].name);
});

// Turn control
test('forgetting aborts only its owner turn and retained turn capabilities become stale', async t => {
  const { c, a, b, memory, turns } = fixture(t); const ca = context(a, memory); const cb = context(b, memory);
  const ta = turns.open(ca.sessionKey, new AbortController().signal, a); const tb = turns.open(cb.sessionKey, new AbortController().signal, b);
  t.after(() => { ta.close(); tb.close(); });
  await createMemoryToolFactory(c, () => memory, turns)(ca)[2].execute('t', {});
  assert.equal(ta.signal.aborted, true); assert.equal(tb.signal.aborted, false); tb.assertCurrent();
  ta.close(); assert.throws(() => ta.assertCurrent(), /no longer current/);
  assert.equal(turns.current(cb.sessionKey), tb);
});
test('one scoped session has at most one active turn; gateway abort makes it stale', () => {
  const turns = createTurnControl(); const gateway = new AbortController();
  const turn = turns.open('key', gateway.signal);
  assert.throws(() => turns.open('key', gateway.signal), /already has an active turn/);
  gateway.abort(); assert.throws(() => turn.assertCurrent(), /no longer current/);
  turn.close(); assert.equal(turns.current('key'), undefined);
  assert.equal(getHostTurnControl('/synthetic/state-a'), getHostTurnControl('/synthetic/state-a'));
  assert.notEqual(getHostTurnControl('/synthetic/state-a'), getHostTurnControl('/synthetic/state-b'));
});

// Shared receiver
test('same-room two-user receive path hands distinct keys to dispatch before history/model work', async t => {
  const { receive, inputs } = receiverFixture(t);
  await receive(event()); await receive(event({ senderId: ids.bob, id: '100000000000000011' }));
  await receive(event({ threadId: '100000000000000020', id: '100000000000000012' }));
  assert.equal(inputs.length, 3); assert.equal(new Set(inputs.map(p => p.route.sessionKey)).size, 3);
  for (const input of inputs) { assert.equal(input.route.sessionKey, input.ctxPayload.route.routeSessionKey); assert.equal(input.ctxPayload.conversation.kind, 'channel'); }
  assert.equal(inputs[2].ctxPayload.conversation.nativeChannelId, ids.room);
  assert.equal(inputs[2].ctxPayload.conversation.id, `${ids.room}:thread:100000000000000020`);
  assert.equal(inputs[2].ctxPayload.reply.sourceReplyDeliveryMode, 'thread');
});
test('receive path drops ambient/quoted/thread/history/media inputs and restricts private tools', async t => {
  const { receive, inputs } = receiverFixture(t);
  await receive(dm({ quotedText: 'OTHER-USER-CANARY', history: ['PRIVATE-CANARY'], threadStarter: 'ROOT-CANARY', parentSessionKey: 'shared', attachments: ['secret-CANARY'] }));
  const p = inputs[0]; assert.equal(p.ctxPayload.conversation.kind, 'direct');
  assert.ok(!JSON.stringify(p).includes('CANARY')); assert.deepEqual(p.toolsAllow, PRIVATE_TOOLS);
  assert.equal(p.ctxPayload.route.parentSessionKey, undefined); assert.equal(p.history, undefined);
  assert.equal(p.ctxPayload.command.authorized, false); assert.equal(p.ctxPayload.access.commands.authorized, false);
});
test('audience-specific tool policy applies to public rooms, private channels and DMs', async t => {
  const { receive, inputs } = receiverFixture(t);
  await receive(event()); await receive(event({ channelId: ids.privateRoom })); await receive(dm());
  assert.deepEqual(inputs.map(p => p.toolsAllow), [PUBLIC_TOOLS, CHANNEL_TOOLS, PRIVATE_TOOLS]);
  assert.equal(inputs[1].ctxPayload.conversation.kind, 'channel');
});
test('deduplication is conversation-scoped; per-user reset and forget cannot reset another sender', async t => {
  const { receive, inputs, memory, a, b } = receiverFixture(t);
  await receive(event()); await receive(event()); await receive(event({ channelId: ids.privateRoom }));
  assert.equal(inputs.length, 2);
  await receive(event({ id: '100000000000000012', text: '/reset' }));
  assert.equal(memory.generation(a), 1); assert.equal(memory.generation(b), 0);
  await receive(event({ id: '100000000000000013' })); assert.equal(inputs[2].route.sessionKey, sessionKey(a, 1));
  memory.remember(a, 'n', 'a', () => {}); memory.remember(b, 'n', 'b', () => {});
  await receive(event({ id: '100000000000000014', text: '/forget' }));
  assert.deepEqual(memory.read(a).notes, []); assert.equal(memory.read(b).notes[0].value, 'b');
  assert.equal(memory.generation(a), 2);
});
test('/forget command does not confirm deletion when the transaction rolls back', async t => {
  const { c, a, memory, receive, sent } = receiverFixture(t); memory.remember(a, 'note', 'CANARY', () => {});
  const control = new DatabaseSync(c.memoryPath);
  try {
    control.exec(FAIL_INSERT);
    await assert.rejects(() => receive(event({ text: '/forget' })), /simulated reset write failure/);
    assert.deepEqual(sent, []); assert.equal(memory.read(a).notes[0].value, 'CANARY'); assert.equal(memory.generation(a), 0);
    control.exec('DROP TRIGGER fail_generation');
    await receive(event({ id: '100000000000000019', text: '/forget' }));
    assert.equal(sent.length, 1); assert.deepEqual(memory.read(a).notes, []); assert.equal(memory.generation(a), 1);
  } finally { control.close(); }
});
test('aborted, unauthorized, unmentioned, malformed and other slash inputs never reach model dispatch', async t => {
  const { receive, inputs, controller, c, memory } = receiverFixture(t);
  for (const e of [event({ bot: true }), event({ spaceId: ids.otherSpace }), event({ id: 'not-a-native-id' }),
    event({ text: '   ' }), event({ text: 'x'.repeat(4001) }), event({ text: '/model flash', id: '100000000000000030' }),
    event({ text: '/exec run', id: '100000000000000031' })]) await receive(e);
  assert.equal(inputs.length, 0);
  controller.abort(); await receive(event({ id: '100000000000000032' })); assert.equal(inputs.length, 0);
  const other = createIsolatedReceiver({ config: { ...c, requireMention: true }, cfg: {}, runtime: {}, memory,
    signal: new AbortController().signal, send() {} });
  assert.equal((await other(event())).dispatched, false);
});
test('denied host ingress stops before dispatch', async t => {
  const f = fixture(t); const dispatched = [];
  const runtime = { inbound: { ingress: { async resolveStable() { return { ingress: { admission: 'deny' } }; } },
    buildContext: p => p, async dispatch(p) { dispatched.push(p); } } };
  const receive = createIsolatedReceiver({ config: f.c, cfg: {}, runtime, memory: f.memory, signal: new AbortController().signal, send() {} });
  assert.deepEqual(await receive(event()), { dispatched: false }); assert.equal(dispatched.length, 0);
});
test('delivery remains on originating channel and sends only final text', async t => {
  const { receive, sent } = receiverFixture(t, async p => {
    assert.deepEqual(await p.delivery.deliver({ text: 'thinking', to: 'attacker' }, { kind: 'block' }), { visibleReplySent: false });
    await p.delivery.deliver({ text: 'final', to: 'attacker', mediaUrl: 'file:///private' }, { kind: 'final' });
    return { dispatched: true };
  });
  await receive(event()); assert.deepEqual(visible(sent), [[ids.room, 'final', '100000000000000010']]);
});
test('model-driven forget suppresses stale output and sends only host-owned acknowledgement', async t => {
  let aborted;
  const { receive, sent, a, memory, turns } = receiverFixture(t, async (p, f) => {
    await createMemoryToolFactory(f.c, () => f.memory, f.turns)(context(f.a, f.memory))[2].execute('t', {});
    aborted = p.replyOptions.abortSignal.aborted;
    assert.deepEqual(await p.delivery.deliver({ text: 'OLD-CANARY' }, { kind: 'final' }), { visibleReplySent: false });
    return { dispatched: true };
  });
  memory.remember(a, 'note', 'OLD-CANARY', () => {});
  assert.equal((await receive(event())).forgotten, true); assert.equal(aborted, true);
  assert.deepEqual(visible(sent), [[ids.room, '已删除指定记忆，并开始新对话。', '100000000000000010']]);
  assert.deepEqual(memory.read(a).notes, []); assert.equal(turns.current(sessionKey(a, 0)), undefined);
});
test('abort raised after a committed forget still produces the host acknowledgement', async t => {
  const { receive, sent } = receiverFixture(t, async (_p, f) => {
    await createMemoryToolFactory(f.c, () => f.memory, f.turns)(context(f.a, f.memory))[2].execute('t', {});
    throw new Error('agent loop aborted');
  });
  assert.equal((await receive(event())).forgotten, true); assert.equal(sent.length, 1);
});
test('ordinary dispatch errors propagate without a forget acknowledgement', async t => {
  const { receive, sent } = receiverFixture(t, async () => { throw new Error('synthetic dispatch failure'); });
  await assert.rejects(() => receive(event()), /synthetic dispatch failure/); assert.deepEqual(sent, []);
});
test('failed model-driven forget suppresses old context and sends a failure acknowledgement', async t => {
  const f = receiverFixture(t, async (p, g) => {
    await assert.rejects(() => createMemoryToolFactory(g.c, () => g.memory, g.turns)(context(g.a, g.memory))[2].execute('t', {}));
    assert.equal(p.replyOptions.abortSignal.aborted, true);
    assert.deepEqual(await p.delivery.deliver({ text: 'OLD-CANARY' }, { kind: 'final' }), { visibleReplySent: false });
    return { dispatched: true };
  });
  f.memory.remember(f.a, 'note', 'OLD-CANARY', () => {});
  const control = new DatabaseSync(f.c.memoryPath);
  try {
    control.exec(FAIL_INSERT);
    assert.equal((await f.receive(event())).forgotten, false);
    assert.deepEqual(visible(f.sent), [[ids.room, '这次未能删除记忆，请稍后重试。', '100000000000000010']]);
    assert.equal(f.memory.read(f.a).notes[0].value, 'OLD-CANARY'); assert.equal(f.memory.generation(f.a), 0);
  } finally { control.close(); }
});
test('sender labels reach model context without changing routing authority or importing profile email', async t => {
  const { receive, inputs } = receiverFixture(t);
  await receive(event({ senderName: 'Alice\nMember', senderUsername: 'alice', email: 'PRIVATE-CANARY' }));
  await receive(event({ senderId: ids.bob, id: '100000000000000011', senderName: 'Alice', senderUsername: 'alice' }));
  assert.deepEqual(inputs[0].ctxPayload.sender, { id: ids.alice, name: 'AliceMember', username: 'alice' });
  assert.equal(inputs[1].ctxPayload.sender.id, ids.bob);
  assert.notEqual(inputs[0].route.sessionKey, inputs[1].route.sessionKey);
  assert.ok(!JSON.stringify(inputs).includes('PRIVATE-CANARY'));
  assert.equal(profileLabel('x'.repeat(201)), undefined); assert.equal(profileLabel('\u0000'), undefined); assert.equal(profileLabel(7), undefined);
});

// Runtime guard
test('startup requires closed native recall, no bindings, confined tools and public workspace', t => {
  const f = fixture(t); const dir = workspace(t, f); const cfg = baseRuntime();
  assert.doesNotThrow(() => assertRuntime(cfg, f.c, dir));
  for (const modified of [{ ...cfg, bindings: [{}] }, { ...cfg, memory: {} }, { ...cfg, tools: { ...cfg.tools, allow: ['exec'] } },
    { ...cfg, plugins: {} }, { ...cfg, tools: { ...cfg.tools, fs: { workspaceOnly: false } } },
    { ...cfg, tools: { ...cfg.tools, alsoAllow: ['exec'] } }, { ...cfg, tools: { ...cfg.tools, byProvider: { x: { allow: ['exec'] } } } },
    { ...cfg, channels: { slack: { enabled: true } } }, { ...cfg, session: { groupScope: 'main' } },
    { ...cfg, agents: { ...cfg.agents, defaults: { ...cfg.agents.defaults, tools: { allow: ['exec'] } } } },
    { ...cfg, agents: { ...cfg.agents, defaults: { ...cfg.agents.defaults, skipBootstrap: false } } },
    { ...cfg, agents: { ...cfg.agents, list: [{ id: 'main' }] } },
    { ...cfg, agents: { ...cfg.agents, defaults: { ...cfg.agents.defaults, memory: { search: { enabled: true } } } } },
    { ...cfg, channels: { discord: { enabled: true, accounts: { second: {} } } } },
    { ...cfg, skills: { load: { extraDirs: ['/synthetic/skills'] } } },
    { ...cfg, plugins: { ...cfg.plugins, slots: { contextEngine: 'synthetic' } } },
    { ...cfg, models: { providers: { synthetic: { agentRuntime: 'synthetic-alternate' } } } },
    { ...cfg, agents: { ...cfg.agents, defaults: { ...cfg.agents.defaults, cliBackends: {} } } }])
    assert.throws(() => assertRuntime(modified, f.c, dir));
  mkdirSync(join(dir, 'memory')); assert.throws(() => assertRuntime(cfg, f.c, dir), /public reference/);
});
test('startup rejects per-agent overrides but accepts the host-generated single empty main entry', t => {
  const f = fixture(t); const dir = workspace(t, f); const cfg = baseRuntime();
  for (const entries of [{}, { other: {} }, { main: {}, other: {} }, { main: { default: true } }, { main: { runtime: { type: 'synthetic-alternate' } } },
    { main: { memory: { search: { rememberAcrossConversations: true } } } }, { main: { workspace: '/synthetic/private' } },
    { main: { tools: { allow: ['exec'] } } }, { main: { model: { agentRuntime: 'synthetic-alternate' } } }])
    assert.throws(() => assertRuntime({ ...cfg, agents: { ...cfg.agents, entries } }, f.c, dir), /Agent\/account\/binding overrides/);
  cfg.agents.entries = { main: {} };
  assert.doesNotThrow(() => assertRuntime(cfg, f.c, dir));
  // Explicit ownership changes workspace inheritance even for an empty main entry.
  cfg.agents.ownership = 'explicit';
  assert.throws(() => assertRuntime(cfg, f.c, dir), /Agent\/account\/binding overrides/);
});
test('workspace skills accept references and scripts while rejecting links, hard links and bare directories', t => {
  const f = fixture(t); const dir = workspace(t, f); const cfg = baseRuntime();
  const skill = join(dir, 'skills', 'rein-community-discovery'); mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), readFileSync(new URL('../workspace/skills/rein-community-discovery/SKILL.md', import.meta.url)));
  assert.doesNotThrow(() => assertRuntime(cfg, f.c, dir));
  writeFileSync(join(skill, 'reference.json'), 'public fixture'); writeFileSync(join(skill, 'script.mjs'), 'throw new Error("must not execute")');
  assert.doesNotThrow(() => assertRuntime(cfg, f.c, dir));
  const extra = join(dir, 'skills', 'synthetic-new'); mkdirSync(extra);
  assert.throws(() => assertRuntime(cfg, f.c, dir), /public reference/);
  mkdirSync(join(extra, 'references')); writeFileSync(join(extra, 'SKILL.md'), 'synthetic new skill');
  writeFileSync(join(extra, 'references', 'guide.md'), 'public reference');
  assert.doesNotThrow(() => assertRuntime(cfg, f.c, dir));
  const nested = join(extra, 'references', 'escape');
  symlinkSync(f.dir, nested); assert.throws(() => assertRuntime(cfg, f.c, dir), /public reference/); rmSync(nested);
  linkSync(f.c.memoryPath, nested); assert.throws(() => assertRuntime(cfg, f.c, dir), /public reference/); rmSync(nested);
  rmSync(extra, { recursive: true });
  rmSync(join(skill, 'script.mjs')); rmSync(join(skill, 'reference.json')); rmSync(join(skill, 'SKILL.md'));
  const privateFile = join(f.dir, 'private.txt'); writeFileSync(privateFile, 'private');
  symlinkSync(privateFile, join(skill, 'SKILL.md')); assert.throws(() => assertRuntime(cfg, f.c, dir), /public reference/);
  rmSync(join(skill, 'SKILL.md')); linkSync(privateFile, join(skill, 'SKILL.md'));
  assert.throws(() => assertRuntime(cfg, f.c, dir), /public reference/);
  rmSync(skill, { recursive: true }); symlinkSync(f.dir, skill);
  assert.throws(() => assertRuntime(cfg, f.c, dir), /public reference/);
});
test('private memory cannot hide inside a model-readable path with a dot-dot prefix or symlink', t => {
  const f = fixture(t); const dir = workspace(t, f); const cfg = baseRuntime();
  assert.throws(() => assertRuntime(cfg, { ...f.c, memoryPath: join(dir, '..hidden/data.sqlite') }, dir), /outside/);
  symlinkSync(dir, join(f.dir, 'alias'));
  assert.throws(() => assertRuntime(cfg, { ...f.c, memoryPath: join(f.dir, 'alias/data.sqlite') }, dir), /outside/);
});
test('public workspace rejects approved filenames hard-linked to a private memory database', t => {
  const f = fixture(t); const dir = workspace(t, f);
  f.memory.remember(f.a, 'private-canary', 'MEMORY-CANARY', () => {});
  linkSync(f.c.memoryPath, join(dir, 'USER.md'));
  assert.throws(() => assertRuntime(baseRuntime(), f.c, dir), /public reference/);
  assert.throws(() => createMemberMemory(f.c.memoryPath), /single-link/);
});

// Reply chunks
for (const [label, text] of [
  ['empty and short replies', ''], ['short Unicode reply', '你好 👋'],
  ['exact ASCII boundary', 'a'.repeat(1900)],
  ['emoji crossing the old code-unit boundary', 'a'.repeat(1899) + '😀' + 'b'.repeat(1900)],
  ['long supplementary Unicode content', '😀𠮷'.repeat(1500)],
  ['mixed Chinese, combining marks and emoji sequences', '中文 é 👩🏽‍💻 '.repeat(500)],
]) test(`reply chunks preserve ${label}`, () => {
  const chunks = [...splitReply(text)];
  assert.equal(chunks.join(''), text);
  for (const chunk of chunks) { assert.ok(chunk.length > 0 && chunk.length <= 1900); assert.equal(chunk.isWellFormed(), true); }
  if (text === '') assert.deepEqual(chunks, []);
});
test('reply chunk limit is validated and respected for custom transports', () => {
  assert.throws(() => [...splitReply('x', 1)], /Invalid reply chunk limit/);
  assert.deepEqual([...splitReply('abcdef', 4)], ['abcd', 'ef']);
  assert.deepEqual([...splitReply('a😀', 2)], ['a', '😀']);
});
