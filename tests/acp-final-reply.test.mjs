import test from 'node:test';
import assert from 'node:assert/strict';
import { createAcpFinalReplies } from '../plugins/rein-acp/acp-final-reply.mjs';

const end = (runId, sessionKey, text, extra = {}) => ({ runId, sessionKey, stream: 'lifecycle',
  data: { phase: 'end', executionSettled: true, terminalReply: { disposition: 'visible', text }, ...extra } });

test('keeps the tail of an ACP run final output, where the answer is', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex', 'codex-development'], maxChars: 10, clock: () => 7 });
  replies.accept(end('run-1', 'agent:codex:acp:a', '  progress progress ANSWER=42  '));
  assert.deepEqual(replies.get('run-1', 'agent:codex:acp:a'), { childSessionKey: 'agent:codex:acp:a', length: 27, truncated: true, text: 'ANSWER=42'.padStart(10, ' '), at: 7 });
  replies.accept(end('run-2', 'agent:codex-development:acp:b', 'short'));
  assert.equal(replies.get('run-2', 'agent:codex-development:acp:b').truncated, false);
});

test('ignores non-ACP sessions, other harnesses, non-end phases, invisible or empty replies, and foreign lookups', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'] });
  replies.accept(end('r1', 'agent:main:subagent:x', 'text'));
  replies.accept(end('r2', 'agent:claude:acp:x', 'text'));
  replies.accept({ ...end('r3', 'agent:codex:acp:x', 'text'), data: { phase: 'error', terminalReply: { disposition: 'visible', text: 'x' } } });
  replies.accept(end('r4', 'agent:codex:acp:x', 'text', { terminalReply: { disposition: 'silent' } }));
  replies.accept(end('r5', 'agent:codex:acp:x', '   '));
  replies.accept({ ...end('r6', 'agent:codex:acp:x', 'text'), stream: 'assistant' });
  for (const id of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']) assert.equal(replies.get(id, 'agent:codex:acp:x'), undefined);
  replies.accept(end('r7', 'agent:codex:acp:x', 'mine'));
  assert.equal(replies.get('r7', 'agent:codex:acp:other'), undefined);
  assert.equal(replies.get('r7', 'agent:codex:acp:x').text, 'mine');
});

test('memory stays bounded and the subscription follows gateway start and stop', () => {
  const replies = createAcpFinalReplies({ harnesses: ['codex'], limit: 2 });
  for (const id of ['a', 'b', 'c']) replies.accept(end(id, 'agent:codex:acp:x', id));
  assert.equal(replies.get('a', 'agent:codex:acp:x'), undefined);
  assert.equal(replies.get('c', 'agent:codex:acp:x').text, 'c');
  let listener, unsubscribed = 0;
  const live = createAcpFinalReplies({ harnesses: ['codex'], events: { onAgentEvent: fn => { listener = fn; return () => { unsubscribed++; }; } } });
  live.start(); live.start();
  listener(end('z', 'agent:codex:acp:x', 'streamed'));
  assert.equal(live.get('z', 'agent:codex:acp:x').text, 'streamed');
  live.stop(); live.stop();
  assert.equal(unsubscribed, 1);
});
