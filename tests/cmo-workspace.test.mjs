import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CMO_SKILLS, seedCmoWorkspace } from '../scripts/configure-cmo.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const agents = read('workspace/cmo-nori/AGENTS.md');

test('CMO AGENTS.md is a lean, English-only index of its skills', () => {
  assert.ok(agents.length <= 4_000, `${agents.length} characters; keep detail in skills`);
  const index = agents.slice(agents.indexOf('## Skills index'), agents.indexOf('## Drafting rules'));
  const named = [...index.matchAll(/`([a-z0-9-]+)`/g)].map(match => match[1]);
  assert.deepEqual([...named].sort(), [...CMO_SKILLS].sort());
  for (const file of ['workspace/cmo-nori/AGENTS.md', 'workspace/cmo-nori/SOUL.md',
    ...CMO_SKILLS.map(name => `workspace/skills/${name}/SKILL.md`)]) {
    assert.doesNotMatch(read(file), /\p{Script=Han}/u, `${file} must be English only`);
  }
});

test('X is the only platform and owner approval stays in the CMO instructions', () => {
  const flat = text => text.replace(/\s+/g, ' ');
  assert.match(flat(agents), /Never ask which platform a draft is for/);
  assert.match(flat(agents), /only X is supported for now/);
  assert.match(flat(agents), /The account owner approves every edition before it is published/);
  const editorial = flat(read('workspace/skills/cmo-editorial/SKILL.md'));
  assert.doesNotMatch(editorial, /confirm where it will be published|named platform other than X give the copy/);
  const delegation = flat(read('workspace/skills/nori-cmo-delegation/SKILL.md'));
  assert.match(delegation, /never ask which platform/);
  assert.match(delegation, /unsupported_platform/);
});

test('every CMO skill names itself, says when to use it and cites its sources', () => {
  for (const name of CMO_SKILLS) {
    const text = read(`workspace/skills/${name}/SKILL.md`);
    assert.match(text, new RegExp(`^name: ${name}$`, 'm'));
    assert.match(text.match(/^description: (.+)$/m)?.[1] ?? '', /\bUse\b/);
    if (name !== 'cmo-editorial') assert.match(text, /^## References$/m, `${name} needs a references section`);
  }
});

test('seeding copies AGENTS.md, SOUL.md and every CMO skill without overwriting local edits', async t => {
  const workspace = mkdtempSync(join(tmpdir(), 'cmo-workspace-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  mkdirSync(join(workspace, 'skills', 'cmo-editorial'), { recursive: true });
  writeFileSync(join(workspace, 'skills', 'cmo-editorial', 'SKILL.md'), 'local customization');
  await seedCmoWorkspace(workspace);
  await seedCmoWorkspace(workspace);
  assert.equal(readFileSync(join(workspace, 'AGENTS.md'), 'utf8'), agents);
  assert.equal(readFileSync(join(workspace, 'SOUL.md'), 'utf8'), read('workspace/cmo-nori/SOUL.md'));
  assert.equal(readFileSync(join(workspace, 'skills', 'cmo-editorial', 'SKILL.md'), 'utf8'), 'local customization');
  for (const name of CMO_SKILLS.filter(name => name !== 'cmo-editorial')) {
    assert.ok(existsSync(join(workspace, 'skills', name, 'SKILL.md')), name);
  }
});
