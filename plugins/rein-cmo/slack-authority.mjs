import { parseTrustedSlackChannels } from '@rein-protocol/slack-trust/channel-scope';
import { createSlackDevelopmentAuthorizer, developmentChannelFor } from '@rein-protocol/slack-trust/slack-development';
import { normalizeQueuedSlackChat } from '@rein-protocol/slack-trust/slack-queued-turn';

export function parseMemberChannels(value, invalid) {
  const channels = parseTrustedSlackChannels(value, {
    field: 'slackMemberChannels', maxLength: 16, allowMain: true, invalid,
  });
  const keys = channels.map(({ accountId, channelId }) => `${accountId}/${channelId}`);
  if (new Set(keys).size !== keys.length) invalid('slackMemberChannels');
  return channels;
}

export function slackScope(channels, source) {
  const match = developmentChannelFor({ developmentChannels: channels }, source);
  const workspaceId = source?.channelContext?.chat?.workspaceId ?? source?.channelContext?.chat?.teamId;
  return match && (workspaceId === undefined || workspaceId === match.workspaceId) ? match : undefined;
}

export function normalizeSlackSource(channels, ctx) {
  return normalizeQueuedSlackChat(ctx, channels.map(scope => scope.channelId));
}

export function sameSlackConversation(scope, sessionKey, id) {
  if (id === scope.channelId || id === `channel:${scope.channelId}`) return true;
  const channel = scope.channelId.toLowerCase();
  const base = `agent:${scope.agentId}:slack:channel:${channel}`;
  if (sessionKey === base) return id === channel;
  const prefix = base + ':thread:';
  if (!sessionKey.startsWith(prefix)) return false;
  const thread = sessionKey.slice(prefix.length);
  return /^\d+\.\d+$/.test(thread) && (id === channel || id === `${channel}:thread:${thread}`);
}

export function makeSlackAuthorization(options) {
  return async (scope, source) => await createSlackDevelopmentAuthorizer({
    ...options, config: { developmentChannels: [scope] },
  })(source);
}
