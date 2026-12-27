// Isolated transport, real Slack dispatcher, approval IDs and native SQLite binding store.
// Only the test harness imports channel implementation and dispatch internals.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createPluginRecord, createPluginRegistry, createPluginRuntimeMock, createTestRegistry,
  disposePluginRegistryInstances, initializeGlobalHookRunner, resetPluginRuntimeStateForTest,
  setActivePluginRegistry } from '../../vendor/openclaw/src/plugin-sdk/plugin-test-runtime.js';
import { getSessionBindingService, parsePluginBindingApprovalCustomId,
  resolvePluginConversationBindingApproval } from '../../vendor/openclaw/src/plugin-sdk/conversation-runtime.js';
import { resolveRuntimeConversationBindingRouteAsync } from '../../vendor/openclaw/src/plugin-sdk/conversation-binding-runtime.js';
import { buildChannelInboundEventContext, toInboundMediaFactsWithMetadata } from '../../vendor/openclaw/src/plugin-sdk/channel-inbound.js';
import { createOpenClawTestState } from '../../vendor/openclaw/src/test-utils/openclaw-test-state.js';
import { withPluginRuntimeRegistryScope } from '../../vendor/openclaw/src/plugins/runtime/gateway-request-scope.js';
import { withFullRuntimeReplyConfig } from '../../vendor/openclaw/src/auto-reply/reply/get-reply-fast-path.js';
import { dispatchReplyFromConfig } from '../../vendor/openclaw/src/auto-reply/reply/dispatch-from-config.js';
import { createReplyDispatcher } from '../../vendor/openclaw/src/auto-reply/reply/reply-dispatcher.js';
import { slackPlugin } from '../../vendor/openclaw/extensions/slack/src/channel.js';
import { registerSlackInstallationState } from '../../vendor/openclaw/extensions/slack/src/installation-identity-state.js';
import { dispatchSlackPluginInteractiveHandler } from '../../vendor/openclaw/extensions/slack/src/interactive-dispatch.js';
import { buildSlackInteractiveBlocks } from '../../vendor/openclaw/extensions/slack/src/blocks-render.js';
import { acceptsControl, receipt } from './slack-attachment-receipt.mjs';

const state = await createOpenClawTestState({ label: 'slack-receipt', env: { OPENCLAW_TEST_FAST: '0' } });
const registry = createPluginRegistry({ logger: { info() {}, warn() {}, error() {}, debug() {} },
  runtime: createPluginRuntimeMock(), activateGlobalSideEffects: false });
const team = 'TFIXTURE1';
const scope = { plugin: 'attachment-receipt', account: 'default', room: 'CFIXTURE1', owner: 'UOWNER01',
  thread: '1000.000001', card: '1000.000002', source: '1000.000005', file: state.path('sample.txt'),
  sample: Buffer.from('Synthetic attachment'), enabled: true, fresh: true, private: true,
  start: 100, end: 60100, bindingId: '' };
const installation = registerSlackInstallationState(scope.account, 'workspace', team);
try {
  const cfg = withFullRuntimeReplyConfig({ channels: { slack: { botToken: 'xoxb-synthetic' } },
    agents: { defaults: { workspace: state.workspaceDir, skipBootstrap: true } },
    plugins: { enabled: true, allow: [scope.plugin, 'slack'] } });
  await state.writeConfig(cfg);
  await writeFile(scope.file, scope.sample);
  const record = createPluginRecord({ id: scope.plugin, rootDir: state.path(scope.plugin),
    source: state.path(scope.plugin + '/index.ts'), origin: 'config', status: 'loaded' });
  const api = registry.createApi(record, { config: cfg });
  registry.registry.plugins.push(record);
  const channels = createTestRegistry([{ pluginId: 'slack', plugin: slackPlugin, source: 'test' }]);
  registry.registry.channels.push(...channels.channels);
  const thread = { channel: 'slack', accountId: scope.account, conversationId: scope.thread,
    parentConversationId: scope.room };
  const lookup = (ref = thread) => getSessionBindingService().resolveByConversationAsync(ref);
  const steps: string[] = [];
  let now = scope.start;
  let pending;
  api.registerInteractiveHandler({ channel: 'slack', namespace: scope.plugin, handler: async ctx => {
    if (!acceptsControl(scope, ctx, now)) return { handled: true };
    if (ctx.interaction.payload === 'request') {
      assert.equal(await ctx.getCurrentConversationBinding(), null);
      pending = await ctx.requestConversationBinding({ summary: 'Receive a synthetic text attachment' });
    } else if (ctx.interaction.payload === 'detach') {
      const current = await ctx.getCurrentConversationBinding();
      assert.ok(current && current.bindingId === scope.bindingId);
      assert.equal((await ctx.detachConversationBinding()).removed, true);
    }
    return { handled: true };
  } });
  api.on('inbound_claim', async (event, ctx) => {
    steps.push('owner');
    return receipt(scope, ctx.pluginBinding, event, now);
  });
  api.on('reply_dispatch', () => {
    steps.push('dispatch');
    return { handled: true, queuedFinal: false, counts: { tool: 0, block: 0, final: 0 } };
  }, { eligibleDispatchKinds: ['agent', 'acp'] });
  setActivePluginRegistry(registry.registry);
  initializeGlobalHookRunner(registry.registry);

  let sequence = 0;
  async function click(action: string, threadId: string | undefined, senderId = scope.owner) {
    const interactionId = 'callback-' + ++sequence;
    const result = await dispatchSlackPluginInteractiveHandler({
      data: scope.plugin + ':' + action, interactionId, channelType: 'group',
      ctx: { accountId: scope.account, interactionId, conversationId: scope.room, threadId,
        senderId, auth: { isAuthorizedSender: true }, interaction: { kind: 'button',
          actionId: 'openclaw:callback_button:1:1', messageTs: scope.card, threadTs: threadId } },
      respond: { acknowledge: async () => {}, reply: assert.fail, followUp: assert.fail, editMessage: assert.fail },
    });
    assert.ok(result.matched && result.handled);
  }
  async function request() {
    pending = undefined;
    await click('request', scope.thread);
    assert.equal(pending?.status, 'pending', 'no prior approval or automatic binding');
    const buttons = pending.reply.interactive.blocks[0].buttons.filter(button => {
      const action = parsePluginBindingApprovalCustomId(button.value);
      return action?.decision === 'allow-once' || action?.decision === 'deny';
    });
    const blocks = buildSlackInteractiveBlocks({ blocks: [{ type: 'buttons', buttons }] });
    const actions = blocks.flatMap(block => block.type === 'actions' ? block.elements : [])
      .map(button => {
        assert.match(button.action_id, /^openclaw:reply_button/);
        const action = parsePluginBindingApprovalCustomId(button.value);
        assert.equal(action?.approvalId, pending.approvalId);
        return action;
      });
    assert.deepEqual(actions.map(a => a.decision), ['allow-once', 'deny']);
    return actions;
  }
  async function dispatch(messageId: string, mediaMessageId?: string) {
    steps.length = 0;
    const { route } = await resolveRuntimeConversationBindingRouteAsync({ conversation: thread,
      route: { channel: 'slack', accountId: scope.account, agentId: 'main',
        sessionKey: 'agent:main:slack:channel:cfixture1', mainSessionKey: 'agent:main:main',
        lastRoutePolicy: 'session', matchedBy: 'default' } });
    const ctx = buildChannelInboundEventContext({ channel: 'slack', accountId: scope.account,
      messageId, from: 'slack:channel:' + scope.room, sender: { id: scope.owner },
      conversation: { kind: 'channel', id: scope.room, nativeChannelId: scope.room,
        spaceId: team, threadId: scope.thread },
      route: { ...route, routeSessionKey: route.sessionKey, dispatchSessionKey: route.sessionKey },
      reply: { to: 'channel:' + scope.room, nativeChannelId: scope.room, messageThreadId: scope.thread },
      message: { rawBody: 'Please confirm receipt.' },
      media: await toInboundMediaFactsWithMetadata([{ path: scope.file, contentType: 'text/plain',
        messageId: mediaMessageId }]),
      access: { mentions: { canDetectMention: true, wasMentioned: true, requireMention: true } } });
    const replies: string[] = [];
    const dispatcher = createReplyDispatcher({ deliver: async payload => { replies.push(payload.text); } });
    await withPluginRuntimeRegistryScope(registry.registry, () => dispatchReplyFromConfig({
      ctx, cfg, dispatcher, replyResolver: async () => { steps.push('worker'); return undefined; } }));
    dispatcher.markComplete();
    await dispatcher.waitForIdle();
    return { steps: [...steps], replies };
  }

  const ordinary = { steps: ['dispatch'], replies: [] };
  assert.equal(await lookup(), null);
  assert.deepEqual(await dispatch('1000.000003'), ordinary);
  now = scope.end;
  await click('request', scope.thread);
  now = scope.start + 1;
  await click('request', undefined);
  await click('request', '1000.000009');
  await click('request', scope.thread, 'UOTHER01');
  assert.equal(pending, undefined);
  const [, deny] = await request();
  const decide = (action, senderId = scope.owner) => resolvePluginConversationBindingApproval({ ...action, senderId });
  assert.equal((await decide(deny)).status, 'denied');
  assert.equal(await lookup(), null);
  const [allow] = await request();
  assert.equal((await decide(allow, 'UOTHER01')).status, 'expired');
  assert.equal(await lookup(), null);
  const approved = await decide(allow);
  assert.equal(approved.status, 'approved');
  scope.bindingId = approved.binding.bindingId;
  assert.equal((await lookup())?.bindingId, scope.bindingId);
  assert.equal(await lookup({ ...thread, conversationId: '1000.000009' }), null);
  assert.equal(await lookup({ channel: 'slack', accountId: scope.account, conversationId: scope.room }), null);
  assert.equal((await decide(allow)).status, 'expired');
  scope.source = '1000.000004';
  assert.deepEqual(await dispatch(scope.source), { steps: ['owner'], replies: [] });
  // Positive control supplies per-file provenance explicitly. Slack may omit this fact.
  scope.source = '1000.000005';
  assert.deepEqual(await dispatch(scope.source, scope.source),
    { steps: ['owner'], replies: ['Received the test attachment.'] });
  await click('detach', scope.thread);
  assert.equal(await lookup(), null);
  assert.deepEqual(await dispatch('1000.000006'), ordinary);
  const [, cancel] = await request();
  assert.equal((await decide(cancel)).status, 'denied', 'Allow once did not persist a grant');
  console.log('PASS: Slack thread approval, claim and detach');
} finally {
  installation.release();
  await disposePluginRegistryInstances(registry.registry);
  resetPluginRuntimeStateForTest();
  await state.cleanup();
}
