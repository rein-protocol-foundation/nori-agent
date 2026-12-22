import { enabledDevelopmentChannels } from '@rein-protocol/slack-trust/host-config';
import { parseTrustedSlackChannels } from '@rein-protocol/slack-trust/channel-scope';
import { createSlackDevelopmentAuthorizer } from '@rein-protocol/slack-trust/slack-development';
import { createHostGuard, credentialBlockReason, unwrapDispatch } from './guard.mjs';

const localTools = new Set(['exec', 'process', 'terminal', 'bash', 'read', 'ls', 'write', 'edit', 'apply_patch']);

// The synchronous guard remains the baseline for offline audits and unattended work.
// Only a credential refusal for a local operation can invoke the additional live grant.
export function createDevelopmentAccess(config, host, options = {}) {
  const baseline = createHostGuard(config);
  const exempt = new Set((config.readProtection?.exemptSessionKeys ?? []).map(key => key.trim().toLowerCase()));
  const developmentChannels = parseTrustedSlackChannels(enabledDevelopmentChannels(host), {
    field: 'developmentChannels', maxLength: 512, invalid: () => { throw Error('invalid development channel'); },
  }).filter(entry => exempt.has('agent:main:slack:channel:' + entry.channelId.toLowerCase()))
    .map(entry => ({ ...entry, agentId: 'main' }));
  const authorize = createSlackDevelopmentAuthorizer({ ...options, config: { developmentChannels } });
  return async (event, ctx) => {
    const result = baseline(event, ctx);
    if (result?.blockReason !== credentialBlockReason || !localTools.has(unwrapDispatch(event)?.toolName)) return result;
    const { requester, sessionKey, agentId, trigger, runId, abortSignal } = ctx ?? {};
    if (agentId !== 'main' || trigger !== 'user' || requester?.channel !== 'slack' || abortSignal?.aborted) return result;
    const channel = /^agent:main:slack:channel:([cg][a-z0-9]{5,31})(?::thread:\d+\.\d+)?$/.exec(sessionKey ?? '');
    if (!channel) return result;
    const admitted = await authorize({ agentId, sessionKey, runId, trigger, channel: 'slack',
      chatId: channel[1].toUpperCase(), accountId: requester.accountId, senderId: requester.senderId });
    if (!admitted || abortSignal?.aborted) return { block: true,
      blockReason: 'Cannot verify current private Slack development membership for this credential operation.' };
  };
}
