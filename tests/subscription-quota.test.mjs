import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIncludedQuotaError, normalizeLongRetryWindowError, normalizeQuotaWindowError, wrapQuotaErrors } from '../plugins/rein-router/quota.mjs';

const canonical = '429 subscription quota limit reached; automatic quota refresh required (included allowance exhausted)';
const message = (errorMessage = '402: Synthetic included quota exhausted', overrides = {}) => ({
  role: 'assistant', content: [], stopReason: 'error', errorMessage, errorCode: '402',
  errorType: 'insufficient_quota', errorBody: 'PRIVATE-ERROR-BODY-CANARY',
  api: 'openai-completions', provider: 'rein-magpie', model: 'fixture/google:none',
  usage: { input: 0, output: 0 }, timestamp: 1, ...overrides,
});
function source(events, final = events.at(-1)?.error ?? events.at(-1)?.message) {
  return {
    resultCalls: 0,
    async *[Symbol.asyncIterator]() { yield* events; },
    result() { this.resultCalls++; return Promise.resolve(final); },
  };
}

for (const text of [
  '402: Synthetic included quota exhausted',
  'HTTP 402 Payment Required: Your subscription allowance is exhausted.',
  '429: The subscription quota limit has been reached.',
  '429 coding-plan usage limit exceeded',
  '402 coding_plan allowance depleted',
  '402: The included allowance was used up.',
  '402: Your subscription has insufficient quota.',
]) test(`recognizes explicit included allowance exhaustion: ${text}`, () => {
  const original = message(text, { errorCode: undefined });
  const normalized = normalizeIncludedQuotaError(original);
  assert.notEqual(normalized, original);
  assert.equal(normalized.errorMessage, canonical);
  assert.equal(normalized.errorCode, '429');
  assert.equal(normalized.errorType, 'rate_limit_error');
  assert.equal(normalized.provider, original.provider); assert.equal(normalized.model, original.model);
  assert.equal(normalized.content, original.content); assert.equal(normalized.usage, original.usage);
  assert.ok(!normalized.errorBody.includes('CANARY'));
  assert.equal(original.errorMessage, text); assert.equal(original.errorCode, undefined);
});

// Live Magpie 429 for an exhausted Bailian Token Plan (2026-11-30), as OpenClaw projects it:
// Magpie's rest annotation, then the Retry-After header suffix (Magpie's own rest, not the reset).
const bailianTokenPlan = seconds => '429 Bailian Token Plan: Your token-plan 1-month quota has been exhausted. ' +
  'The quota will reset at 12-11 16:00:00 UTC. (out of its allowance: not asked again before 23:21); ' +
  `Retry-After: ${seconds} seconds`;
const longWindow = '429 upstream usage limit window: this model is unavailable for more than a minute; try again later or choose another model';

test('recognizes Bailian Token Plan exhaustion as included allowance exhaustion', () => {
  for (const seconds of [2969, 30]) {
    const original = message(bailianTokenPlan(seconds), { errorCode: '429', errorType: undefined });
    const normalized = normalizeQuotaWindowError(original);
    assert.equal(normalized.errorMessage, canonical);
    assert.equal(normalized.errorCode, '429');
    assert.ok(!normalized.errorBody.includes('CANARY'));
  }
});

for (const [label, text] of [
  ['Magpie-rested throttle with a long Retry-After', '429: {"error":{"message":"Resource has been exhausted"}}; Retry-After: 900 seconds'],
  ['allowance rest annotation without a Retry-After', '429 Provider X: try later (out of its allowance: not asked again before 7:05)'],
  ['long Retry-After just above the short window', '429 Too Many Requests; Retry-After: 61 seconds'],
  ['fractional long Retry-After from an HTTP date', '429 Too Many Requests; Retry-After: 900.25 seconds'],
  ['unrepresentable Retry-After', '429 Too Many Requests; Retry-After: Infinity seconds'],
  ['rate limit naming an api key', '429 rate limit for api key exceeded; Retry-After: 900 seconds'],
  // OpenClaw anchors its billing head check on the raw message, which starts with the status.
  ['status-led billing words without a billing phrase', '429 Billing error: account suspended; Retry-After: 3600 seconds'],
  ['Gemini quota naming billing details', '429 You exceeded your current quota, please check your plan and billing details; Retry-After: 3600 seconds'],
  ['free-tier daily limit naming credits', '429 Rate limit exceeded: free-models-per-day. Add 10 credits to unlock more; Retry-After: 40000 seconds'],
]) test(`presents a long upstream retry window as a usage-limit window: ${label}`, () => {
  const original = message(text, { errorCode: '429', errorType: undefined,
    ...(label.startsWith('Gemini') ? { errorBody: '{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED"}}' } : {}) });
  const normalized = normalizeQuotaWindowError(original);
  assert.notEqual(normalized, original);
  assert.equal(normalized.errorMessage, longWindow);
  assert.equal(normalized.errorCode, '429'); assert.equal(normalized.errorType, 'rate_limit_error');
  assert.equal(JSON.parse(normalized.errorBody).error.code, 'upstream_retry_window_exceeded');
  assert.ok(!normalized.errorBody.includes('CANARY'));
  assert.equal(normalized.provider, original.provider); assert.equal(normalized.model, original.model);
  assert.equal(original.errorMessage, text);
});

for (const [label, text, overrides] of [
  ['short Retry-After', '429 Too Many Requests; Retry-After: 2 seconds'],
  ['Retry-After at the short-window bound', '429 rate limit exceeded (requests per minute); Retry-After: 60 seconds'],
  ['429 with no retry window', '429 Too Many Requests'],
  ['long window with credit exhaustion', '429 Insufficient credits; Retry-After: 3600 seconds'],
  ['fractional short Retry-After beside the rest annotation', '429 busy (out of its allowance: not asked again before 7:05); Retry-After: 1.5 seconds'],
  ['long window with balance exhaustion', '429 余额不足; Retry-After: 3600 seconds'],
  ['long window with arrears', '429 欠费 (out of its allowance: not asked again before 7:05)'],
  ['long window with a spend limit', '429 monthly spend limit reached; Retry-After: 3600 seconds'],
  ['long window with insufficient_quota', '429 insufficient_quota: You exceeded your current quota; Retry-After: 3600 seconds'],
  ['long window with extra usage', '429 You are out of extra usage; Retry-After: 3600 seconds'],
  ['long window with budget exhaustion', '429 out of budget; Retry-After: 86400 seconds'],
  ['long window with payment required', '429 payment required; Retry-After: 3600 seconds'],
  ['402 with a long Retry-After', '402 Payment Required; Retry-After: 3600 seconds', { errorCode: '402' }],
  ['server error with a long Retry-After', '503 Service Unavailable; Retry-After: 3600 seconds', { errorCode: '503' }],
  ['Retry-After text that is not the projected suffix', '429 retry-after: 3600 seconds, said the body'],
  ['billing head in the error body', '429 Too Many Requests; Retry-After: 3600 seconds', { errorBody: '{"error":{"message":"Billing: please upgrade your plan"}}' }],
  ['credit refusal in the error body', '429 Too Many Requests; Retry-After: 3600 seconds', { errorBody: '{"error":{"message":"Insufficient credit, please purchase more"}}' }],
  ['billing error in a raw error body', '429 Too Many Requests; Retry-After: 3600 seconds', { errorBody: 'Billing error: your subscription has lapsed' }],
  ['billing phrase in the error type', '429 Too Many Requests; Retry-After: 3600 seconds', { errorType: 'insufficient_quota' }],
  ['oversized error body', '429 Too Many Requests; Retry-After: 3600 seconds', { errorBody: `out of budget ${'x'.repeat(20000)}` }],
  ['deeply nested error body', '429 Too Many Requests; Retry-After: 3600 seconds',
    { errorBody: JSON.stringify(Array.from({ length: 10 }).reduce(inner => ({ error: inner }), { message: 'out of budget' })) }],
]) test(`keeps native handling: ${label}`, () => {
  const original = message(text, { errorCode: '429', errorType: undefined, ...overrides });
  assert.equal(normalizeLongRetryWindowError(original), original);
  assert.equal(normalizeQuotaWindowError(original), original);
});

test('structured subscription scope and numeric status can supply bounded error evidence', () => {
  const original = message('Quota exhausted.', { status: 402, errorCode: undefined, errorType: 'subscription_limit' });
  // Underscore-separated wire types are not natural-language source claims.
  assert.equal(normalizeIncludedQuotaError(original), original);
  const explicit = { ...original, errorType: 'subscription quota', errorMessage: 'Allowance exhausted.' };
  assert.equal(normalizeIncludedQuotaError(explicit).errorMessage, canonical);
});

for (const text of [
  '402: insufficient quota',
  '402: Quota exhausted',
  '402: Insufficient credits for the subscription quota.',
  '402: Subscription quota exceeded; insufficient balance.',
  '402: Subscription quota exhausted; payment is required.',
  '402: Subscription quota exhausted; billing hard limit.',
  '429: Subscription quota exceeded; invalid API key.',
  '429: Subscription quota exceeded; gateway key rejected.',
  '429: Subscription quota exceeded; authentication failed.',
  '402: Included allowance is available.',
]) test(`preserves unproven quota or gateway billing/auth failure: ${text}`, () => {
  const original = message(text, { errorCode: undefined });
  assert.equal(normalizeIncludedQuotaError(original), original);
});

test('401/403 gateway authentication failures and unrelated status are untouched', () => {
  for (const status of [400, 401, 403, 500]) {
    const original = message(`${status}: Included subscription quota exhausted`, { errorCode: String(status) });
    assert.equal(normalizeIncludedQuotaError(original), original);
  }
});

test('successful and cancelled messages ignore stale error text', () => {
  for (const stopReason of ['stop', 'toolUse', 'aborted']) {
    const original = message(undefined, { stopReason });
    assert.equal(normalizeIncludedQuotaError(original), original);
  }
});

test('error normalization preserves event order and tool events without mutating the source', async () => {
  const original = message();
  const start = { type: 'start', partial: { role: 'assistant', content: [] } };
  const tool = { type: 'toolcall_end', contentIndex: 0, toolCall: { id: 'tool-1', name: 'read', arguments: {} }, partial: {} };
  const error = { type: 'error', reason: 'error', error: original };
  const input = source([start, tool, error], original);
  const wrapped = wrapQuotaErrors(input);
  const events = [];
  for await (const event of wrapped) events.push(event);
  assert.equal(events[0], start); assert.equal(events[1], tool);
  assert.notEqual(events[2], error); assert.equal(events[2].error.errorMessage, canonical);
  assert.equal(await wrapped.result(), events[2].error);
  assert.equal(original.errorMessage, '402: Synthetic included quota exhausted');
  assert.equal(error.error, original);
});

test('result normalizes independently of event consumption and calls source result once', async () => {
  const original = message(); const input = source([], original); const wrapped = wrapQuotaErrors(input);
  const first = wrapped.result(); assert.equal(wrapped.result(), first);
  assert.equal((await first).errorMessage, canonical); assert.equal(input.resultCalls, 1);
});

test('successful stream events and result preserve exact references', async () => {
  const final = message('stale quota error', { stopReason: 'toolUse', content: [{ type: 'toolCall', id: 't1', name: 'read', arguments: {} }] });
  const event = { type: 'done', reason: 'toolUse', message: final };
  const wrapped = wrapQuotaErrors(source([event], final)); const events = [];
  for await (const output of wrapped) events.push(output);
  assert.equal(events[0], event); assert.equal(await wrapped.result(), final);
});

test('aborted stream event and result pass through without normalization or fallback work', async () => {
  const final = message(undefined, { stopReason: 'aborted' });
  const event = { type: 'error', reason: 'aborted', error: final };
  const wrapped = wrapQuotaErrors(source([event], final)); const events = [];
  for await (const output of wrapped) events.push(output);
  assert.equal(events[0], event); assert.equal(await wrapped.result(), final);
});

test('iterator cancellation propagates return to its source', async () => {
  let closed = false;
  const final = message(undefined, { stopReason: 'aborted' });
  const input = { async *[Symbol.asyncIterator]() { try { yield { type: 'start' }; yield { type: 'error', reason: 'aborted', error: final }; } finally { closed = true; } },
    result: async () => final };
  const wrapped = wrapQuotaErrors(input);
  for await (const _event of wrapped) break;
  assert.equal(closed, true); assert.equal(await wrapped.result(), final);
});

test('producer cancellation and result rejection preserve the original thrown error', async () => {
  const abort = new DOMException('Synthetic cancelled request', 'AbortError');
  const input = { async *[Symbol.asyncIterator]() { throw abort; }, result: async () => { throw abort; } };
  const wrapped = wrapQuotaErrors(input);
  await assert.rejects(async () => { for await (const _event of wrapped) {} }, error => error === abort);
  await assert.rejects(wrapped.result(), error => error === abort);
});

test('async StreamFn sources are wrapped after resolving, with promise rejection unchanged', async () => {
  const original = message(); const wrapped = await wrapQuotaErrors(Promise.resolve(source([], original)));
  assert.equal((await wrapped.result()).errorMessage, canonical);
  const abort = new DOMException('Synthetic cancelled stream setup', 'AbortError');
  await assert.rejects(wrapQuotaErrors(Promise.reject(abort)), error => error === abort);
});

test('oversized/nonmessage evidence remains unchanged and invalid streams fail clearly', () => {
  const oversized = message(`402 included quota exhausted ${'x'.repeat(16384)}`);
  assert.equal(normalizeIncludedQuotaError(oversized), oversized);
  for (const value of [null, undefined, '402 included quota exhausted', {}]) assert.equal(normalizeIncludedQuotaError(value), value);
  assert.throws(() => wrapQuotaErrors({}), /rein_router_quota_stream_invalid/);
});

test('async normalization waits for shared evidence and runs once across concurrent event/result consumers', async () => {
  const original = message('401: Synthetic upstream token expired', { errorCode: '401' });
  const errorEvent = { type: 'error', reason: 'error', error: original };
  const start = { type: 'start', partial: { role: 'assistant', content: [] } };
  const input = source([start, errorEvent], original);
  const normalized = { ...original, errorCode: '502', errorMessage: 'Synthetic safe upstream authentication failure' };
  let releaseEvidence;
  const evidence = new Promise(resolve => { releaseEvidence = resolve; });
  let evidenceStarted;
  const started = new Promise(resolve => { evidenceStarted = resolve; });
  let calls = 0;
  const wrapped = wrapQuotaErrors(input, async received => {
    assert.equal(received, original); calls++;
    evidenceStarted();
    await evidence;
    return normalized;
  });
  const iterator = wrapped[Symbol.asyncIterator]();
  assert.equal((await iterator.next()).value, start);
  const firstError = iterator.next();
  const final = wrapped.result();
  assert.equal(wrapped.result(), final);
  let errorEmitted = false;
  void firstError.then(() => { errorEmitted = true; });
  await started;
  assert.equal(calls, 1);
  assert.equal(errorEmitted, false);
  releaseEvidence();
  const error = (await firstError).value;
  assert.equal(error.error, normalized);
  assert.equal(await final, normalized);
  assert.notEqual(error, errorEvent);
  assert.equal((await iterator.next()).done, true);
  assert.equal(calls, 1);
  assert.equal(input.resultCalls, 1);
  assert.equal(original.errorCode, '401');
});

test('synchronous custom normalization preserves exact event/result objects', async () => {
  const original = message();
  const event = { type: 'error', reason: 'error', error: original };
  const normalized = { ...original, errorCode: 'custom' };
  let calls = 0;
  const wrapped = wrapQuotaErrors(source([event], original), received => {
    assert.equal(received, original); calls++; return normalized;
  });
  const final = await wrapped.result();
  const events = [];
  for await (const output of wrapped) events.push(output);
  assert.equal(final, normalized);
  assert.equal(events[0].error, normalized);
  assert.equal(calls, 1);
});

test('an async normalizer returning its input preserves the source error event reference', async () => {
  const original = message(); const event = { type: 'error', reason: 'error', error: original };
  const wrapped = wrapQuotaErrors(source([event], original), async value => value);
  const events = [];
  for await (const output of wrapped) events.push(output);
  assert.equal(events[0], event);
  assert.equal(await wrapped.result(), original);
});

test('custom normalization bypasses successful and aborted messages without starting lookup work', async () => {
  let calls = 0;
  for (const stopReason of ['stop', 'toolUse', 'aborted']) {
    const final = message('401: Synthetic stale authentication text', { stopReason });
    const event = stopReason === 'aborted'
      ? { type: 'error', reason: 'aborted', error: final }
      : { type: 'done', reason: stopReason, message: final };
    const wrapped = wrapQuotaErrors(source([event], final), async () => { calls++; throw new Error('must not run'); });
    const events = [];
    for await (const output of wrapped) events.push(output);
    assert.equal(events[0], event);
    assert.equal(await wrapped.result(), final);
  }
  assert.equal(calls, 0);
});

for (const mode of ['throw', 'reject']) {
  test(`custom normalization ${mode} retains exact rejection identity and shares one failure`, async () => {
    const original = message(); const failure = new Error('Synthetic evidence lookup failed'); let calls = 0;
    const wrapped = wrapQuotaErrors(source([{ type: 'error', reason: 'error', error: original }], original), () => {
      calls++;
      if (mode === 'throw') throw failure;
      return Promise.reject(failure);
    });
    await assert.rejects(async () => { for await (const _event of wrapped) {} }, error => error === failure);
    await assert.rejects(wrapped.result(), error => error === failure);
    assert.equal(calls, 1);
  });
}

test('source cancellation bypasses async normalization and preserves its exact rejection', async () => {
  const abort = new DOMException('Synthetic caller cancellation', 'AbortError'); let calls = 0;
  const input = { async *[Symbol.asyncIterator]() { throw abort; }, result: async () => { throw abort; } };
  const wrapped = wrapQuotaErrors(input, async () => { calls++; return message(); });
  await assert.rejects(async () => { for await (const _event of wrapped) {} }, error => error === abort);
  await assert.rejects(wrapped.result(), error => error === abort);
  assert.equal(calls, 0);
});
