// Test-only native-shaped Discord ingress for the subscription router probe.
// No Discord SDK, bot token, socket or remote account. Routing uses the host's
// native Discord route resolver, so the session key is the native guild-channel
// key (shared by every sender in the room), exactly as production Discord uses.
import { writeFileSync } from 'node:fs';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { buildJsonChannelConfigSchema } from 'openclaw/plugin-sdk/channel-config-schema';
import { applyModelOverrideToSessionEntry } from 'openclaw/plugin-sdk/model-session-runtime';
import { resolveActiveEmbeddedRunSessionId } from 'openclaw/plugin-sdk/agent-harness-runtime';

const guildId = '100000000000000001';
const channelId = '100000000000000002';
const senderId = '100000000000000003';
const nativeGuildKey = `agent:main:discord:channel:${channelId}`;

export default definePluginEntry({
  id: 'native-discord-router-probe', name: 'Synthetic native Discord router probe',
  register(api) {
    api.registerTool({ contextVersion: 2, create(ctx) {
      return { name: 'rein_probe_echo', label: 'Synthetic context echo',
        description: 'Return synthetic probe text and verify the host-supplied requester context.',
        parameters: { type: 'object', properties: { marker: { type: 'string' } }, required: ['marker'], additionalProperties: false },
        async execute(_id, args) {
          ctx.assertInvocationCurrent();
          if (ctx.messageChannel !== 'discord' || ctx.nativeChannelId !== channelId || ctx.agentAccountId !== 'default' ||
              ctx.requesterSenderId !== senderId || ctx.sessionKey !== nativeGuildKey) throw new Error('discord_probe_tool_identity_invalid');
          const details = { marker: args.marker, senderId: ctx.requesterSenderId, channel: ctx.messageChannel,
            channelId: ctx.nativeChannelId, sessionKey: ctx.sessionKey };
          return { content: [{ type: 'text', text: JSON.stringify(details) }], details };
        } };
    } }, { names: ['rein_probe_echo'] });
    api.registerChannel({
      id: 'discord', meta: { id: 'discord', label: 'Synthetic Discord', selectionLabel: 'Synthetic Discord',
        docsPath: '/channels/discord', blurb: 'Local subscription routing test' },
      capabilities: { chatTypes: ['channel'], media: false, nativeCommands: false },
      configSchema: buildJsonChannelConfigSchema({ type: 'object', properties: { enabled: { type: 'boolean' } }, additionalProperties: false }),
      config: {
        listAccountIds: cfg => cfg.channels?.discord?.enabled === true ? ['default'] : [],
        resolveAccount: () => ({ accountId: 'default', enabled: true }),
        isEnabled: account => account.enabled, isConfigured: () => true,
      },
      gateway: { async startAccount(ctx) {
        if (!ctx.channelRuntime) throw new Error('discord_probe_host_runtime_required');
        const runtime = ctx.channelRuntime;
        const cfg = ctx.cfg;
        const sessionStore = api.runtime.agent.session;
        const sent = [];
        const selections = [];
        const commands = [
          'CASE_AUTO What is a semaphore?',
          '/model claude', 'CASE_CLAUDE Summarize this resource.',
          '/model openai', 'CASE_OPENAI Explain a transaction.',
          '/model bailian', 'CASE_BAILIAN Implement this function.',
          '/model google', 'CASE_GOOGLE What is a queue?',
          '/model auto', 'CASE_CODE Implement a concurrent queue.',
          'CASE_AUTH_FALLBACK Summarize a resource after upstream sign-in expiry.',
          'CASE_FALLBACK What is a mutex?',
        ];
        if (!process.env.REIN_ROUTER_ACTUAL_MAGPIE) commands.push('CASE_GATEWAY_KEY What is a lock?');
        try {
          for (const [index, text] of commands.entries()) {
            const route = runtime.routing.resolveAgentRoute({ cfg, channel: 'discord', accountId: 'default',
              peer: { kind: 'channel', id: channelId } });
            if (route.agentId !== 'main' || route.sessionKey !== nativeGuildKey) throw new Error('discord_probe_native_route_mismatch');
            const { agentId, sessionKey } = route;
            const messageId = String(100000000000000010n + BigInt(index));
            const ingress = await runtime.inbound.ingress.resolveStable({ channelId: 'discord', accountId: 'default', cfg,
              identity: { key: 'discord-user-id', entryIdPrefix: 'native-discord-probe-user' },
              subject: { stableId: senderId }, conversation: { kind: 'channel', id: channelId },
              contextBinding: { agentId, sessionKey, nativeChannelId: channelId, messageId, inboundEventKind: 'user_request' },
              dmPolicy: 'disabled', allowFrom: [], groupPolicy: 'allowlist', groupAllowFrom: [senderId] });
            if (ingress.ingress.admission !== 'dispatch') throw new Error('discord_probe_ingress_denied');
            const selection = /^\/model ([a-z]+)$/.exec(text)?.[1];
            if (selection) {
              // Native /model persists provider/model on the routed session entry. Use
              // the same public host API; no slash-command authorization is faked.
              const storePath = sessionStore.resolveStorePath(cfg.session?.store, { agentId });
              await sessionStore.runWithWorkAdmission({ storePath, sessionKey, signal: ctx.abortSignal }, async signal => {
                const scope = { agentId, sessionKey, storePath, readConsistency: 'latest' };
                const entry = sessionStore.getSessionEntry(scope);
                if (!entry) throw new Error('discord_probe_manual_session_missing');
                await sessionStore.patchSessionEntry({ ...scope,
                  assertCommitAllowed: () => signal.throwIfAborted(),
                  update(current) {
                    signal.throwIfAborted();
                    if (current.sessionId !== entry.sessionId) throw new Error('discord_probe_manual_session_changed');
                    const selected = { ...current };
                    applyModelOverrideToSessionEntry({ entry: selected, selection: { provider: 'rein-magpie', model: selection },
                      selectionSource: selection === 'auto' ? 'auto' : 'user' });
                    return Object.fromEntries([...new Set([...Object.keys(current), ...Object.keys(selected)])]
                      .filter(field => !Object.is(current[field], selected[field])).map(field => [field, selected[field]]));
                  },
                });
              });
              const stored = sessionStore.getSessionEntry({ agentId, sessionKey, storePath, readConsistency: 'latest' });
              if (stored?.providerOverride !== 'rein-magpie' || stored.modelOverride !== selection) throw new Error('discord_probe_selection_not_persisted');
              selections.push({ selection, sessionKey });
              continue;
            }
            const target = `channel:${channelId}`;
            const ctxPayload = runtime.inbound.buildContext({ channel: 'discord', accountId: 'default', channelIngress: ingress,
              messageId, timestamp: Date.now(), from: `discord:channel:${channelId}`, sender: { id: senderId },
              conversation: { kind: 'channel', id: channelId, spaceId: guildId, nativeChannelId: channelId },
              route: { agentId, accountId: 'default', routeSessionKey: sessionKey, dispatchSessionKey: sessionKey },
              reply: { to: target, originatingTo: target, nativeChannelId: channelId },
              message: { rawBody: text, bodyForAgent: text, inboundEventKind: 'user_request' },
              command: { kind: 'normal', authorized: false },
              access: { commands: { authorized: false }, mentions: { canDetectMention: true, wasMentioned: true } } });
            await runtime.inbound.dispatch({ cfg, channel: 'discord', accountId: 'default',
              route: { agentId, sessionKey }, ctxPayload, messageId, toolsAllow: ['rein_probe_echo'],
              record: { onRecordError: () => { throw new Error('discord_probe_session_record_failed'); } },
              replyOptions: { abortSignal: ctx.abortSignal }, delivery: {
                deliver: async (payload, info) => {
                  if (info.kind !== 'final' || !payload.text) return { visibleReplySent: false };
                  sent.push([channelId, payload.text, messageId]);
                  return { visibleReplySent: true };
                },
                onError: () => { throw new Error('discord_probe_delivery_failed'); },
              } });
            // OpenClaw 2026.11 keeps a run alive for its plan-completion follow-up; a message that
            // arrives meanwhile is queued as a follow-up and settles after dispatch returns. Wait
            // for this case's delivered reply so the next case never races the previous run.
            const marker = /^CASE_[A-Z_]+/.exec(text)?.[0];
            // CASE_GATEWAY_KEY never replies OK; for it, waiting for the run to end is enough.
            if (marker) {
              const until = Date.now() + 45_000;
              while (((marker !== 'CASE_GATEWAY_KEY' && !sent.some(entry => String(entry[1]).includes(`OK ${marker}`))) ||
                  resolveActiveEmbeddedRunSessionId(sessionKey)) && Date.now() < until && !ctx.abortSignal.aborted)
                await new Promise(resolve => setTimeout(resolve, 100));
            }
          }
          writeFileSync(process.env.REIN_ROUTER_EVIDENCE_PATH, JSON.stringify({ sent, selections, sessionKey: nativeGuildKey }));
        } catch (error) {
          writeFileSync(process.env.REIN_ROUTER_EVIDENCE_PATH, JSON.stringify({ error: String(error), sent, selections }));
        }
        await new Promise(resolve => {
          if (ctx.abortSignal.aborted) resolve(); else ctx.abortSignal.addEventListener('abort', resolve, { once: true });
        });
      } },
    });
  },
});
