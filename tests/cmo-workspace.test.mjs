import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs';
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
  assert.match(flat(agents), /independent reviewer rewrites and checks every reply and original/);
  for (const file of ['AGENTS.md', 'workspace/cmo-nori/AGENTS.md']) {
    assert.match(flat(read(file)), /owner posts by hand.*daily growth.*API Direct.*official API once adopted.*cmo-account-safety/);
  }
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
  const examples = 'skills/nori-clear-writing/references/examples.md';
  assert.equal(readFileSync(join(workspace, examples), 'utf8'), read('workspace/' + examples));
  for (const skill of ['nori-clear-writing', 'nori-web-search', 'cmo-humanizer']) {
    const path = 'skills/' + skill + '/SKILL.md';
    assert.equal(readFileSync(join(workspace, path), 'utf8'), read('workspace/' + path));
  }
  assert.match(agents, /Use `nori-clear-writing` to check facts, attribution and wording\. Run `cmo-humanizer`, then save/);
});

test('upgrades fill missing nested skill files without following links or replacing edits', async t => {
  const root = mkdtempSync(join(tmpdir(), 'cmo-references-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const templates = join(root, 'templates');
  const workspace = join(root, 'workspace');
  mkdirSync(join(templates, 'cmo-nori'), { recursive: true });
  for (const name of ['AGENTS.md', 'SOUL.md']) writeFileSync(join(templates, 'cmo-nori', name), name);
  for (const skill of CMO_SKILLS) {
    mkdirSync(join(templates, 'skills', skill), { recursive: true });
    writeFileSync(join(templates, 'skills', skill, 'SKILL.md'), skill);
  }
  const references = join('skills', CMO_SKILLS[0], 'references', 'examples');
  const source = join(templates, references);
  const target = join(workspace, references);
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, 'example.md'), 'original');
  await seedCmoWorkspace(workspace, templates);
  assert.equal(readFileSync(join(target, 'example.md'), 'utf8'), 'original');
  writeFileSync(join(target, 'example.md'), 'local');
  writeFileSync(join(source, 'new.md'), 'added');
  await seedCmoWorkspace(workspace, templates);
  assert.equal(readFileSync(join(target, 'example.md'), 'utf8'), 'local');
  assert.equal(readFileSync(join(target, 'new.md'), 'utf8'), 'added');
  symlinkSync(root, join(source, 'escape'));
  await assert.rejects(seedCmoWorkspace(workspace, templates), /regular/);
  rmSync(join(source, 'escape'));
  rmSync(target, { recursive: true });
  symlinkSync(root, target);
  await assert.rejects(seedCmoWorkspace(workspace, templates), /links/);
  assert.equal(existsSync(join(root, 'new.md')), false);
});

test('the seeded growth plan keeps LA event decisions and private sponsor research together', async t => {
  const workspace = mkdtempSync(join(tmpdir(), 'cmo-growth-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  await seedCmoWorkspace(workspace);
  const plan = readFileSync(join(workspace, 'skills/cmo-growth-plan/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(plan, /in-person social in Los Angeles/);
  assert.match(plan, /Ask the owner what Skydive refers to/);
  assert.match(plan, /demo night and an AI agent safety workshop/);
  assert.match(plan, /confirm the date and venue before any announcement/);
  assert.match(plan, /partners and sponsors is a standing CMO goal/);
  assert.match(plan, /action=status.*section=drafts/);
  assert.match(plan, /7,500 characters including the emails/);
  assert.match(plan, /Sum the line items.*RSVP capacity/);
  assert.match(plan, /placeholders for date, time, venue, speaker/);
  assert.match(plan, /Never infer an email address/);
  assert.match(plan, /private research.*Do not send, submit forms/);
  assert.equal(agents.split('\n').filter(line => line.includes('cmo-growth-plan')).length, 1);
});

test('the priority target is search-only and confined to enabled discovery', async t => {
  const workspace = mkdtempSync(join(tmpdir(), 'cmo-paused-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  await seedCmoWorkspace(workspace);
  const plan = readFileSync(join(workspace, 'skills/cmo-growth-plan/SKILL.md'), 'utf8');
  assert.match(plan, /Only an explicitly enabled discovery cron/);
  assert.match(plan, /Dwarkesh Patel \(Dwarkesh Podcast\).*prioritize indexed posts/);
  assert.ok(plan.includes('https://x.com/dwarkesh_sp'));
  assert.ok(plan.includes('https://www.youtube.com/@DwarkeshPatel'));
});
