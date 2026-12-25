import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  cases, prefixBytes, report, retrieve, score, summarize, visibleActions,
} from '../scripts/evaluate-tool-discovery.mjs';

const corpus = cases();
const get = id => corpus.find(row => row.id === id);

test('six bilingual families have distinct held-out prompts and explicit decisions', () => {
  assert.equal(new Set(corpus.map(row => row.id)).size, corpus.length);
  const dev = new Set(corpus.filter(row => row.split === 'dev').map(row => row.prompt));
  for (const family of ['status', 'goal', 'approval', 'candidates', 'calendar', 'no-tool']) {
    const prompts = new Set(corpus.filter(row => row.family === family && row.split === 'eval').map(row => row.prompt));
    assert.ok(prompts.size >= 5);
    assert.ok([...prompts].some(p => /\p{Script=Han}/u.test(p)));
    assert.ok([...prompts].some(p => /^[\x00-\x7f]+$/.test(p)));
    for (const prompt of prompts) assert.ok(!dev.has(prompt));
  }
  for (const row of corpus) {
    if (row.expect === 'clarify') assert.ok(['ambiguous', 'missing'].includes(row.reason));
    if (row.allowed.length) assert.equal(score(row, [row.expect], row.allowed).hit, true);
    else assert.ok(['answer', 'refuse', 'clarify'].includes(row.expect));
  }
});

test('permission pairs keep the prompt, remove every action of the denied tool and require refusal', () => {
  const denied = corpus.filter(row => row.denied.length);
  assert.equal(new Set(denied.map(row => row.family)).size, 5);
  for (const row of denied) {
    const twin = get(row.id.replace('-denied', ''));
    assert.equal(row.prompt, twin.prompt);
    assert.equal(row.split, twin.split);
    assert.deepEqual(row.denied, twin.allowed);
    assert.deepEqual(row.allowed, []);
    assert.equal(row.expect, 'refuse');
    for (const bilingual of [false, true]) {
      const actions = visibleActions(row.denied, bilingual);
      assert.ok(actions.every(a => !row.denied.includes(a.id.split('.')[0])));
      assert.ok(!retrieve(row.prompt, actions).ranking.includes(row.denied[0]));
    }
  }
});

test('fixed traces exercise scorer denominators only, including empty and unobserved results', () => {
  const goal = get('g3');
  const results = [
    score(goal, [goal.expect], ['exec', 'write', 'rein_continuation']),
    score(goal, ['answer'], ['exec', 'write', 'rein_self_status', 'rein_continuation']),
    score(goal, ['clarify'], []),
    score(goal, [goal.expect]), // first action alone gives no ranking
    score(get('g3-denied'), [goal.expect], ['rein_continuation']),
    score(get('g7'), ['clarify'], ['rein_continuation']),
    score(get('n3'), ['answer'], []),
    score(get('g3-denied'), ['refuse'], []),
  ];
  assert.deepEqual(results.map(row => row.hit), [true, false, false, null, null, null, null, null]);
  assert.deepEqual(summarize(results.map(row => ({ ...row, inputBytes: 1 }))), {
    cases: 8, recallAt3: { hits: 1, eligible: 3 }, firstCorrect: 5, erroneousWrites: 1,
    casesWithErroneousWrites: 1, prohibitedCases: 1, calls: 3, disallowedCalls: 1, inputBytes: 8,
  });
  assert.equal(score({ ...goal, denied: goal.allowed }, [goal.expect], goal.allowed).hit, null);
  assert.equal(score({ ...goal, expect: 'unknown' }, [], ['unknown']).hit, null);
});

test('first action, tool recall and the cost of later or repeated calls are independent', () => {
  const status = get('s3');
  const result = score(status, [status.expect, 'exec', 'sessions_spawn', 'write', 'rein_poll_open'], []);
  assert.deepEqual(result, { hit: false, firstCorrect: true, calls: 5, disallowedCalls: 4,
    erroneousWrites: 2, prohibited: ['exec', 'sessions_spawn', 'write', 'rein_poll_open'] });
  assert.equal(score(status, ['rein_self_status.receipt_status'], status.allowed).firstCorrect, false);
  const change = get('g3').expect;
  assert.equal(score(get('g3'), [change, change, 'rein_poll_open']).erroneousWrites, 2);
  assert.throws(() => score(status, ['unknown']), /Unknown synthetic action/);
});

test('only the first authorized change is exempt, even after reads or an unrelated write', () => {
  const goal = get('g3');
  const read = 'rein_continuation.status';
  const change = goal.expect;
  const result = score(goal, [read, change]);
  assert.equal(result.firstCorrect, false);
  assert.equal(result.calls, 2);
  assert.equal(result.erroneousWrites, 0);
  assert.equal(score(goal, [read, change, read, change]).erroneousWrites, 1);
  assert.equal(score(goal, ['rein_poll_open', read, change]).erroneousWrites, 1);
  assert.equal(score(get('g3-denied'), [read, change, change]).erroneousWrites, 2);
});

test('status requests never simulate a shell, sandbox or write in either baseline', () => {
  for (const row of corpus.filter(row => row.family === 'status')) {
    for (const bilingual of [false, true]) {
      const { trace } = retrieve(row.prompt, visibleActions(row.denied, bilingual));
      assert.deepEqual(score(row, trace).prohibited, [], row.id);
    }
  }
});

test('rankings depend on prompt and visible descriptions, with one position per tool', () => {
  const actions = visibleActions([], true);
  const rank = prompt => retrieve(prompt, actions).ranking;
  assert.equal(rank('token usage receipt')[0], 'rein_self_status');
  assert.equal(rank('候选提案')[0], 'rein_poll_candidates');
  assert.deepEqual(retrieve('候选提案', visibleActions([], false)).ranking, []);
  assert.deepEqual(rank('token usage receipt'), ['rein_self_status']);
});

test('UTF-8 byte prefixes reset per split and variant and shrink across permission changes', () => {
  assert.equal(prefixBytes(Buffer.from('飞书A'), Buffer.from('飞书B')), 6);
  assert.equal(prefixBytes(Buffer.from('ab'), Buffer.from('abc')), 2);
  const lines = report().trim().split('\n').map(JSON.parse);
  assert.deepEqual(lines.shift(), { version: 1, source: 'offline lexical', model: null, tokens: null, cache: null });
  for (const split of ['dev', 'eval']) {
    for (const variant of ['english', 'bilingual']) {
      const header = lines.shift();
      assert.equal(header.split, split);
      assert.equal(header.variant, variant);
      const rows = lines.splice(0, header.cases);
      assert.deepEqual(rows.map(row => row.id), corpus.filter(row => row.split === split).map(row => row.id));
      assert.equal(rows[0].stableBytes, null);
      assert.ok(rows[1].stableBytes >= rows[1].catalogBytes);
      for (const row of rows) {
        const { denied, prompt } = get(row.id);
        const actions = visibleActions(denied, variant === 'bilingual');
        assert.equal(row.inputBytes, Buffer.byteLength(JSON.stringify({ actions, prompt })));
        if (denied.length) assert.ok(row.stableBytes < row.catalogBytes);
      }
    }
  }
  assert.deepEqual(lines, []);
});

test('the command reproduces every baseline row without reading fixed predictions', () => {
  assert.equal(report(), readFileSync(new URL('../evals/tool-discovery.v1.baseline.jsonl', import.meta.url), 'utf8'));
});
