import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { configureReplyPresentation, registerReplyPresentationPlugin } from '../scripts/configure-reply-presentation.mjs';

const plugin = 'rein-reply-presentation';
const pluginPath = '/nori/plugins/' + plugin;

function profile() {
  return {
    agents: { entries: { main: { tools: { allow: ['message'] } } } },
    bindings: [{ agentId: 'main', match: { channel: 'feishu', accountId: 'internal' } }],
    channels: {
      slack: { replyToMode: 'off', dmPolicy: 'disabled', accounts: {
        community: { streaming: { mode: 'off' }, typingReaction: '', markdown: { tables: 'code' } },
      } },
      discord: { dmPolicy: 'allowlist', allowFrom: ['111111111111111111'], accounts: {
        community: { ackReactionScope: 'off', streaming: { progress: { toolProgress: false } } },
      } },
      feishu: { renderMode: 'raw', streaming: { mode: 'off', chunkMode: 'newline' }, accounts: {
        community: { groupAllowFrom: ['oc_fixture'], renderMode: 'raw', streaming: { mode: 'off' } },
        internal: { groupAllowFrom: ['oc_internal'], groupSenderAllowFrom: ['ou_fixture'] },
      } },
      telegram: { streaming: { mode: 'partial' } },
    },
    messages: { responseUsage: { telegram: 'tokens' } },
    plugins: { allow: ['rein-operations', 'telegram'], load: { paths: ['/nori/plugins/rein-operations/'] },
      entries: { 'rein-operations': { enabled: true } } },
  };
}

test('scoped native defaults preserve channel authority and existing account settings', () => {
  const original = profile();
  const before = structuredClone(original);
  const result = configureReplyPresentation(original);
  assert.deepEqual(original, before);
  assert.deepEqual(result.agents, before.agents);
  assert.deepEqual(result.bindings, before.bindings);
  assert.deepEqual(result.channels, {
    slack: { ...before.channels.slack, streaming: { mode: 'partial', nativeTransport: true },
      markdown: { tables: 'bullets' }, typingReaction: 'hourglass_flowing_sand' },
    discord: { ...before.channels.discord, streaming: { mode: 'progress' }, markdown: { tables: 'bullets' },
      ackReactionScope: 'group-mentions' },
    feishu: { ...before.channels.feishu, typingIndicator: true },
    telegram: before.channels.telegram,
  });
  assert.deepEqual(result.messages.responseUsage, { telegram: 'tokens', slack: 'full', discord: 'full', feishu: 'full' });
  assert.deepEqual(result.plugins, {
    allow: [...before.plugins.allow, plugin], load: { paths: [...before.plugins.load.paths, pluginPath] },
    entries: { ...before.plugins.entries, [plugin]: { enabled: true } },
  });
  assert.deepEqual(configureReplyPresentation(result), result);
});

test('explicit options, legacy settings and opt-outs survive candidate preparation', () => {
  const original = profile();
  original.channels.slack.streaming = { mode: 'block', nativeTransport: false };
  original.channels.slack.typingReaction = '';
  original.channels.slack.markdown = { tables: 'off' };
  original.channels.discord.streamMode = 'off';
  original.channels.feishu.enabled = false;
  original.messages = { ackReactionScope: 'off', statusReactions: { enabled: false },
    responseUsage: { default: 'off', slack: 'tokens', webchat: 'full' }, usageTemplate: '/configured/usage.json' };
  original.plugins.entries[plugin] = { enabled: false, hooks: { allowConversationAccess: false } };
  const result = configureReplyPresentation(original, { upgradeLarkRendering: true });
  assert.deepEqual(result.channels.slack, original.channels.slack);
  assert.deepEqual(result.channels.discord, { ...original.channels.discord, markdown: { tables: 'bullets' } });
  assert.deepEqual(result.channels.feishu, original.channels.feishu);
  assert.deepEqual(result.messages, original.messages);
  assert.deepEqual(result.plugins, original.plugins);

  const legacy = { channels: { slack: { streaming: false }, feishu: { streaming: false, renderMode: 'raw' } },
    messages: { responseUsage: 'off' } };
  const migrated = configureReplyPresentation(legacy, { upgradeLarkRendering: true });
  assert.equal(migrated.channels.slack.streaming, false);
  assert.equal(migrated.channels.feishu.streaming, false);
  assert.deepEqual(migrated.messages, legacy.messages);
  assert.equal(migrated.channels.discord, undefined);
  legacy.channels.slack.streaming = 'off';
  assert.equal(configureReplyPresentation(legacy).channels.slack.streaming, 'off');
});

test('one-time Feishu upgrade replaces the old root settings and retains controls and overrides', () => {
  const original = profile();
  const upgradeLarkRendering = true;
  const result = configureReplyPresentation(original, { channels: ['feishu'], upgradeLarkRendering });
  assert.deepEqual(result.channels.feishu, { ...original.channels.feishu, renderMode: 'card',
    streaming: { mode: 'partial', chunkMode: 'newline' }, typingIndicator: true });
  assert.deepEqual(result.channels.slack, original.channels.slack);
  assert.deepEqual(result.channels.discord, original.channels.discord);
  assert.deepEqual(result.messages.responseUsage, { telegram: 'tokens', feishu: 'full' });
  assert.deepEqual(configureReplyPresentation(result, { channels: ['feishu'], upgradeLarkRendering }), result);
  original.channels.feishu.streaming.mode = 'partial';
  assert.equal(configureReplyPresentation(original, { upgradeLarkRendering }).channels.feishu.renderMode, 'raw');
});

test('Slack accounts with implicit progress keep their progress options effective', () => {
  const original = { channels: { slack: { accounts: { community: {
    streaming: { progress: { toolProgress: false, nativeTaskCards: false } },
  } } } } };
  const result = configureReplyPresentation(original);
  assert.deepEqual(result.channels.slack.streaming, { mode: 'progress' });
  assert.deepEqual(result.channels.slack.accounts, original.channels.slack.accounts);
});

test('plugin registration uses the configured release root and preserves restrictive policies', () => {
  for (const plugins of [{ enabled: false }, { allow: ['rein-operations'], deny: [plugin] }]) {
    const config = { plugins: structuredClone(plugins) };
    registerReplyPresentationPlugin(config);
    assert.deepEqual(config.plugins, plugins);
  }
  const config = { plugins: { allow: [], load: { paths: [pluginPath] }, entries: {
    [plugin]: { hooks: { allowConversationAccess: false } },
  } } };
  registerReplyPresentationPlugin(config);
  assert.deepEqual(config.plugins.allow, []);
  assert.deepEqual(config.plugins.load.paths, [pluginPath]);
  assert.deepEqual(config.plugins.entries[plugin], { enabled: true, hooks: { allowConversationAccess: false } });
  const unrelated = { channels: { telegram: { enabled: true }, discord: { enabled: false } } };
  assert.deepEqual(configureReplyPresentation(unrelated), unrelated);
});

test('CLI produces an exclusive private candidate and leaves the input and backup intact', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'nori-reply-presentation-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = join(dir, 'openclaw.json'), target = join(dir, 'candidate.json');
  const original = profile();
  const before = JSON.stringify(original);
  await writeFile(source, before, { mode: 0o600 });
  const script = fileURLToPath(new URL('../scripts/configure-reply-presentation.mjs', import.meta.url));
  const run = (output, ...args) => spawnSync(process.execPath, [script, source, output, ...args], { encoding: 'utf8' });
  const created = run(target, '--upgrade-lark-rendering');
  assert.equal(created.status, 0, created.stderr);
  if (process.platform !== 'win32') assert.equal((await stat(target)).mode & 0o777, 0o600);
  const content = await readFile(target, 'utf8');
  assert.deepEqual(JSON.parse(content), configureReplyPresentation(original, { upgradeLarkRendering: true }));
  assert.equal(run(target).status, 1);
  assert.equal(run(source).status, 1);
  assert.equal(await readFile(source, 'utf8'), before);
  assert.equal(await readFile(target, 'utf8'), content);
});

test('registration check detects a retained profile missing the deployed formatter', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'nori-registration-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = join(dir, 'profile.json'), script = fileURLToPath(new URL('../scripts/configure-reply-presentation.mjs', import.meta.url));
  const check = () => spawnSync(process.execPath, [script, '--check-registration', source]).status;
  await writeFile(source, JSON.stringify(profile()));
  assert.equal(check(), 1);
  const candidate = configureReplyPresentation(profile());
  await writeFile(source, JSON.stringify(candidate));
  assert.equal(check(), 0);
  delete candidate.plugins.entries[plugin];
  await writeFile(source, JSON.stringify(candidate));
  assert.equal(check(), 0);
  candidate.plugins.deny = [plugin];
  await writeFile(source, JSON.stringify(candidate));
  assert.equal(check(), 1);
});
