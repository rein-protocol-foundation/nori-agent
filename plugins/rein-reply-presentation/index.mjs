import { createDelegatedReplies } from './delegated-replies.mjs';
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
    const channels = api.config.channels ?? {};
    const active = Array.from(surfaces).some(id => channels[id] && channels[id].enabled !== false);
    const turns = active && api.config.plugins?.entries?.['rein-reply-presentation']?.hooks?.allowConversationAccess === true
      ? createTurnContext(api.logger) : undefined;
    const returns = active && api.runtime?.system && api.runtime?.subagent ?
      createDelegatedReplies({ system: api.runtime.system, subagent: api.runtime.subagent, logger: api.logger,
        state: api.runtime.state, session: api.runtime.agent?.session,
        enabled: id => channels[id] && channels[id].enabled !== false }) : undefined;
    if (returns) {
      api.on('gateway_start', returns.recover);
      api.on('subagent_spawned', returns.subagentSpawned);
      api.on('subagent_ended', returns.subagentEnded);
      api.on('after_tool_call', returns.afterToolCall);
      api.on('message_sent', returns.messageSent);
      api.on('gateway_stop', returns.dispose);
    }
    if (answers || returns) api.on('before_agent_finalize', (event, ctx) =>
      returns?.beforeAgentFinalize(event, ctx) ?? answers?.beforeAgentFinalize(event, ctx));
    const prompt = (event, ctx) => returns?.beforePromptBuild(event, ctx) ?? turns?.beforePromptBuild(event, ctx);
    if (turns && channels.feishu?.enabled) {
      const topics = createLarkTopicContext(api.config);
      api.on('before_dispatch', topics.beforeDispatch);
      api.on('before_prompt_build', (event, ctx) =>
        topics.augment(event, ctx, prompt(event, ctx)));
    } else if (turns || returns) api.on('before_prompt_build', prompt);
    if (turns || answers || returns) api.on('reply_payload_sending', (event, ctx) =>
      turns?.replyPayloadSending(event, ctx) ?? returns?.replyPayloadSending(event, ctx) ?? answers?.replyPayloadSending(event, ctx), { priority: 1000 });
    if (!active) return;
    // All three native adapters declare messageSendingHooks. This includes
    // durable/tool sends without an originating reply dispatcher. Higher
    // priority lets existing destination-specific formatters own their message.
    api.on('message_sending', (event, ctx) => {
      const conflict = returns?.messageSending(event, ctx);
      if (conflict) return conflict;
      const { content } = event, { channelId } = ctx;
      if (!surfaces.has(channelId) || typeof content !== 'string') return;
      const formatted = normalizeReplyMarkdown(content, channelId);
      if (formatted !== content) return { content: formatted };
    }, { priority: 100 });
  },
};
