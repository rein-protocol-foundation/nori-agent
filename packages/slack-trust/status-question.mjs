// Recognize standalone operational questions. Longer or compound tasks keep the ordinary agent loop.
export function slackStatusQuestion(content) {
  if (typeof content !== 'string' || content.length > 160) return;
  const question = content.trim().replace(/^<@[UW][A-Z0-9]+>(?: \(Nori\))?\s*[,，:：]?\s*/i, '').replace(/^nori\s*[,，:：]?\s*/i, '').replace(/[？?！!。.]$/, '').trim();
  if (/^(?:昨天|昨日|今天)?\s*(?:token|tokens|令牌)\s*(?:用了多少|用量是多少|消耗了多少)$/i.test(question) ||
      /^how many tokens did (?:we|you|nori) use (?:today|yesterday)$/i.test(question)) return 'usage';
  if (/^(?:(?:现在|目前)\s*)?都?有哪些(?:定时|计划)任务$/.test(question) ||
      /^(?:list (?:the |all )?|what are (?:the |our ))scheduled jobs$/i.test(question)) return 'schedule';
  if (/^(?:怎么不把|请把|把)\s*(?:昨天的?)?\s*token\s*小票发(?:给)?我$/i.test(question) ||
      /^send me (?:yesterday.s |the )?(?:token|usage) receipt$/i.test(question)) return 'receipt';
}
