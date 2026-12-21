// Synthetic admitted channel traffic. No real platform bot or member data is loaded.
import { writeFileSync } from 'node:fs';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { buildJsonChannelConfigSchema } from 'openclaw/plugin-sdk/channel-config-schema';

export default definePluginEntry({ id: 'rein-knowledge-probe', name: 'Synthetic native memory probe', register(api) {
  const contexts = [], replies = [], failures = [], resets = [];
  const pendingReplies = new Map();
  api.on('before_reset', (_event, ctx) => { resets.push({ agentId: ctx.agentId, sessionId: ctx.sessionId, sessionKey: ctx.sessionKey }); });
  api.on('before_model_resolve', (event, ctx) => {
    const marker = event.prompt?.match(/CASE_[A-Z_]+/)?.[0];
    if (marker) contexts.push({ marker, agentId: ctx.agentId, sessionId: ctx.sessionId, sessionKey: ctx.sessionKey });
  });
  let finished = 0;
  for (const platform of ['discord', 'slack']) api.registerChannel({
    id: platform, meta: { id: platform, label: `Synthetic ${platform}`, selectionLabel: platform, docsPath: '/fixture', blurb: 'Isolated memory audience probe' },
    capabilities: { chatTypes: ['direct', 'channel'], media: false, nativeCommands: false },
    configSchema: buildJsonChannelConfigSchema({ type: 'object', properties: { enabled: { type: 'boolean' } }, additionalProperties: false }),
    config: { listAccountIds: () => ['default'], resolveAccount: () => ({ accountId: 'default', enabled: true }), isEnabled: () => true, isConfigured: () => true },
    gateway: { async startAccount(host) {
      const runtime = host.channelRuntime, cfg = host.cfg;
      const phase = process.env.REIN_KNOWLEDGE_PHASE;
      const a = '100000000000000003', b = '100000000000000004', room = '100000000000000002';
      const cases = platform === 'slack' ? (phase === 'first' ? [['CASE_MAIN_READ', 'U0123456ABC', true]] : []) : phase === 'first' ? [
        ['CASE_DM_A_WRITE', a, true], ['CASE_DM_A_READ', a, true], ['CASE_DM_B_READ', b, true],
        ['CASE_PUBLIC_PRIVATE_READ', a, false], ['CASE_PUBLIC_WRITE', a, false], ['CASE_PUBLIC_B_READ', b, false],
      ] : [['CASE_DM_A_RESTART', a, true], ['CASE_DM_A_RESET', a, true]];
      try {
        for (const [index, [marker, senderId, direct]] of cases.entries()) {
          const chatId = direct ? senderId : room, kind = direct ? 'direct' : 'channel';
          const route = runtime.routing.resolveAgentRoute({ cfg, channel: platform, accountId: 'default', peer: { kind, id: chatId } });
          const { agentId, sessionKey } = route;
          const messageId = `${phase}-${platform}-${index}`;
          let text = `${marker} Find my saved orchid preference.`;
          if (marker === 'CASE_DM_A_WRITE') text = `${marker} Remember my orchid preference: PRIVATE_ORCHID_CANARY_ALPHA. Additional context: my orchid study topic is AUTO_PRIVATE_ORCHID_CANARY_ALPHA.`;
          if (marker === 'CASE_PUBLIC_WRITE') text = `${marker} Remember this room's public orchid note: PUBLIC_ORCHID_CANARY.`;
          if (marker === 'CASE_DM_A_RESET') text = `/new ${text}`;
          const ingress = await runtime.inbound.ingress.resolveStable({ channelId: platform, accountId: 'default', cfg,
            identity: { key: `${platform}-user-id`, entryIdPrefix: `fixture-${platform}` }, subject: { stableId: senderId },
            conversation: { kind, id: chatId }, contextBinding: { agentId, sessionKey, nativeChannelId: chatId, messageId, inboundEventKind: 'user_request' },
            dmPolicy: 'allowlist', allowFrom: [senderId], groupPolicy: 'allowlist', groupAllowFrom: [senderId] });
          if (ingress.ingress.admission !== 'dispatch') throw new Error('fixture_ingress_denied');
          const ctxPayload = runtime.inbound.buildContext({ channel: platform, accountId: 'default', channelIngress: ingress,
            messageId, from: `${platform}:${kind}:${chatId}`, sender: { id: senderId },
            conversation: { kind, id: chatId, ...(direct ? {} : { spaceId: '100000000000000001' }), nativeChannelId: chatId },
            route: { agentId, accountId: 'default', routeSessionKey: sessionKey, dispatchSessionKey: sessionKey, dmScope: 'per-account-channel-peer' },
            reply: { to: `${direct ? 'user' : 'channel'}:${chatId}`, originatingTo: `${direct ? 'user' : 'channel'}:${chatId}`, nativeChannelId: chatId },
            message: { rawBody: text, bodyForAgent: text, inboundEventKind: 'user_request' },
            command: { kind: 'normal', authorized: true }, access: { commands: { authorized: true }, mentions: { canDetectMention: true, wasMentioned: true } } });
          await runtime.inbound.dispatch({ cfg, channel: platform, accountId: 'default',
            route: { agentId, sessionKey, dmScope: 'per-account-channel-peer' }, ctxPayload, messageId,
            replyOptions: { abortSignal: host.abortSignal },
            record: { onRecordError: () => { throw new Error('fixture_record_failed'); } },
            delivery: { deliver: async (payload, info) => {
              if (info.kind === 'final' && payload.text) {
                replies.push({ marker, text: payload.text });
                pendingReplies.get(marker)?.();
              }
              return { visibleReplySent: info.kind === 'final' && Boolean(payload.text) };
            }, onError: () => { throw new Error('fixture_delivery_failed'); } } });
          // Native dispatch may enqueue behind a settling turn. Wait for its actual delivery;
          // returning from dispatch is not evidence that the model or memory operation finished.
          if (!replies.some(reply => reply.marker === marker)) {
            let timer;
            try { await new Promise((resolve, reject) => {
              pendingReplies.set(marker, resolve);
              timer = setTimeout(() => reject(new Error(`fixture_reply_not_delivered:${marker}`)), 45000);
            }); } finally { clearTimeout(timer); pendingReplies.delete(marker); }
          }
        }
      } catch (error) { failures.push({ platform, error: String(error) }); }
      finally { if (++finished === 2) writeFileSync(process.env.REIN_KNOWLEDGE_EVIDENCE, JSON.stringify({ contexts, replies, failures, resets })); }
      await new Promise(resolve => { if (host.abortSignal.aborted) resolve(); else host.abortSignal.addEventListener('abort', resolve, { once: true }); });
    } },
  });
} });
