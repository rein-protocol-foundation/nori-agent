import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  applyTrustedSlackGuidance, defaultTemplate, guidanceBlock, guidanceEnd, guidanceStart, missingTrustedSlackGuidance,
} from '../scripts/configure-trusted-slack-guidance.mjs';

const template = readFileSync(defaultTemplate, 'utf8');
const block = guidanceBlock(template);
const baseline = () => ({
  channels: {
    slack: {
      groupPolicy: 'allowlist',
      channels: {
        C0TEST00001: { enabled: true, requireMention: true, users: ['U1'] },
        C0DEVEL0001: { enabled: true, systemPrompt: '# Development-channel response policy\n\nReply in thread.' },
        '*': { enabled: true, requireMention: true, tools: { allow: ['automations'] } },
      },
    },
    discord: { enabled: true, guilds: { G1: { channels: { D1: { systemPrompt: 'community' } } } } },
    feishu: { enabled: true, groups: { '*': { tools: { allow: ['rein_status'] } } } },
  },
});

test('the template is the only copy of the trusted Slack guidance', () => {
  assert.equal(existsSync(new URL('../plugins/rein-host-guard/OPERATIONS.md', import.meta.url)), false);
  const entry = readFileSync(new URL('../plugins/rein-host-guard/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /before_prompt_build|prependSystemContext|readFileSync/);
  assert.match(entry, /before_tool_call/);
  assert.match(template, /Do not delete OpenClaw core/);
  assert.match(template, /Do not edit\ngateway configuration just to remember a fact/);
  assert.match(template, /This authority is specific to trusted Slack ingress/);
});

test('channel task turns stay on the requested work instead of exploring the host', () => {
  assert.match(template, /Do the task that was asked/);
  assert.match(template, /Outside the development channel,\ndo not investigate the host/);
  assert.match(template, /runtime state, session or\ntranscript databases/);
  const skill = readFileSync(new URL('../workspace/skills/nori-task-loop/SKILL.md', import.meta.url), 'utf8');
  assert.match(skill, /Start on the requested work/);
  assert.match(skill, /Do not search the host, read Nori's plugin source/);
  const agents = readFileSync(new URL('../workspace/AGENTS.md', import.meta.url), 'utf8');
  assert.match(agents, /In every channel task, do the task\s+asked/);
});

test('workspace AGENTS.md fits the bootstrap limit, so its trusted Slack section is not truncated', () => {
  // OpenClaw truncates a workspace bootstrap file above 20,000 characters in the injected context.
  const agents = readFileSync(new URL('../workspace/AGENTS.md', import.meta.url), 'utf8');
  assert.ok(agents.length <= 20_000, `${agents.length} characters; OpenClaw injects at most 20,000`);
});

test('a refusal stops the action and preserves safe work, the stated reason and the next step', () => {
  assert.match(template, /When an authorization check or a tool refuses a call, tell the user the stated reason/);
  assert.match(template, /Do not use exec, read or other tools to inspect code, logs or configuration to\nfind out why/);
  const agents = readFileSync(new URL('../workspace/AGENTS.md', import.meta.url), 'utf8');
  assert.match(agents, /refuses a\ncall, tell the user the stated reason directly; do not use exec or read to find out why/);
  const skill = readFileSync(new URL('../workspace/skills/nori-task-loop/SKILL.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  assert.match(skill, /task tool or authorization check refuses an action, stop that action/);
  assert.match(skill, /Do not retry it another way or inspect code, logs or configuration/);
  assert.match(skill, /deliver any completed work safe for this audience/);
  assert.match(skill, /explain the stated reason in plain language and tell the user what they can do next/);
});

test('installs guidance on the wildcard and on channels with their own prompt', () => {
  const original = baseline();
  const before = JSON.stringify(original);
  const candidate = applyTrustedSlackGuidance(original, template);
  assert.equal(JSON.stringify(original), before, 'input is not mutated');
  const channels = candidate.channels.slack.channels;
  assert.equal(channels['*'].systemPrompt, block);
  assert.ok(channels.C0DEVEL0001.systemPrompt.startsWith(block + '\n\n# Development-channel response policy'));
  // A channel without its own prompt inherits the wildcard prompt natively; no copy is added.
  assert.equal(channels.C0TEST00001.systemPrompt, undefined);
  assert.deepEqual(missingTrustedSlackGuidance(candidate, template), []);
});

test('preserves admission, tools and every non-Slack channel', () => {
  const original = baseline();
  const candidate = applyTrustedSlackGuidance(original, template);
  assert.deepEqual(candidate.channels.discord, original.channels.discord);
  assert.deepEqual(candidate.channels.feishu, original.channels.feishu);
  for (const [key, entry] of Object.entries(original.channels.slack.channels)) {
    const { systemPrompt: _before, ...rest } = entry;
    const { systemPrompt: _after, ...candidateRest } = candidate.channels.slack.channels[key];
    assert.deepEqual(candidateRest, rest, key);
  }
  assert.deepEqual(Object.keys(candidate.channels.slack.channels), Object.keys(original.channels.slack.channels));
  assert.doesNotMatch(JSON.stringify(candidate.channels.discord) + JSON.stringify(candidate.channels.feishu), /Trusted Slack host operations/);
});

test('is idempotent and replaces an outdated marked block in place', () => {
  const once = applyTrustedSlackGuidance(baseline(), template);
  assert.deepEqual(applyTrustedSlackGuidance(once, template), once);
  const outdated = structuredClone(once);
  outdated.channels.slack.channels.C0DEVEL0001.systemPrompt =
    `Intro\n\n${guidanceStart}\nold text\n${guidanceEnd}\n\nTail`;
  const updated = applyTrustedSlackGuidance(outdated, template);
  assert.equal(updated.channels.slack.channels.C0DEVEL0001.systemPrompt, `Intro\n\n${block}\n\nTail`);
});

test('check reports channels whose resolved prompt would lack the guidance', () => {
  const config = applyTrustedSlackGuidance(baseline(), template);
  config.channels.slack.channels.C0NEWPROMPT = { enabled: true, systemPrompt: 'A new channel with its own prompt' };
  config.channels.slack.channels.C0NEWPLAIN = { enabled: true };
  assert.deepEqual(missingTrustedSlackGuidance(config, template), ['channels.slack.channels.C0NEWPROMPT']);
  config.channels.slack.channels['*'].systemPrompt = 'stale';
  assert.deepEqual(missingTrustedSlackGuidance(config, template),
    ['channels.slack.channels.*', 'channels.slack.channels.C0NEWPROMPT']);
});

test('an empty channel prompt still receives the block, since it would hide the wildcard', () => {
  const config = baseline();
  config.channels.slack.channels.C0EMPTY0001 = { enabled: true, systemPrompt: '' };
  assert.deepEqual(missingTrustedSlackGuidance(config, template).includes('channels.slack.channels.C0EMPTY0001'), true);
  assert.equal(applyTrustedSlackGuidance(config, template).channels.slack.channels.C0EMPTY0001.systemPrompt, block);
});

test('refuses to create a wildcard entry, which would change Slack admission', () => {
  const config = baseline();
  delete config.channels.slack.channels['*'];
  assert.throws(() => applyTrustedSlackGuidance(config, template), /wildcard_entry_required/);
  assert.deepEqual(missingTrustedSlackGuidance(config, template),
    ['channels.slack.channels.*', 'channels.slack.channels.C0DEVEL0001']);
});

test('accepts configs whose channel maps are all account-scoped', () => {
  const config = baseline();
  delete config.channels.slack.channels;
  config.channels.slack.accounts = { ops: { channels: { '*': { enabled: true } } } };
  const candidate = applyTrustedSlackGuidance(config, template);
  assert.equal(candidate.channels.slack.channels, undefined);
  assert.deepEqual(missingTrustedSlackGuidance(candidate, template), []);
});

test('CLI writes a 0600 candidate and never overwrites', async () => {
  const { mkdtempSync, writeFileSync, statSync, rmSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const script = fileURLToPath(new URL('../scripts/configure-trusted-slack-guidance.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'trusted-slack-guidance-'));
  try {
    const input = join(dir, 'in.json'), out = join(dir, 'out.json');
    writeFileSync(input, JSON.stringify(baseline()));
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(run('--config', input, '--check').status, 1);
    assert.equal(run('--config', input, '--out', out).status, 0, 'writes candidate');
    assert.equal(statSync(out).mode & 0o777, 0o600);
    assert.notEqual(run('--config', input, '--out', out).status, 0, 'refuses to overwrite');
    assert.equal(run('--check', '--config', out).status, 0);
    assert.notEqual(run('--config', input).status, 0, 'usage error');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('covers account-scoped Slack channel maps and rejects ambiguous markers', () => {
  const config = baseline();
  config.channels.slack.accounts = { ops: { channels: { '*': { enabled: true } } } };
  const candidate = applyTrustedSlackGuidance(config, template);
  assert.equal(candidate.channels.slack.accounts.ops.channels['*'].systemPrompt, block);
  const middle = applyTrustedSlackGuidance(baseline(), template);
  middle.channels.slack.channels.C0DEVEL0001.systemPrompt = `Head\n\n${block}\n\nTail`;
  assert.deepEqual(applyTrustedSlackGuidance(middle, template), middle, 'mid-prompt block is kept in place');
  config.channels.slack.channels.C0DEVEL0001.systemPrompt = `${guidanceStart}\nA\n${guidanceStart}\nB\n${guidanceEnd}`;
  assert.throws(() => applyTrustedSlackGuidance(config, template), /ambiguous_markers/);
  assert.throws(() => guidanceBlock(''), /invalid_template/);
});
