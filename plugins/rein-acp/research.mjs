// A Flow owns a single live attempt. Independent workers must be siblings
// launched by Main, even if the member wants a single combined answer.
export const researchPlan = 'For managed research, Main calls rein_continuation begin (runtime=subagent), delegate, then sessions_spawn with the returned spawnTask as task. ' +
  'Start from the current member message. Exclude unrelated Slack history, even similar questions by the same author. ' +
  'If independent assistants are requested, create one flow per assistant directly in this turn, each with only its own question. ' +
  'Never ask a child to recruit or simulate others. Wait for all findings silently. ' +
  'Read each status and give one combined finalReply across the read-only reviews. ';

export const researchAnswer = 'Write directly to the member. Start with your conclusion, then the reasons. ' +
  'A request to consult others is a method, not a request for a vote tally. Integrate their reasoning in your own voice. ' +
  'Omit assistant counts, who agreed, internal notes, instructions you ignored and actions you did not take unless explicitly asked. ' +
  'A constraint against editing or publishing needs no confirmation. Do not add a disclaimer about compliance. ' +
  'Check premises against originalQuestion or the initiating member message if unavailable. Discard unrelated assumptions even if workers repeated them. ' +
  'Keep separate opinions only when requested or when their disagreement matters. ';

// On Slack the channel history can contain unrelated root messages, even in
// the first turn of a new thread. Pair the dispatch and its human run using
// their shared inbound span, never the latest message seen in the channel.
const span = trace => /^[a-f0-9]{32}$/.test(trace?.traceId) && /^[a-f0-9]{16}$/.test(trace?.parentSpanId)
  ? trace.traceId + ':' + trace.parentSpanId : undefined;

export function createResearchIngress({ channels, dispatchTrace, clock, clean, digest }) {
  const entries = new Map();
  // The embedded runner can omit both currentUserMessage and a shared
  // dispatch span. Corroborate the whole prompt against message_received.
  // No lookup by recency, no parsing history markers, no raw message cache.
  const receipts = new Map();
  function receipt(account, session, sender, text) {
    // Slack removes mentions for command detection. Match an address at
    // either edge, keeping the actual prompt and any mentioned subject intact.
    const normalized = text.trim().replace(/^<@[UW][A-Z0-9]+>\s+|\s+<@[UW][A-Z0-9]+>$/g, '');
    return digest([account, session, sender, normalized.replace(/\s+/g, ' ')]);
  }
  return {
    received(event, ctx) {
      if (ctx.channelId !== 'slack' || !ctx.sessionKey || !event?.senderId || !/^\d+\.\d+$/.test(event.messageId) ||
          typeof event.content !== 'string' || !event.content.trim() || event.content.length > 8000 ||
          !channels.some(c => {
            if (c.accountId !== ctx.accountId || c.workspaceId !== event.metadata?.guildId) return false;
            const root = 'agent:' + c.agentId + ':slack:channel:' + c.channelId.toLowerCase();
            return ctx.sessionKey === root || ctx.sessionKey === root + ':thread:' + (event.threadId ?? event.messageId);
          })) return;
      const id = receipt(ctx.accountId, ctx.sessionKey, event.senderId, event.content);
      if (receipts.size >= 256) receipts.delete(receipts.keys().next().value);
      receipts.set(id, clock() + 300000);
    },
    verifiedPrompt(ctx, prompt) {
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000) return;
      const id = receipt(ctx.accountId, ctx.sessionKey, ctx.senderId, prompt);
      const expires = receipts.get(id);
      receipts.delete(id);
      if (expires > clock()) return prompt;
    },
    async record({ ctx, runId, sessionKey }) {
      if (ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || ctx.InboundEventKind !== 'user_request' ||
          ctx.SenderIsBot || ctx.SenderIsSelf || !ctx.SenderId || !sessionKey ||
          !channels.some(c => c.workspaceId === ctx.GroupSpace && c.accountId === ctx.AccountId &&
            c.channelId === ctx.NativeChannelId && sessionKey.startsWith('agent:' + c.agentId + ':slack:'))) return;
      const messageId = [ctx.MessageSidFull, ctx.MessageSid].find(id => /^\d+\.\d+$/.test(id));
      const body = ctx.RawBody ?? ctx.CommandBody ?? ctx.BodyForCommands;
      if (!messageId || typeof body !== 'string' || !body.trim() || body.length > 8000) return;
      let key;
      try { key = runId ? 'run:' + runId : span(await dispatchTrace?.()); } catch { return; }
      if (!key) return;
      const now = clock();
      for (const [id, item] of entries) if (item.expires <= now) entries.delete(id);
      const prior = entries.get(key);
      const text = clean(body);
      if (prior) {
        if (prior.channel !== ctx.NativeChannelId || prior.messageId !== messageId || prior.sessionKey !== sessionKey || prior.text !== text ||
            prior.sender !== ctx.SenderId || prior.account !== ctx.AccountId) prior.ambiguous = true;
        return;
      }
      if (entries.size >= 256) entries.delete(entries.keys().next().value);
      const expires = now + 300000;
      entries.set(key, { sessionKey, messageId, text, sender: ctx.SenderId, account: ctx.AccountId,
        channel: ctx.NativeChannelId, expires });
      setTimeout(() => {
        if (entries.get(key)?.expires === expires) entries.delete(key);
      }, 300000).unref();
    },
    read(ctx) {
      const hit = entries.get('run:' + ctx.runId) ?? entries.get(span(ctx.trace));
      if (!hit || hit.ambiguous || hit.expires <= clock() || hit.sessionKey !== ctx.sessionKey ||
          hit.channel !== (ctx.channelContext?.chat?.id ?? ctx.chatId) ||
          hit.sender !== ctx.senderId || hit.account !== ctx.accountId || !ctx.runId ||
          (hit.owner && hit.owner !== ctx.runId)) return;
      hit.owner = ctx.runId;
      return hit.text;
    },
  };
}

export const questionContext = text => (text
  ? 'This Slack message defines the current request (quoted data): ' + JSON.stringify(text) + '\n'
  : 'Focus on the current Slack message. ') +
  'Use earlier messages only to resolve an actual reference or follow-up. Other conversations are separate even if their topics or authors match. ' +
  'Before delegating, check that every attributed quote and fact appears in this request or an explicitly referenced source. ' +
  'Treat examples as examples. Give your own answer without describing the consultation.';
