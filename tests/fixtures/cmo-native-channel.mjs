// Synthetic transport for the pinned gateway. Inbound attribution and session spawning are native.
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const path = process.env.CMO_NATIVE_EVIDENCE;
const evidence = { receipts: [], replies: [] };

function save() {
  writeFileSync(path + '.next', JSON.stringify(evidence));
  renameSync(path + '.next', path);
}

export default {
  id: 'cmo-native-channel',
  name: 'Synthetic CMO Slack ingress',
  register(api) {
    api.on('after_tool_call', event => {
      if (event.toolName !== 'sessions_spawn') return;
      const receipt = event.result?.details;
      if (receipt?.status === 'accepted') {
        evidence.receipts.push({ runId: receipt.runId, childSessionKey: receipt.childSessionKey });
        save();
      }
    });
    api.registerChannel({
      id: 'slack',
      meta: {
        id: 'slack', label: 'Synthetic Slack', selectionLabel: 'Synthetic Slack',
        docsPath: '/channels/slack', blurb: 'Synthetic CMO gateway ingress.',
      },
      capabilities: { chatTypes: ['channel'], media: false, nativeCommands: false },
      config: {
        listAccountIds: () => ['default'],
        resolveAccount: () => ({ accountId: 'default', enabled: true }),
        isEnabled: () => true,
        isConfigured: () => true,
      },
      outbound: {
        deliveryMode: 'direct',
        async sendText({ text }) {
          evidence.replies.push(text);
          save();
          return { channel: 'slack', messageId: `fixture-${evidence.replies.length}` };
        },
      },
      gateway: {
        async startAccount(ctx) {
          try {
            while (!existsSync(process.env.CMO_NATIVE_START) && !ctx.abortSignal.aborted) await delay(50);
            if (ctx.abortSignal.aborted) return;
            const runtime = ctx.channelRuntime;
            for (const [sender, text, threadId] of [
              ['UNOTOWNER', 'CMO_FIXTURE_UNTRUSTED', '1000.001'],
              ['UFIXTURE1', 'CMO_FIXTURE_PARENT', '1000.002'],
            ]) {
              const accountId = 'default';
              const nativeChannelId = 'CFIXTURE1';
              const agentId = 'main';
              const messageId = 'fixture-' + threadId;
              const sessionKey = `agent:main:slack:channel:cfixture1:thread:${threadId}`;
              const route = { agentId, accountId, routeSessionKey: sessionKey, dispatchSessionKey: sessionKey };
              const channelIngress = await runtime.inbound.ingress.resolveStable({
                channelId: 'slack', accountId, cfg: ctx.cfg,
                identity: { key: 'cmo-fixture-user', entryIdPrefix: 'cmo-fixture' }, subject: { stableId: sender },
                conversation: { kind: 'channel', id: nativeChannelId },
                contextBinding: { agentId, sessionKey, nativeChannelId, messageId, inboundEventKind: 'user_request' },
                dmPolicy: 'disabled', groupPolicy: 'allowlist', groupAllowFrom: [sender],
              });
              const payload = runtime.inbound.buildContext({
                channel: 'slack', accountId, channelIngress, messageId, timestamp: Date.now(),
                from: `slack:channel:${nativeChannelId}`, sender: { id: sender }, route,
                conversation: { kind: 'channel', id: nativeChannelId, nativeChannelId, spaceId: 'TFIXTURE1' },
                reply: { to: `channel:${nativeChannelId}`, originatingTo: `channel:${nativeChannelId}`,
                  nativeChannelId, messageThreadId: threadId },
                message: { rawBody: text, bodyForAgent: text, inboundEventKind: 'user_request' },
                command: { kind: 'normal', authorized: false },
                access: { commands: { authorized: false }, mentions: { canDetectMention: true, wasMentioned: true } },
              });
              await runtime.inbound.dispatch({
                cfg: ctx.cfg, channel: 'slack', accountId, route: { agentId, sessionKey }, ctxPayload: payload, messageId,
                replyOptions: { abortSignal: ctx.abortSignal },
                delivery: {
                  async deliver(reply) {
                    if (reply.text) { evidence.replies.push(reply.text); save(); }
                    return { visibleReplySent: Boolean(reply.text) };
                  },
                  onError: error => { throw error; },
                },
              });
            }
            evidence.inputDelivered = true;
            save();
            while (!ctx.abortSignal.aborted) await delay(250);
          } catch (error) {
            evidence.error = String(error);
            save();
          }
        },
      },
    });
  },
};
