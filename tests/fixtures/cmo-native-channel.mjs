// Synthetic transport for the pinned gateway. Inbound attribution and session spawning are native.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { registerSandboxBackend } from 'openclaw/plugin-sdk/sandbox';

const path = process.env.CMO_NATIVE_EVIDENCE;
const evidence = { receipts: [], queueReads: [], replies: [], sandboxSessions: [], sandboxFailures: [] };

function save() {
  writeFileSync(path + '.next', JSON.stringify(evidence));
  renameSync(path + '.next', path);
}

export default {
  id: 'cmo-native-channel',
  name: 'Synthetic CMO Slack ingress',
  register(api) {
    // Exercise native sandbox admission and tool filtering without running a container or shell.
    const neverExecute = async () => { throw new Error('Synthetic CMO sandbox cannot execute commands.'); };
    const removeSandbox = registerSandboxBackend('docker', async ({ sessionKey, workspaceDir }) => {
      if (sessionKey.startsWith('agent:cmo-nori:subagent:') && existsSync(process.env.CMO_NATIVE_NO_SANDBOX)) {
        evidence.sandboxFailures.push(sessionKey);
        save();
        throw new Error('Expected synthetic CMO sandbox provisioning failure.');
      }
      evidence.sandboxSessions.push(sessionKey);
      save();
      const resolvePath = ({ filePath }) => {
        const containerPath = posix.resolve('/workspace', filePath);
        return { containerPath, relativePath: posix.relative('/workspace', containerPath) };
      };
      const readFileWithSource = async request => {
        const { containerPath, relativePath } = resolvePath(request);
        if (![
          'skills/cmo-editorial/SKILL.md',
          'skills/cmo-editorial/references/native-probe.md',
          'skills/nori-web-search/SKILL.md',
        ].includes(relativePath)) {
          throw new Error('Unexpected synthetic read.');
        }
        return { data: readFileSync(join(workspaceDir, relativePath)), canonicalPath: containerPath,
          workspaceRelativePath: relativePath };
      };
      return {
        createFsBridge: () => ({
          resolvePath, readFileWithSource,
          readFile: async req => (await readFileWithSource(req)).data,
          stat: async req => ({ type: 'file', size: (await readFileWithSource(req)).data.length, mtimeMs: 0 }),
        }),
        id: 'docker', runtimeId: `cmo-fixture-${sessionKey.replace(/[^a-z0-9-]/gi, '-')}`,
        runtimeLabel: 'Synthetic CMO sandbox', workdir: '/workspace',
        buildExecSpec: neverExecute, runShellCommand: neverExecute,
      };
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://slack.com/api/')) return originalFetch(url, options);
      const method = new URL(url).pathname.split('/').at(-1);
      if (options.headers.authorization !== 'Bearer xoxb-cmo-fixture') throw new Error('Unexpected fixture token');
      if (method === 'auth.test') {
        return Response.json({ ok: true, team_id: 'TFIXTURE1', user_id: 'UFIXBOT01', bot_id: 'BFIXBOT01' });
      }
      if (options.body.get('channel') !== 'CFIXTURE1') throw new Error('Unexpected fixture Slack channel');
      if (method === 'conversations.info') return Response.json({
        ok: true, channel: { id: 'CFIXTURE1', context_team_id: 'TFIXTURE1', is_private: true,
          is_member: true, is_archived: false, is_im: false, is_mpim: false },
      });
      if (method === 'conversations.members') return Response.json({ ok: true, members: ['UMEMBER01', 'UFIXTURE1'] });
      throw new Error('Unexpected fixture Slack method: ' + method);
    };
    api.lifecycle.onDispose(() => {
      removeSandbox();
      globalThis.fetch = originalFetch;
    });
    api.on('after_tool_call', (event, ctx) => {
      if (event.toolName === 'rein_cmo_supervise' && event.params?.action === 'status') {
        evidence.queueReads.push({ sessionKey: ctx.sessionKey, section: event.params.section });
        save();
      }
      if (!['sessions_spawn', 'rein_cmo_delegate'].includes(event.toolName)) return;
      const receipt = event.result?.details;
      if (receipt?.status === 'completed') {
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
      groups: {
        resolveToolPolicy({ cfg, groupId }) {
          const channels = cfg.channels.slack.channels;
          return channels[String(groupId).toUpperCase()]?.tools ?? channels['*']?.tools;
        },
      },
      outbound: {
        deliveryMode: 'direct',
        async sendText({ text, threadId }) {
          evidence.replies.push({ text, threadId });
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
            for (const [sender, instruction, threadId, childMessageId] of [
              ['UNOTOWNER', 'CMO_FIXTURE_UNTRUSTED', '1000.001'],
              ['UMEMBER01', 'CMO_FIXTURE_FORBIDDEN_TARGET', '1000.002'],
              ['UMEMBER01', '<@UFIXTUREBOT> 帮我把这周 iMessage 修复写成一条给开发者看的推 *Sent using* <@UFIXTUREAPP|ChatGPT>', '1000.003'],
              ['UMEMBER01', '<@UFIXTUREBOT> 这周的 Weekly update 发出去了吗？', '1000.011'],
              ['UMEMBER01', '现在有哪些稿子等我看？', '1000.007'],
              ['UMEMBER01', 'CMO_FIXTURE_SUPERVISOR', '1000.004'],
              ['UMEMBER01', 'CMO_FIXTURE_PAUSED_REQUEST', '1000.005'],
              ['UMEMBER01', 'CMO_FIXTURE_NO_SANDBOX', '1000.006'],
              ['UMEMBER01', '请把本周修复写成一条动态，再写一份个人简介', '1000.010'],
              ['UMEMBER01', 'CMO_FIXTURE_PLATFORM 请写一条小红书笔记', '1000.008'],
            ]) {
              let text = instruction;
              if (instruction === '请把本周修复写成一条动态，再写一份个人简介') {
                while (!existsSync(process.env.CMO_NATIVE_PLATFORM) && !ctx.abortSignal.aborted) await delay(50);
                if (ctx.abortSignal.aborted) return;
              }
              if (text === 'CMO_FIXTURE_SUPERVISOR') {
                while (!existsSync(process.env.CMO_NATIVE_SUPERVISE) && !ctx.abortSignal.aborted) await delay(50);
                if (ctx.abortSignal.aborted) return;
              }
              if (text === 'CMO_FIXTURE_NO_SANDBOX') {
                while (!existsSync(process.env.CMO_NATIVE_NO_SANDBOX) && !ctx.abortSignal.aborted) await delay(50);
                if (ctx.abortSignal.aborted) return;
              }
              const accountId = 'default';
              const nativeChannelId = 'CFIXTURE1';
              const agentId = 'main';
              const messageId = childMessageId ?? threadId;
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
                message: { rawBody: text, bodyForAgent: text, commandBody: text, inboundEventKind: 'user_request' },
                command: { kind: 'normal', authorized: false },
                access: { commands: { authorized: false }, mentions: { canDetectMention: true, wasMentioned: true } },
              });
              await runtime.inbound.dispatch({
                cfg: ctx.cfg, channel: 'slack', accountId, route: { agentId, sessionKey }, ctxPayload: payload, messageId,
                replyOptions: { abortSignal: ctx.abortSignal },
                delivery: {
                  async deliver(reply) {
                    if (reply.text) { evidence.replies.push({ text: reply.text, threadId }); save(); }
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
