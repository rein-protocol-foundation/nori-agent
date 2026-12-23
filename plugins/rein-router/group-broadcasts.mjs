// Slack keeps broadcast tokens in the current command text even when it strips
// user mentions. Claim before stop words, participation, ACP and model routing.
export function slackBroadcast(event, context) {
  if (context.channelId !== 'slack' || event.isGroup !== true || typeof event.content !== 'string') return;
  if (/<!(?:everyone|channel)(?:\|[^>\n]*)?>/.test(outsideCode(event.content))) return { handled: true };
}

// Lark's command probe strips <at> elements. Only RawBody has the current
// message without the quoted parent, thread history and agent instructions.
export function larkBroadcast({ ctx }, context) {
  if (ctx?.Provider !== 'feishu' || ctx.Surface !== 'feishu' || ctx.ChatType !== 'group' ||
      typeof ctx.RawBody !== 'string') return;
  const text = outsideCode(ctx.RawBody);
  // Text mentions carry an ID. Posts may render the all-member element as
  // a display label. Never match a member named "all" inside their own tag.
  const labels = text.replace(/<at\b[^>]*>[^<]*<\/at>/gi, ' ');
  if (!/<at user_id="all">/i.test(text) &&
      !/(?:^|\s)@(?:_?all|everyone|所有人|全体成员)(?![\p{L}\p{N}_])/iu.test(labels)) return;
  context.recordProcessed('completed', { reason: 'rein_lark_broadcast' });
  context.markIdle('message_completed');
  return { handled: true, queuedFinal: false, counts: context.dispatcher.getQueuedCounts() };
}

function outsideCode(text) {
  return text.replace(/```[\s\S]*?```|`[^`\n]*`/g, ' ');
}
