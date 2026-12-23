import assert from 'node:assert/strict';
import { larkBroadcast } from '../../plugins/rein-router/group-broadcasts.mjs';
import { readFileSync } from 'node:fs';
import { resolveGroupToolPolicy } from '../../vendor/openclaw/src/agents/agent-tools.policy.js';
import { resolveRequesterSpawnTargetPolicy } from '../../vendor/openclaw/src/agents/subagents/spawn/subagent-target-policy.js';
import { createEmptyPluginRegistry } from '../../vendor/openclaw/src/plugins/registry-empty.js';
import { setActivePluginRegistry } from '../../vendor/openclaw/src/plugins/runtime.js';
import { createPluginRuntimeMock } from '../../vendor/openclaw/src/plugin-sdk/plugin-test-runtime.js';
import { setFeishuRuntime } from '../../vendor/openclaw/extensions/feishu/src/runtime.js';
// checkBotMentioned is module-private since 2026.10; the public parser exposes the same mentionedBot.
import { parseFeishuMessageEvent } from '../../vendor/openclaw/extensions/feishu/src/bot-content.js';
import { resolveFeishuGroupSenderActivationIngressAccess, resolveFeishuGroupToolPolicy,
  resolveFeishuReplyPolicy } from '../../vendor/openclaw/extensions/feishu/src/policy.js';
import { FeishuConfigSchema } from '../../vendor/openclaw/extensions/feishu/src/config-schema.js';
import { resolveFeishuSessionConversation } from '../../vendor/openclaw/extensions/feishu/src/session-conversation.js';

const [path, development, community, other, sender, outsider, expectedJson] = process.argv.slice(2);
// Optional exact caps for the per-group layout; the wildcard-projected layout keeps status tools only.
const statusOnly = ['rein_status', 'rein_route_status'];
const expected: { developmentBase?: string[]; other?: string[]; community?: string[] } = JSON.parse(expectedJson ?? '{}');
const cfg = JSON.parse(readFileSync(path, 'utf8'));
FeishuConfigSchema.parse(cfg.channels.feishu);

const registry = createEmptyPluginRegistry();
registry.channels.push({ pluginId: 'feishu', source: 'native-policy-fixture', plugin: { id: 'feishu',
  groups: { resolveToolPolicy: resolveFeishuGroupToolPolicy },
  // 11.13: a loaded plugin owns its session-key grammar; the bundled topic/sender fallback applies only
  // when no plugin is registered (vendor/openclaw/src/channels/plugins/session-conversation.ts:164-167; real plugin wires it at extensions/feishu/src/channel.ts:1531).
  messaging: { resolveSessionConversation: resolveFeishuSessionConversation },
  config: { listAccountIds: config => Object.keys(config.channels.feishu.accounts) },
} } as typeof registry.channels[number]);
setActivePluginRegistry(registry);
setFeishuRuntime(createPluginRuntimeMock());
const session = (agent: string, group: string, topic: boolean) =>
  `agent:${agent}:feishu:group:${group}:${topic ? 'topic:omt_fixture:' : ''}sender:${sender}`;

for (const topic of [true, false]) {
  const parent = session('main', development, topic);
  const selected = resolveGroupToolPolicy({ config: cfg, sessionKey: parent, accountId: 'lark-internal' });
  assert.ok(selected?.allow?.includes('sessions_spawn'));
  for (const tool of expected.developmentBase ?? statusOnly) assert.ok(selected.allow.includes(tool), tool);
  const inherited = resolveGroupToolPolicy({ config: cfg, sessionKey: 'agent:nori-development:subagent:fixture',
    spawnedBy: parent, accountId: 'lark-internal' });
  assert.ok(inherited?.allow?.includes('exec'));
  assert.ok(inherited?.allow?.includes('write'));
  assert.ok(!inherited?.allow?.includes('message'));
  // The inherited cap also carries the group's own tools; the Router hook narrows the worker to its own.
  for (const tool of expected.developmentBase ?? []) assert.ok(inherited?.allow?.includes(tool), tool);
  for (const [agent, group, accountId, allow] of [['main', other, 'lark-internal', expected.other ?? statusOnly],
    ['nori-community', community, 'lark-community', expected.community ?? statusOnly]] as const)
    assert.deepEqual(resolveGroupToolPolicy({ config: cfg, sessionKey: session(agent, group, topic), accountId })?.allow, allow);
}

// The worker is a leaf natively: no explicit target, and no implicit self-spawn.
const configuredAgentIds = Object.keys(cfg.agents.entries);
for (const requestedAgentId of [undefined, 'nori-development', 'main'])
  assert.equal(resolveRequesterSpawnTargetPolicy({ cfg, requesterAgentId: 'nori-development',
    targetAgentId: requestedAgentId ?? 'nori-development', requestedAgentId, configuredAgentIds }).ok, false, String(requestedAgentId));
assert.equal(resolveRequesterSpawnTargetPolicy({ cfg, requesterAgentId: 'main', targetAgentId: 'nori-development',
  requestedAgentId: 'nori-development', configuredAgentIds }).ok, true);

const requireMention = resolveFeishuReplyPolicy({
  cfg, accountId: 'lark-internal', groupId: development, isDirectMessage: false, groupPolicy: 'allowlist',
}).requireMention;
assert.equal(requireMention, true);
const botOpenId = 'ou_' + 'c'.repeat(32);
const message = { message_type: 'text', content: JSON.stringify({ text: '@Nori' }), root_id: 'om_fixture' };
const mention = (id: string) => ({ key: '@_user_1', name: 'Nori', id: { open_id: id } });
for (const [actor, mentions, expected] of [
  [sender, [mention(botOpenId)], 'dispatch'], [outsider, [mention(botOpenId)], 'drop'],
  [sender, [], 'drop'], [sender, [mention('all')], 'drop'],
  [sender, [mention(outsider)], 'drop'],
] as const) {
  const { mentionedBot } = parseFeishuMessageEvent({ sender: { sender_id: { open_id: actor } },
    message: { ...message, message_id: 'om_fixture_msg', chat_id: development, chat_type: 'group', mentions: [...mentions] } } as never, botOpenId);
  const admitted = await resolveFeishuGroupSenderActivationIngressAccess({ cfg, accountId: 'lark-internal',
    chatId: development, threadId: 'omt_fixture', allowFrom: [sender], senderOpenId: actor, requireMention, mentionedBot,
    command: { hasControlCommand: true } });
  assert.equal(admitted.ingress.admission === 'dispatch' ? 'dispatch' : 'drop', expected);
}

// A real bot mention alongside all-members passes native mention gating.
// Check text and rich posts through the pinned Lark parser before the dispatch hook.
for (const [message_type, content] of [
  ['text', { text: '@_all @_user_1 Notice' }],
  ['post', { title: '', content: [[{ tag: 'at', user_id: 'all' }, { tag: 'text', text: ' Notice' }]] }],
] as const) {
  const parsed = parseFeishuMessageEvent({ sender: { sender_id: { open_id: sender } },
    message: { message_type, content: JSON.stringify(content), message_id: 'om_notice', chat_id: development,
      chat_type: 'group', mentions: [mention(botOpenId), { key: '@_all', id: { open_id: 'all' }, name: 'All' }] } } as never, botOpenId);
  assert.equal(parsed.mentionedBot, true);
  const ctx = { Provider: 'feishu', Surface: 'feishu', ChatType: 'group', RawBody: parsed.content, WasMentioned: true };
  assert.equal(larkBroadcast({ ctx }, { recordProcessed() {}, markIdle() {},
    dispatcher: { getQueuedCounts: () => ({ final: 0 }) } })?.queuedFinal, false);
}
