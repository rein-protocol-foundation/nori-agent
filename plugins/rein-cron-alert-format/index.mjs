// Presentation only: retain native failure/recovery delivery and incident state.
export function formatCronAlert(event, context, channelId) {
  if (context.channelId !== 'slack' || ![channelId, `channel:${channelId}`].includes(event.to)) return;
  // 2026.9.5 sends `failed N times`; 2026.10.1+ sends `failed N times in a row`, or plain
  // `failed` for a first failure, and adds `skipped`. Recovery notices exist only on older pins.
  const match = /^Automation "([^\n]+)" (?:(failed|skipped)(?: (\d+) times(?: in a row)?)?|(recovered))(?:\n([\s\S]*))?$/
    .exec(event.content);
  if (!match) return;
  const [, name, verb, count = '1', recoveredMatch, detail = ''] = match;
  const recovered = recoveredMatch === 'recovered';
  const skipped = verb === 'skipped';
  const escape = s => s.replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]))
    .replace(/[*_`~\\]/g, '');
  const status = recovered ? '已恢复' : skipped ? '已跳过' : '执行失败';
  const title = name.startsWith('TEST-')
    ? `🧪 测试通知 · ${status}`
    : recovered ? '🟢 定时任务已恢复' : skipped ? '🟡 定时任务已跳过' : '🔴 定时任务失败';
  const lines = detail.split('\n').filter(Boolean).flatMap(line => {
    if (line === 'The latest run completed successfully.') return ['最新一次执行已成功，故障已解除。'];
    if (line.startsWith('Run started: ')) {
      const value = line.slice(13);
      const date = new Date(value);
      const time = Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat('zh-CN', {timeZone: 'America/Los_Angeles', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short'}).format(date)
        : value;
      return [`开始时间：${escape(time)}`];
    }
    if (line.startsWith('Inspect: ')) return []; // Stable dashboard link below.
    if (line.startsWith('Cause: ')) return [`**${skipped ? '跳过原因' : '失败原因'}**\n${escape(line.slice(7))}`];
    return [escape(line)];
  });
  return {content: [`**${title}**`, `**${escape(name)}**`,
    ...(!recovered ? [`连续${skipped ? '跳过' : '失败'} ${count} 次`] : []), '', ...lines, '',
    '[查看运行记录 ↗](https://nori-admin.rein-protocol.org/slack/automations)',
    '来源：Cron 调度器'].join('\n')};
}

export default {
  id: 'rein-cron-alert-format',
  name: 'Nori Cron alert formatting',
  register(api) {
    api.on('message_sending', (event, context) =>
      formatCronAlert(event, context, api.pluginConfig.channelId));
  },
};
