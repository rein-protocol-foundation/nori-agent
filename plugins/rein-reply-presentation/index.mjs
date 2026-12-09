import { normalizeReplyMarkdown } from '@rein-protocol/reply-presentation/markdown';
import { createCompletionCheckAnswers } from './completion-check-answer.mjs';

const surfaces = new Set(['slack', 'discord', 'feishu', 'lark']);

export default {
  id: 'rein-reply-presentation',
  name: 'Nori native reply formatting',
  register(api) {
    // Opt-in per channel. Reading the run's messages needs hooks.allowConversationAccess.
    const keep = api.pluginConfig?.keepAnswerAfterCompletionCheck?.channels ?? [];
    if (keep.length) {
      const answers = createCompletionCheckAnswers({ channels: keep, logger: api.logger });
      api.on('before_agent_finalize', answers.beforeAgentFinalize);
      api.on('reply_payload_sending', answers.replyPayloadSending);
    }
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
