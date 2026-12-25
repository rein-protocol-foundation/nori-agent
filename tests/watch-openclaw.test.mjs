import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scanHistory, weeklyWatch } from '../scripts/watch-openclaw.mjs';
import { fixture } from './openclaw-fixture.mjs';

const env = {
  GITHUB_REPOSITORY: 'rein-protocol-foundation/nori-agent', GITHUB_EVENT_NAME: 'schedule',
  GITHUB_REF: 'refs/heads/main', GITHUB_TOKEN: 'fixture', OPENCLAW_WATCH_ISSUE: '123',
};
const target = env.GITHUB_REPOSITORY + '/issues/123';

test('watch scans the last successful range, including repeated paths and message bodies', t => {
  const { url, commit } = fixture(t);
  const old = commit('deprecate old API', { 'extensions/slack/old.ts': 'old' });
  const hit = commit('change\n\nBREAKING heartbeat tool_call @someone', {
    'extensions/slack/x.ts': 'one', 'src/state/openclaw-schema-versions.ts': 'one', 'unwatched': 'one',
  });
  const end = commit('plugin-sdk deprecation', { 'extensions/slack/x.ts': 'two', 'extensions/discord/z.ts': 'z' });
  const now = new Date();
  const first = scanHistory(url, undefined, now);
  assert.match(first.summary, /old\.ts/);
  const { head, summary } = scanHistory(url, old, now);
  assert.equal(head, end);
  for (const text of [hit, 'BREAKING, heartbeat, tool_call', 'deprecat, plugin-sdk', 'A extensions/slack/x.ts', 'M extensions/slack/x.ts',
    'A extensions/discord/z.ts', 'openclaw-schema-versions.ts']) assert.ok(summary.includes(text), text);
  assert.doesNotMatch(summary, /old\.ts|unwatched|@someone/);
  assert.match(scanHistory(url, head, now).summary, /Keyword hits \(0 commits\)/);
});

test('one local comment per LA week across pagination, retries, and missing weeks', async () => {
  const comments = Array.from({ length: 100 }, () => ({
    user: { login: 'someone' }, body: `<!-- openclaw-watch 2026-12-21 ${'f'.repeat(40)} -->`,
  }));
  const writes = [];
  const bases = [];
  const api = async (path, token, body) => {
    if (path.startsWith('openclaw/')) {
      assert.equal(token, undefined);
      assert.equal(body, undefined);
      return path.endsWith('209776') ? { state: 'closed', pull_request: { merged_at: 'today' } } : { state: 'open' };
    }
    assert.equal(token, 'fixture');
    if (path === target) return { state: 'open' };
    if (body) {
      assert.equal(path, target + '/comments');
      writes.push(body);
      comments.push({ user: { login: 'github-actions[bot]' }, body });
      if (writes.length === 2) throw new Error('lost POST response');
      return;
    }
    assert.ok(path.startsWith(target + '/comments?per_page=100&page='));
    return path.endsWith('=1') ? comments.slice(0, 100) : comments.slice(100);
  };
  const run = when => weeklyWatch(env, new Date(when), api, (url, base) => {
    assert.equal(url, 'https://github.com/openclaw/openclaw.git');
    bases.push(base);
    return { head: 'a'.repeat(40), summary: 'fixture' };
  });
  await run('2026-12-20T23:59:59-08:00');
  await assert.rejects(run('2026-12-21T00:00:00-08:00'), /lost POST response/);
  assert.equal(await run('2026-12-25T17:00:00-08:00'), 'Already reported');
  await run('2027-01-04T09:00:00-08:00');
  assert.equal(writes.length, 3);
  assert.match(writes[0], /2026-12-14/);
  assert.match(writes[1], /2026-12-21/);
  assert.match(writes[1], /PR 209776.*merged/);
  assert.match(writes[1], /Issue 210147.*open/);
  assert.deepEqual(bases, [undefined, 'a'.repeat(40), 'a'.repeat(40)]);
});

test('watch fails closed without authorization, open issue, complete reads or valid history', async () => {
  for (const override of [{ OPENCLAW_WATCH_ISSUE: '' }, { OPENCLAW_WATCH_ISSUE: '../1' },
    { GITHUB_REPOSITORY: 'other' }, { GITHUB_EVENT_NAME: 'push' }, { GITHUB_REF: 'refs/heads/dev' },
    { GITHUB_TOKEN: '' }]) {
    await assert.rejects(weeklyWatch({ ...env, ...override }, new Date(), assert.fail), /authorized/);
  }
  for (const failure of ['closed', 'PR', 'comments', 'dependency', 'history']) {
    const api = async (path, token, body) => {
      assert.equal(body, undefined);
      if (path === target) return { state: failure === 'closed' ? 'closed' : 'open', pull_request: failure === 'PR' };
      if (path.includes('/comments')) return failure === 'comments' ? {} : [];
      return { state: failure === 'dependency' ? 'unknown' : 'open' };
    };
    await assert.rejects(weeklyWatch(env, new Date(), api, () => { throw new Error('bad history'); }),
      /open tracking issue|Invalid issue comments|Invalid upstream state|bad history/);
  }
});

test('schedule is opt-in, serialized and does not persist credentials', () => {
  const workflow = readFileSync(new URL('../.github/workflows/openclaw-watch.yml', import.meta.url), 'utf8');
  assert.match(workflow, /vars.OPENCLAW_WATCH_ISSUE != ''/);
  assert.match(workflow, /group: openclaw-weekly-watch\s+cancel-in-progress: false/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /workflow_dispatch|pull_request|submodules:|contents: write/);
});
