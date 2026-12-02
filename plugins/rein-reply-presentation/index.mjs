import { normalizeReplyMarkdown } from '@rein-protocol/reply-presentation/markdown';

const surfaces = new Set(['slack', 'discord', 'feishu', 'lark']);

export default {
  id: 'rein-reply-presentation',
  name: 'Nori native reply formatting',
  register(api) {
    const channels = api.config.channels ?? {};
    if (!Array.from(surfaces).some(id => channels[id] && channels[id].enabled !== false)) return;
    // All three native adapters declare messageSendingHooks. This includes
    // durable/tool sends without an originating reply dispatcher. Higher
    // priority lets existing destination-specific formatters own their message.
    api.on('message_sending', ({ content }, { channelId }) => {
      if (!surfaces.has(channelId) || typeof content !== 'string') return;
      const formatted = normalizeReplyMarkdown(content, channelId);
      if (formatted !== content) return { content: formatted };
    }, { priority: 100 });
  },
};
