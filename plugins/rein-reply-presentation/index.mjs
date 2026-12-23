import { createLarkTopicContext } from './lark-topic.mjs';
import { createTurnContext } from './turn-context.mjs';
import { normalizeReplyMarkdown } from '@rein-protocol/reply-presentation/markdown';
import { createCompletionCheckAnswers } from './completion-check-answer.mjs';

const surfaces = new Set(['slack', 'discord', 'feishu', 'lark']);

export default {
  id: 'rein-reply-presentation',
  name: 'Nori native reply formatting',
  register(api) {
    // Opt-in per channel. Reading the run's messages needs hooks.allowConversationAccess.
    const keep = api.pluginConfig?.keepAnswerAfterCompletionCheck?.channels ?? [];
    const answers = keep.length ? createCompletionCheckAnswers({ channels: keep, logger: api.logger }) : undefined;
    if (answers) api.on('before_agent_finalize', answers.beforeAgentFinalize);
    const channels = api.config.channels ?? {};
    const active = Array.from(surfaces).some(id => channels[id] && channels[id].enabled !== false);
    const turns = active && api.config.plugins?.entries?.['rein-reply-presentation']?.hooks?.allowConversationAccess === true
      ? createTurnContext(api.logger) : undefined;
    if (turns && channels.feishu?.enabled) {
      const topics = createLarkTopicContext(api.config);
      api.on('before_dispatch', topics.beforeDispatch);
      api.on('before_prompt_build', (event, ctx) =>
        topics.augment(event, ctx, turns.beforePromptBuild(event, ctx)));
    } else if (turns) api.on('before_prompt_build', turns.beforePromptBuild);
    if (turns || answers) api.on('reply_payload_sending', (event, ctx) =>
      turns?.replyPayloadSending(event, ctx) ?? answers?.replyPayloadSending(event, ctx), { priority: 1000 });
    if (!active) return;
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
