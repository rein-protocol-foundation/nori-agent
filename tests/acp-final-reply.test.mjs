import test from 'node:test';
import assert from 'node:assert/strict';
import { createAcpFinalReplies } from '../plugins/rein-acp/acp-final-reply.mjs';

const acp = 'agent:codex:acp:a';
const end = (runId, sessionKey, terminalReply) => ({ runId, sessionKey, stream: 'lifecycle',
  data: { phase: 'end', executionSettled: true, ...(terminalReply ? { terminalReply } : {}) } });
const assistant = (runId, data) => ({ runId, stream: 'assistant', data });

test('the tail of a long streamed run is kept even though the native snapshot keeps only the start', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'], maxChars: 12, clock: () => 7 });
  const full = `${'commentary '.repeat(500)}FINAL ANSWER`;
  replies.accept(assistant('run-1', { text: full.slice(0, 100), delta: full.slice(0, 100) }));
  replies.accept(assistant('run-1', { text: full, delta: full.slice(100) }));
  // The native snapshot is cut at the start and ends with an ellipsis.
  replies.accept(end('run-1', acp, { disposition: 'visible', text: `${full.slice(0, 4095)}…` }));
  assert.deepEqual(replies.get('run-1', acp), { childSessionKey: acp, length: full.length, truncated: true, text: 'FINAL ANSWER', at: 7 });
});

test('delta-only streams accumulate a bounded tail', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'], maxChars: 6 });
  for (const delta of ['abc', 'def', 'ghi']) replies.accept(assistant('run-2', { delta }));
  replies.accept(end('run-2', acp));
  assert.deepEqual({ ...replies.get('run-2', acp), at: 0 }, { childSessionKey: acp, length: 9, truncated: true, text: 'defghi', at: 0 });
});

test('a short snapshot is used only when nothing streamed and it was not cut', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'] });
  replies.accept(end('short', acp, { disposition: 'visible', text: 'done' }));
  assert.equal(replies.get('short', acp).text, 'done');
  replies.accept(end('cut', acp, { disposition: 'visible', text: 'opening commentary…' }));
  assert.equal(replies.get('cut', acp), undefined);
});

test('non-ACP sessions, other harnesses, errors, empty output and foreign lookups are ignored', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'] });
  for (const [runId, key] of [['r1', 'agent:main:subagent:x'], ['r2', 'agent:claude:acp:x']]) {
    replies.accept(assistant(runId, { text: 'text' })); replies.accept(end(runId, key));
    assert.equal(replies.get(runId, key), undefined);
  }
  replies.accept(assistant('r3', { text: 'partial' }));
  replies.accept({ runId: 'r3', sessionKey: acp, stream: 'lifecycle', data: { phase: 'error' } });
  replies.accept(end('r3', acp));
  assert.equal(replies.get('r3', acp), undefined);
  replies.accept(assistant('r4', { text: '   ' })); replies.accept(end('r4', acp));
  assert.equal(replies.get('r4', acp), undefined);
  replies.accept(assistant('r5', { text: 'mine' })); replies.accept(end('r5', acp));
  assert.equal(replies.get('r5', 'agent:codex:acp:other'), undefined);
  assert.equal(replies.get('r5', acp).text, 'mine');
});

test('memory stays bounded and one subscription survives a plugin reload', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'], limit: 2, pendingLimit: 2 });
  for (const id of ['a', 'b', 'c']) { replies.accept(assistant(id, { text: id })); replies.accept(end(id, acp)); }
  assert.equal(replies.get('a', acp), undefined); assert.equal(replies.get('c', acp).text, 'c');
  for (const id of ['p1', 'p2', 'p3']) replies.accept(assistant(id, { text: id }));
  replies.accept(end('p1', acp));
  assert.equal(replies.get('p1', acp), undefined, 'oldest pending stream was evicted');
  const listeners = new Set();
  const events = { onAgentEvent: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
  const first = createAcpFinalReplies({ harnesses: ['codex'], events });
  first.start(); first.start();
  assert.equal(listeners.size, 1);
  const reloaded = createAcpFinalReplies({ harnesses: ['codex'], events });
  reloaded.start();
  assert.equal(listeners.size, 1, 'the reload retired the previous subscription');
  for (const fn of listeners) { fn(assistant('z', { text: 'streamed' })); fn(end('z', acp)); }
  assert.equal(reloaded.get('z', acp).text, 'streamed');
  reloaded.stop(); first.stop();
  assert.equal(listeners.size, 0);
});

test('a cancelled or timed-out run is marked incomplete, and active runs survive eviction', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'], pendingLimit: 2 });
  replies.accept(assistant('cut', { text: 'partial work' }));
  replies.accept({ runId: 'cut', sessionKey: acp, stream: 'lifecycle', data: { phase: 'end', aborted: true, stopReason: 'stop' } });
  assert.deepEqual([replies.get('cut', acp).incomplete, replies.get('cut', acp).stopReason], [true, 'stop']);
  replies.accept(assistant('slow', { text: 'timing out' }));
  replies.accept({ runId: 'slow', sessionKey: acp, stream: 'lifecycle', data: { phase: 'end', stopReason: 'timeout' } });
  assert.equal(replies.get('slow', acp).stopReason, 'timeout');
  replies.accept(assistant('long', { text: 'step 1' }));
  replies.accept(assistant('other', { text: 'x' }));
  replies.accept(assistant('long', { text: 'step 1 step 2' }));
  replies.accept(assistant('third', { text: 'y' }));
  replies.accept(end('long', acp));
  assert.equal(replies.get('long', acp).text, 'step 1 step 2', 'the recently active run was not evicted');
  assert.equal(replies.get('long', acp).incomplete, undefined);
});
