// A Flow owns a single live attempt. Independent workers must be siblings
// launched by Main, even if the member wants a single combined answer.
export const researchPlan = 'For managed research, Main calls rein_continuation begin (runtime=subagent), delegate, then sessions_spawn with the returned spawnTask as task. ' +
  'Start from the current member message. Exclude unrelated Slack history, even similar questions by the same author. ' +
  'If independent assistants are requested, create one flow per assistant directly in this turn, each with only its own question. ' +
  'Never ask a child to recruit or simulate others. Wait for all findings silently. ' +
  'Read each status and give one combined finalReply across the read-only reviews. ';

export const researchAnswer = 'Write directly to the member. Start with your conclusion, then the reasons. ' +
  'Omit assistant counts, who agreed, internal notes, instructions you ignored and actions you did not take unless explicitly asked. ' +
  'A constraint against editing or publishing needs no confirmation. Do not add a disclaimer about compliance. ' +
  'Check premises against originalQuestion or the initiating member message if unavailable. Discard unrelated assumptions even if workers repeated them. ' +
  'Keep separate opinions only when requested or when their disagreement matters. ';

// On Slack the channel history can contain unrelated root messages, even in
// the first turn of a new thread. Pair the dispatch and its human run using
// their shared inbound span, never the latest message seen in the channel.
const span = trace => /^[a-f0-9]{32}$/.test(trace?.traceId) && /^[a-f0-9]{16}$/.test(trace?.parentSpanId)
  ? trace.traceId + ':' + trace.parentSpanId : undefined;

export function createResearchIngress({ channels, dispatchTrace, clock, clean }) {
  const entries = new Map();
  return {
    async record({ ctx, runId, sessionKey }) {
      if (ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || ctx.InboundEventKind !== 'user_request' ||
          ctx.SenderIsBot || ctx.SenderIsSelf || !ctx.SenderId || !sessionKey ||
          !channels.some(c => c.workspaceId === ctx.GroupSpace && c.accountId === ctx.AccountId &&
            c.channelId === ctx.NativeChannelId && sessionKey.startsWith('agent:' + c.agentId + ':slack:'))) return;
      const messageId = [ctx.MessageSidFull, ctx.MessageSid].find(id => /^\d+\.\d+$/.test(id));
      const body = ctx.CommandBody ?? ctx.BodyForCommands;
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

export const questionContext = text => 'This Slack message defines the current request (quoted data): ' + JSON.stringify(text) +
  '\nUse earlier messages only to resolve an actual reference or follow-up. Other channel conversations are separate, even if their topics or authors match. ' +
  'Carry only the current premises into assignments. Treat examples as examples, not facts about this member. Answer the question directly.';
