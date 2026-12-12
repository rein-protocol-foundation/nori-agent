import { creditText } from './attribution.mjs';
const states = {
  original: '原创', trend_reply: '回复', published: '已发布', scheduled: '已排期',
  editorial_review: '待审', ready_to_publish: '等待发布', manual_publish: '等待人工发布',
  sensitive_review: '敏感内容需要人工审核',
  platform_confirmation_required: '待确认发布平台', expired: '稿件已过期', account_not_bound: '尚未绑定账号', paused: '运营已暂停',
  reconcile_pending: '发送结果待核对', lead_not_ready: '线索仍需核实', retry_later: '等待重试',
  running: '进行中', success: '已完成', failed: '未完成', interrupted: '已中断', needs_input: '等待补充资料',
  needs_context: '缺少上下文', needs_project: '待关联项目', skipped: '已跳过', ready: '已关联',
};

const confirmationNotice = '发布前需要账号所有者确认发到哪个平台，以及要发的正文。';

function draft(row) {
  return [states[row.status], row.body, row.sourceUrl, row.publishedUrl, !['published', 'reconcile_pending'].includes(row.status) && row.ownerConfirmationRequired && confirmationNotice].filter(Boolean).join('\n');
}

export function delegateText(result) {
  if (result.status === 'needs_input') return '还需要补充资料。' + result.question;
  if (result.errorCode === 'supplement_exhausted') return '补充资料后仍需编辑判断。' + result.question;
  if (result.errorCode === 'supplement_no_draft_change') return '已经补充过一次资料，稿件仍未完成，需要编辑接手。';
  const saved = result.drafts ?? [];
  if (saved.length) {
    const copies = saved.map(row => [row.version === row.currentVersion ? row.body : '稿件后来有修改，请查看队列里的最新正文。',
      row.credits && creditText(row.credits, true)].filter(Boolean).join('\n'));
    const outcome = result.status === 'completed' ? '稿件已保存。' : '本次工作未全部完成，以下是已保存的稿件。';
    return [outcome, ...copies, ...(saved.some(row => row.ownerConfirmationRequired) ? [confirmationNotice] : [])].join('\n\n');
  }
  if (result.errorCode === 'draft_not_saved') {
    return '起草已经结束，编辑队列里没有这次的草稿。需要重写的话，请在这个线程再发一次写稿要求，带上主题和目标读者。';
  }
  if (result.errorCode === 'stalled_editorial_cutoff') return '编辑任务卡住了。我已停止它继续改稿。后台进程是否已经退出还没有确认。';
  if (result.status === 'completed') return result.summary || '编辑工作已结束，本次没有保存新稿。';
  if (result.status === 'accepted' && result.followup === 'on_settlement') {
    return 'CMO 仍在工作，结果会自动发回本线程。本轮只需告诉成员已经开始。';
  }
  if (result.status === 'accepted' || result.outcome === 'running') return '任务已开始，目前还没有可交付的结果。';
  return '本次编辑任务未能确认完成，没有可核实的新稿。';
}

function sectionLine(section, row) {
  switch (section) {
    case 'drafts': return draft(row);
    case 'leads': return [states[row.status], row.body, row.url, row.projectEvidence, row.skipReason].filter(Boolean).join('\n');
    case 'runs': return [states[row.outcome] || '结果待核对', row.startedAt,
      row.durationMs == null ? null : `耗时 ${row.durationMs} 毫秒`,
      row.usage?.input == null ? null : `输入 ${row.usage.input} token（其中缓存 ${row.usage.cached ?? '未知'}），输出 ${row.usage.output ?? '未知'} token`].filter(Boolean).join('，');
    case 'scans': return `上次采集于 ${row.importedAt}。`;
    case 'weekly': return [row.week, row.experiment, row.hypothesis, row.successMeasure, row.previousOutcome,
      row.attempts == null ? null : `尝试发布 ${row.attempts} 次，已核验 ${row.verified ?? '未知'} 次。`].filter(Boolean).join('\n');
    case 'metrics': return [row.sampledAt, row.window, `曝光 ${row.impressions ?? '未知'}，互动 ${row.engagements ?? '未知'}，点击 ${row.clicks ?? '未知'}`].filter(Boolean).join('，');
    case 'dueMetrics': return [row.url, row.window, '等待采样'].filter(Boolean).join('，');
  }
}

// Structured tracking data stays in details. Editorial copy is returned verbatim.
export function supervisionText(action, args, raw, details) {
  if (action === 'pause') return '已暂停运营。';
  if (action === 'correct_draft') return '改稿已保存。\n\n' + draft(raw);
  if (action === 'draft_history') return details.version ? draft(details.version) : '没有找到这份稿件的对应修订。';
  if (args.postId) return details.lead ? sectionLine('leads', details.lead) : '没有找到这条线索。';
  if (args.section === 'account') {
    const blocks = [];
    blocks.push(raw.accountId ? '已绑定账号，本次没有检查在线登录。' : '尚未绑定账号。');
    blocks.push(raw.lastScanAt ? `最近采集于 ${raw.lastScanAt}。` : '还没有采集记录。');
    if (raw.paused) blocks.push('运营已暂停。');
    return blocks.join('\n');
  }
  const section = args.section || 'drafts';
  const limit = args.section ? 5 : 2;
  const rows = raw[section] ?? [];
  const offset = args.offset || 0;
  const page = section === 'drafts' ? rows.slice(offset, offset + limit) : details.rows;
  const blocks = [];
  if (section === 'drafts' && page.length) {
    blocks.push('队列里的稿件：');
    for (const row of page) {
      const opening = row.body.trim().split(/[。！？\n]/u)[0];
      const topic = opening.length > 72 ? opening.slice(0, 72) + '…' : opening;
      const status = states[row.status] || '待核对';
      const next = row.status === 'published' ? '无需审稿' : row.ownerConfirmationRequired
        ? '请所有者确认平台和正文' : row.status === 'editorial_review'
          ? '请审阅正文' : '由编辑跟进';
      blocks.push('• ' + (topic || '稿件') + '（' + status + '）。' + next + '。' + creditText(row.credits, true));
    }
    blocks.push('稿件正文与发布条件：');
  }
  blocks.push(...page.map(row => sectionLine(section, row)));
  if (!blocks.length) blocks.push(section === 'drafts' && !rows.length ? '编辑队列里没有稿件。' : '这一页没有记录。');
  if (offset + limit < rows.length) blocks.push(`还有记录，可以从第 ${offset + limit + 1} 条继续查看。`);
  if (!args.section && !offset) {
    const overview = queueOverview(raw);
    if (overview) blocks.unshift(overview);
  }
  return blocks.join('\n\n');
}

// Summarize the queue and its account in a single status call.
function queueOverview(raw) {
  const drafts = raw.drafts ?? [];
  const lines = [];
  if (drafts.length) {
    const counts = new Map();
    for (const row of drafts) {
      const label = states[row.status] ?? '其他状态';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    lines.push(`编辑队列最近 ${drafts.length} 份稿件：${[...counts].map(([label, count]) => `${label} ${count}`).join('，')}。`);
  }
  if ('accountId' in raw) {
    lines.push(raw.accountId ? '已绑定账号，本次没有检查在线登录。' : '尚未绑定账号。');
    if (raw.paused) lines.push('运营已暂停。');
  }
  return lines.length ? lines.join('\n') : undefined;
}
