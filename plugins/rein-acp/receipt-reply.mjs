import { recordedReceiptImage } from './self-status.mjs';

// Pending references identify a recorded original. Image paths never enter the model transcript.
export function createReceiptReplies({ config, liveConfig, authorize, clock = Date.now }) {
  const pending = new Map();
  const channel = config.selfStatus?.receiptReplyChannelId;
  const threadPrefix = channel && `agent:${config.channel.agentId}:slack:channel:${channel.toLowerCase()}:thread:`;
  return {
    prepare(source, messageId, fact) {
      if (!channel || !config.additionalChannelIds?.includes(channel) || source.chatId !== channel ||
          source.accountId !== config.channel.accountId || !source.sessionKey?.startsWith(threadPrefix) ||
          !/^\d+\.\d+$/.test(source.sessionKey.slice(threadPrefix.length)) || !/^\d+\.\d+$/.test(messageId) || !fact) return false;
      const now = clock();
      for (const [id, p] of pending) if (now - p.at >= 3_600_000) pending.delete(id);
      if (pending.size >= 256 && !pending.has(source.runId)) return false;
      pending.set(source.runId, { source, messageId, fact, at: now });
      return true;
    },
    async sending(event, ctx) {
      if (ctx.channelId !== 'slack' || event.kind !== 'final' || event.payload?.isError ||
          !event.payload?.text?.trim() || event.payload.text.trim() === 'NO_REPLY') return;
      const id = event.runId ?? ctx.runId;
      const p = id ? pending.get(id) : [...pending.values()].find(p => p.messageId === ctx.messageId && p.source.sessionKey === ctx.sessionKey);
      if (!p || clock() - p.at >= 3_600_000 || p.source.sessionKey !== ctx.sessionKey ||
          ctx.accountId !== p.source.accountId || ctx.senderId !== p.source.senderId ||
          ctx.messageId !== p.messageId || ![channel, 'channel:' + channel, 'slack:channel:' + channel].includes(ctx.conversationId)) return;
      // One attachment per accepted request, including concurrent final chunks. Transport owns retries.
      pending.delete(p.source.runId);
      const live = liveConfig();
      const acp = live?.plugins?.entries?.['rein-acp']?.config;
      if (live?.plugins?.entries?.['rein-acp']?.enabled === false || acp?.channel?.workspaceId !== config.channel.workspaceId ||
          acp?.channel?.accountId !== config.channel.accountId || acp?.selfStatus?.receiptReplyChannelId !== channel || !acp.additionalChannelIds?.includes(channel) ||
          !live.commands?.ownerAllowFrom?.includes('slack:' + ctx.senderId) || !await authorize(p.source)) return { cancel: true };
      const mediaUrl = await recordedReceiptImage(config.selfStatus, p.fact.date, p.fact.channelId);
      const { payload } = event;
      return { payload: { ...payload, replyToId: p.source.sessionKey.slice(threadPrefix.length), replyToCurrent: false, mediaUrl, mediaUrls: mediaUrl ? [mediaUrl] : [],
        text: mediaUrl ? p.fact.date + ' 的用量小票。' : '未能读取该日已发送的小票图片。' } };
    },
  };
}
