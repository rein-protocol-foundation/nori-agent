const proposedTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
});

const localDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: 'long', day: 'numeric',
});

// A recommendation is never a scheduled send. Older drafts may have no recommendation.
export function postingContext(draft, language, at) {
  const lines = [];
  const en = language === 'en';
  const date = new Date(draft.scheduledAt);
  if (draft.kind !== 'bio' && date.getTime() > at) {
    const parts = Object.fromEntries(proposedTime.formatToParts(date).map(p => [p.type, p.value]));
    lines.push(en ? 'I suggest posting on ' + proposedTime.format(date) + '.'
      : `建议在洛杉矶时间 ${localDate.format(date)} ${parts.hour}:${parts.minute}（${parts.timeZoneName}）发布。`);
  }
  if (draft.topicReason) lines.push(draft.topicReason);
  return lines;
}
