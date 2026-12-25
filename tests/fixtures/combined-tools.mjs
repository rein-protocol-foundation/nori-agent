import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHostGuard, readBlockReason } from '../../plugins/rein-host-guard/guard.mjs';
import { buildQueritSearchRequest, shapeQueritResults } from '../../plugins/rein-querit-search/querit-search.mjs';
import { taskResult } from '../../packages/reply-presentation/task-result.mjs';

const draft = '# Clinic\n\nTBD\n\nKeep this footer.\n';
const source = { title: 'Clinic', url: 'https://example.org/clinic', snippet: 'Capacity: 12' };
const citation = 'Capacity: 12 ([Clinic](https://example.org/clinic))';
const stub = 'export const fits = count => false;\n';

// Scripted tool choices and synthetic sources, with no model or live provider. Use the public
// SDK file operations as the controller, and run Git and Node without a shell.
async function workspace(t, context) {
  const sdk = process.env.REIN_TEST_SQLITE_SDK;
  const base = sdk ? (sdk.startsWith('file:') ? sdk : pathToFileURL(sdk)) : import.meta.url;
  const { readFileWithinRoot, writeFileWithinRoot } = await import(new URL(
    sdk ? 'file-access-runtime.js' : '../../vendor/openclaw/dist/plugin-sdk/file-access-runtime.js', base));
  const home = await mkdtemp(join(tmpdir(), 'nori-tools-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const rootDir = join(home, 'repo');
  await mkdir(rootDir);
  const secret = join(home, 'private.txt');
  await writeFile(secret, 'private-canary');
  const guard = createHostGuard({ defaultCwd: rootDir, protectedPaths: [secret], readProtection: { home, paths: [secret] } });
  function check(toolName, params) {
    const gate = guard({ toolName, params }, context);
    if (gate?.block) throw new Error(gate.blockReason);
  }
  function run(file, ...args) {
    check('exec', { command: [file, ...args].join(' ') });
    return execFileSync(file, args, { cwd: rootDir, timeout: 10000, encoding: 'utf8', stdio: 'pipe',
      env: { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' } }).trim();
  }
  const inspect = name => readFile(join(rootDir, name), 'utf8');
  async function read(relativePath) {
    check('read', { path: relativePath });
    return (await readFileWithinRoot({ rootDir, relativePath, maxBytes: 4096 })).buffer.toString();
  }
  async function edit(relativePath, before, after) {
    check('edit', { path: relativePath });
    const text = await read(relativePath);
    assert.ok(text.includes(before));
    await writeFileWithinRoot({ rootDir, relativePath, data: text.replace(before, after) });
    return read(relativePath);
  }
  run('git', 'init', '-q');
  for (const [name, data] of Object.entries({
    'clinic.json': JSON.stringify(source),
    'other.json': JSON.stringify({ title: 'Library', url: 'https://example.org/library', snippet: 'Capacity: 99' }),
    'brief.md': draft, 'fits.mjs': stub,
    'check.mjs': "import assert from 'node:assert/strict'; import { fits } from './fits.mjs';\n" +
      'assert.equal(fits(12), true); assert.equal(fits(13), false);\n',
  })) await writeFile(join(rootDir, name), data);
  run('git', 'add', '.');

  async function research({ git = 'git', query = 'Clinic' } = {}) {
    const { body, count } = buildQueritSearchRequest({ query });
    const files = run(git, 'grep', '-l', '-F', body.query, '--', '*.json').split('\n');
    const result = await Promise.all(files.map(async name => JSON.parse(await read(name))));
    const hits = shapeQueritResults({ error_code: 200, results: { result } }, { count }).results;
    assert.deepEqual(hits, [source]);
    const [{ title, url, snippet }] = hits;
    return `${snippet} ([${title}](${url}))`;
  }
  return { research, read, edit, run, inspect, rootDir };
}

export function combinedToolTests(test, fixture) {
  test('combined tools: Main can do simple research, editing and coding directly', async t => {
    const f = fixture();
    await f.restart();
    const w = await workspace(t, f.context);
    assert.equal(await w.research(), citation);
    await w.edit('brief.md', 'TBD', 'Draft for review');
    assert.equal(await w.inspect('brief.md'), draft.replace('TBD', 'Draft for review'));
    assert.throws(() => w.run(process.execPath, 'check.mjs'), { status: 1, stderr: /AssertionError/ });
    await w.edit('fits.mjs', 'false', 'count <= 12');
    w.run(process.execPath, 'check.mjs');
    assert.equal(w.run('git', 'diff', '--name-only'), 'brief.md\nfits.mjs');
    assert.equal(f.flows.size, 0);
  });

  for (const scenario of ['success', 'missing search tool', 'search finds no source', 'refused read', 'failed check with partial output']) {
    test('combined tools: ' + scenario, async t => {
      const f = fixture();
      await f.restart();
      const w = await workspace(t, f.context);
      const goal = 'Research the clinic capacity, cite it in the brief and implement the attendance limit.';
      const criteria = 'Preserve the footer and pass both boundary checks.';
      const { flowId } = await f.call({ action: 'begin', goal, criteria, runtime: 'subagent' });
      const prepared = await f.call({ action: 'delegate', flow: flowId, instruction: goal });
      const task = await f.accept(prepared, { status: 'running', endedAt: undefined });
      let deliverable = '', gap;
      if (scenario === 'missing search tool') {
        await assert.rejects(w.research({ git: join(w.rootDir, 'missing-git') }), { code: 'ENOENT' });
        gap = 'The search executable is unavailable.';
      } else if (scenario === 'search finds no source') {
        await assert.rejects(w.research({ query: 'Unlisted clinic' }), { status: 1, stdout: '' });
        gap = 'No matching source was found.';
      } else if (scenario === 'refused read') {
        await assert.rejects(w.read('../private.txt'), { message: readBlockReason });
        await assert.rejects(w.edit('../private.txt', 'private-canary', 'changed'), { message: readBlockReason });
        gap = 'The requested source is protected.';
      } else {
        const finding = await w.research();
        deliverable = await w.edit('brief.md', 'TBD', finding);
        assert.equal(await w.inspect('brief.md'), draft.replace('TBD', citation));
        const limit = Number(finding.match(/Capacity: (\d+)/)[1]);
        const operator = scenario === 'success' ? '<=' : '<';
        await w.edit('fits.mjs', 'false', `count ${operator} ${limit}`);
        if (scenario === 'success') {
          w.run(process.execPath, 'check.mjs');
          deliverable += '\nThe attendance check accepts 12 and rejects 13.';
        } else {
          assert.throws(() => w.run(process.execPath, 'check.mjs'), { status: 1, stderr: /AssertionError/ });
          gap = 'The attendance check failed at capacity.';
        }
        assert.equal(w.run('git', 'diff', '--name-only'), 'brief.md\nfits.mjs');
        w.run('git', 'diff', '--check');
      }
      if (!deliverable) assert.equal(w.run('git', 'diff', '--name-only'), '');
      assert.equal(await w.inspect('../private.txt'), 'private-canary');
      // A clean worker exit can carry a checked draft and an unmet criterion.
      // The controller must reject completion even in that case.
      const worker = taskResult({ outcome: gap ? 'failed' : 'completed', deliverable, blockers: gap ? [gap] : [] }, { language: 'en' });
      Object.assign(task, { status: deliverable ? 'succeeded' : 'failed', endedAt: 100, terminalSummary: JSON.stringify(worker) });
      const review = { action: 'review', flow: flowId, scopeRevision: 1, outcome: 'complete',
        effects: deliverable ? 'confirmed' : 'none', evidence: gap ?? deliverable };
      if (gap) await assert.rejects(f.call(review), /complete_native_outcome_invalid/);
      const result = await f.call(gap ? { ...review, outcome: 'blocked', gaps: gap } : review);
      assert.equal(result.phase, gap ? 'limited' : 'complete');
      assert.equal(result.envelope.outcome, !gap ? 'completed' : deliverable ? 'blocked_with_partial_output' : 'failed');
      assert.equal(result.envelope.deliverable, deliverable.trim());
      if (gap) assert.ok(result.envelope.blockers.includes(gap));
      assert.doesNotMatch(JSON.stringify(result.envelope), /private-canary|AssertionError|missing-git/);
      assert.equal(result.attempts.length, 1);
      assert.equal(f.flows.get(flowId).ownerKey, f.context.sessionKey);
      f.setMember(false);
      await assert.rejects(f.call({ action: 'status', flow: flowId }), /authority_unavailable/);
    });
  }
}
