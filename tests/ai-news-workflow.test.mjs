import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import plugin from '../plugins/rein-ai-news/index.mjs';

const daily = randomUUID(), weekly = randomUUID();
const base = { agentId: 'main', sessionKey: 'agent:main:cron:' + daily, assertInvocationCurrent() {} };
function factory(runtimeDirectory) {
  let registration;
  plugin.register({ pluginConfig: { daily, weekly, runtimeDirectory }, registerTool(tool, opts) {
    registration = tool;
    assert.equal(tool.contextVersion, 2);
    assert.deepEqual(opts.names, ['rein_ai_news']);
  } });
  return registration.create;
}

test('only exact scheduled sessions have a news capability', () => {
  const create = factory('/fixture');
  for (const sessionKey of ['agent:main:main', 'agent:main:cron:' + randomUUID(), base.sessionKey + ':child',
    'agent:other:cron:' + daily, base.sessionKey + ':run:spoof']) assert.equal(create({ ...base, sessionKey }), null);
  for (const invalid of [{ agentId: 'other' }, { backgroundRun: {} }, { sandboxed: true }])
    assert.equal(create({ ...base, ...invalid }), null);
  assert.equal(create(base).name, 'rein_ai_news');
  assert.equal(create({ ...base, sessionKey: base.sessionKey + ':run:' + randomUUID() }).name, 'rein_ai_news');
});

test('host selects edition and executable, all caller input stays on stdin', async t => {
  const root = mkdtempSync(join(tmpdir(), 'news fixture '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'skills/ai-news/scripts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'workflow.py'), 'import json, sys\nprint(json.dumps([sys.argv[1:], json.load(sys.stdin)]))\n');
  const create = factory(root);
  for (const [edition, id] of Object.entries({ daily, weekly })) {
    const tool = create({ ...base, sessionKey: 'agent:main:cron:' + id });
    const input = { action: 'preview', draft: { title: '$(false); "中文"\n--send' } };
    assert.deepEqual(JSON.parse((await tool.execute('', input)).content[0].text), [[edition], input]);
  }
  const expired = create({ ...base, assertInvocationCurrent() { throw Error('expired'); } });
  await assert.rejects(expired.execute('', { action: 'publish' }), /expired/);
});

test('scheduler template contains no ad hoc command or script instructions', () => {
  const prompt = readFileSync(new URL('../templates/ai-news-job.md', import.meta.url), 'utf8');
  assert.match(prompt, /rein_ai_news/);
  assert.doesNotMatch(prompt, /python|edition_window|exec|\.py|\.json|runtimeDirectory/);
});

test('cron patches retain job identities and leave schedules, timeouts and delivery alone', async () => {
  const { newsSchedule } = await import('../scripts/ai-news-cron.mjs');
  const { plugin, updates } = newsSchedule('/fixture', { daily, weekly, other: randomUUID() });
  assert.equal(updates.length, 2);
  for (const [i, edition] of ['daily', 'weekly'].entries()) {
    const { id, patch } = updates[i];
    assert.equal(id, plugin.config[edition]);
    assert.match(patch.payload.message, new RegExp(edition));
    assert.deepEqual(patch, { payload: { kind: 'agentTurn', message: patch.payload.message, toolsAllow: ['rein_ai_news'] } });
  }
  assert.throws(() => newsSchedule('/fixture', { daily, weekly: daily }));
});

test('real skill worker accepts only fixed operations and reports current edition without sending', async t => {
  const root = mkdtempSync(join(tmpdir(), 'news-worker-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL('../workspace/skills/ai-news/', import.meta.url), join(root, 'skills/ai-news'), { recursive: true });
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    stateDirectory: join(root, 'state'), nodeExecutable: '/unused',
    launchers: { slack: '/unused', discord: '/unused' },
    targets: { slack: 'channel:C123456789', discord: 'channel:123456789012345678' },
  }));
  const create = factory(root);
  for (const [edition, id] of Object.entries({ daily, weekly })) {
    const tool = create({ ...base, sessionKey: 'agent:main:cron:' + id });
    const invoke = async input => JSON.parse((await tool.execute('', input)).content[0].text);
    const status = await invoke({ action: 'status' });
    assert.ok(status.editionId.startsWith(edition + '-'));
    assert.deepEqual(status.text, {});
    assert.match((await invoke({ action: 'exec', command: 'true' })).error, /invalid workflow/);
  }
});
