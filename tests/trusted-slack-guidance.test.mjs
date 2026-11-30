import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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

test('refuses to create a wildcard entry, which would change Slack admission', () => {
  const config = baseline();
  delete config.channels.slack.channels['*'];
  assert.throws(() => applyTrustedSlackGuidance(config, template), /wildcard_entry_required/);
  assert.deepEqual(missingTrustedSlackGuidance(config, template), ['channels.slack.channels.*']);
});

test('covers account-scoped Slack channel maps and rejects ambiguous markers', () => {
  const config = baseline();
  config.channels.slack.accounts = { ops: { channels: { '*': { enabled: true } } } };
  const candidate = applyTrustedSlackGuidance(config, template);
  assert.equal(candidate.channels.slack.accounts.ops.channels['*'].systemPrompt, block);
  config.channels.slack.channels.C0DEVEL0001.systemPrompt = `${guidanceStart}\nA\n${guidanceStart}\nB\n${guidanceEnd}`;
  assert.throws(() => applyTrustedSlackGuidance(config, template), /ambiguous_markers/);
  assert.throws(() => guidanceBlock(''), /invalid_template/);
});
