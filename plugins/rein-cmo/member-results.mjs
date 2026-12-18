import { approvalCode } from './draft-copy.mjs';
import { creditText } from './attribution.mjs';
const states = {
  manual_only: '等待手动发布', profile_copy: '个人简介（人工更新）', original: '原创', trend_reply: '回复', published: '已发布', scheduled: '已排期',
  editorial_review: '待审', ready_to_publish: '等待发布', format_pending: '待支持的格式',
  sensitive_review: '敏感内容需要人工审核',
  expired: '稿件已过期', account_not_bound: '尚未绑定账号', paused: '运营已暂停',
  reconcile_pending: '发送结果待核对', lead_not_ready: '线索仍需核实', retry_later: '等待重试',
  running: '进行中', success: '已完成', failed: '未完成', interrupted: '已中断', needs_input: '等待补充资料',
  needs_context: '缺少上下文', needs_project: '待关联项目', skipped: '已跳过', ready: '已关联',
};

const englishStates = {
  manual_only: 'awaiting manual publication', profile_copy: 'profile copy for manual update', published: 'published', scheduled: 'scheduled', editorial_review: 'awaiting review',
  ready_to_publish: 'ready to publish', format_pending: 'format pending',
  sensitive_review: 'needs a sensitivity review',
  expired: 'expired', account_not_bound: 'no account connected', paused: 'paused',
  reconcile_pending: 'delivery needs verification', lead_not_ready: 'source needs checking', retry_later: 'awaiting retry',
};
// X is the only platform, so a saved draft needs no platform note.

export function replyLanguage(text) {
  if (typeof text !== 'string' || !text) return;
  const words = text.replace(/<[^>]+>|https?:\/\/\S+|"[^"\n]*"|“[^”]*”|「[^」]*」/gu, '').trim();
  if (/\p{Script=Han}/u.test(words)) return 'zh';
  if (/[A-Za-z]/u.test(words)) return 'en';
}

// A link the draft already carries, as <url> or bare text, is not repeated after it.
export function linkMissingFrom(body, url) {
  if (typeof url !== 'string' || !url) return false;
  if (typeof body !== 'string') return true;
  const bare = url.replace(/\/+$/u, '');
  return !body.split(/[\s<>|]+/u).some(token => token.replace(/[)\].,;:!?，。；：！？）]+$/u, '').replace(/\/+$/u, '') === bare);
}

function savedCopy(row, language, number) {
  const en = language === 'en';
  const labels = en ? { manual_reply: 'X reply', bio: 'X bio', article: 'X Article', thread: 'X thread' }
    : { manual_reply: 'X 回复', bio: 'X 简介', article: 'X 文章', thread: 'X 串推' };
  const label = labels[row.kind];
  const lines = [number ? `${number}. ${label ?? (en ? 'X post' : 'X 帖子')}` : label, row.title, row.body];
  if (row.alternatives?.length) {
    lines.push(en ? 'Ranked alternatives' : '其他候选（按推荐顺序）',
      ...row.alternatives.map((text, index) => `${index + 2}. ${text}`));
  }
  if (row.aiReview?.verdict === 'PASS' && row.status === 'published') {
    lines.push(row.publishedUrl);
  } else if (row.aiReview?.verdict === 'PASS' && ['reconcile_pending', 'paused'].includes(row.status)) {
    lines.push((en ? englishStates : states)[row.status]);
  } else if (approvalCode(row)) {
    lines.push((en ? 'Owner approval in #nori-marketing · approve ' : '负责人在 #nori-marketing 回复「批准发布 ') +
      approvalCode(row) + (en ? '' : '」'));
  } else if (row.aiReview?.verdict === 'PASS' && ['original', 'manual_reply'].includes(row.kind)) {
    lines.push(en ? 'Independent review passed · awaiting manual publication' : '独立审核通过，等待手动发布');
  } else if (row.aiReview?.sendable) {
    lines.push(en ? 'AI review passed · awaiting manual publication by the owner' : 'AI 审核通过，等待账号负责人手动发布');
  } else if (row.aiReview?.verdict === 'PASS') {
    lines.push(en ? 'AI review passed earlier, but this reply is no longer approved to send' : 'AI 审核曾通过，但这条回复目前不能发送，需要重新审核');
  } else if (row.aiReview?.verdict === 'REJECT') {
    lines.push((en ? 'AI review requires revision: ' : 'AI 审核未通过，请修改后重审：') + row.aiReview.reasons.join('; '));
  }
  if (row.notes) lines.push(en ? 'Notes' : '编辑说明', row.notes);
  const image = row.imageBrief;
  if (row.image) {
    lines.push(en ? 'Reviewed illustration' : '配图已审', image?.altText);
    if (linkMissingFrom(lines.join('\n'), row.sourceUrl)) lines.push(row.sourceUrl);
  } else if (image) {
    if (image.generate) lines.push(en ? 'No reviewed image is attached.' : '尚无通过审核的配图。');
    lines.push(en ? 'Image brief' : '配图方案', image.prompt, image.size);
    if (image.overlayText) lines.push(en ? 'Overlay text' : '图中文字', image.overlayText);
    if (image.altText) lines.push(en ? 'Alt text' : '替代文本', image.altText);
    for (const url of image.references ?? []) {
      if (linkMissingFrom(lines.join('\n'), url)) lines.push(url);
    }
  }
  return lines.filter(Boolean).join('\n');
}

function draftStatus(row, language) {
  if (row.status === 'published' && row.publication?.verification === 'owner_reported') {
    return language === 'en' ? 'published (owner-reported)' : '已发布（负责人报告）';
  }
  return (language === 'en' ? englishStates : states)[row.status];
}

function draft(row, language) {
  const copy = savedCopy(row, language);
  return [draftStatus(row, language), copy, linkMissingFrom(copy, row.sourceUrl) && row.sourceUrl,
    linkMissingFrom(copy, row.publishedUrl) && row.publishedUrl].filter(Boolean).join('\n');
}

export function delegateText(result, language = 'zh') {
  const en = language === 'en';
  if (result.status === 'needs_input') return (en ? 'I need more information. ' : '还需要补充资料。') + result.question;
  if (result.errorCode === 'supplement_exhausted') return (en ? 'An editor needs to review this question. ' : '补充资料后仍需编辑判断。') + result.question;
  if (result.errorCode === 'supplement_no_draft_change') return en ? 'The draft still needs an editor after the follow-up.' : '已经补充过一次资料，稿件仍未完成，需要编辑接手。';
  const saved = result.drafts ?? [];
  if (saved.length) {
    const revised = en ? 'The draft has changed. See the queue for its latest text.' : '稿件后来有修改，请查看队列里的最新正文。';
    const copies = saved.map((row, index) => [
      row.version === row.currentVersion && row.status === 'published' && draftStatus(row, language),
      row.version === row.currentVersion ? savedCopy(row, language, saved.length > 1 && index + 1) : revised,
      row.credits && creditText(row.credits, true, language)].filter(Boolean).join('\n'));
    const outcome = result.status === 'completed' ? (en ? (saved.length > 1 ? 'Drafts saved.' : 'Draft saved.') : '稿件已保存。')
      : (en ? 'Part of the assignment is unfinished. These drafts were saved.' : '本次工作未全部完成，以下是已保存的稿件。');
    const combined = copies.join('\n');
    const sources = new Set(saved.filter(row => row.version === row.currentVersion &&
      linkMissingFrom(combined, row.sourceUrl)).map(row => row.sourceUrl));
    return [outcome, ...copies, ...sources].join('\n\n');
  }
  if (result.errorCode === 'model_rate_limited') {
    return en ? 'The CMO model hit a usage limit. No new draft was saved. Please retry after the limit resets.'
      : 'CMO 使用的模型被限流，本次没有保存新稿。请在额度恢复后重试。';
  }
  if (result.errorCode === 'agent_runtime_failed') {
    return en ? 'CMO stopped before saving a new draft. Please retry in this thread.'
      : 'CMO 执行失败，本次没有保存新稿。请稍后在这个线程重试。';
  }
  if (result.errorCode === 'draft_not_saved') {
    return en ? 'No draft was saved. To try again, send a writing request in this thread with the topic and intended audience.' : '起草已经结束，编辑队列里没有这次的草稿。需要重写的话，请在这个线程再发一次写稿要求，带上主题和目标读者。';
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
export function supervisionText(action, args, raw, details, language = 'zh') {
  const en = language === 'en';
  if (action === 'pause') return '已暂停运营。';
  if (action === 'correct_draft') return '改稿已保存。\n\n' + draft(raw, language);
  if (action === 'draft_history') return details.version ? draft({ ...details.version, kind: details.kind }, language) : '没有找到这份稿件的对应修订。';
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
    blocks.push(en ? 'Drafts in the queue' : '队列里的稿件：');
    for (const row of page) {
      const opening = row.title ?? row.body.trim().split(/[。！？\n]/u)[0];
      const topic = opening.length > 72 ? opening.slice(0, 72) + '…' : opening;
      const status = draftStatus(row, language) ?? (en ? 'status needs checking' : '待核对');
      if (en) {
        const next = row.status === 'published' ? 'No review needed.'
          : row.status === 'editorial_review' ? 'Please review the text.' : 'Check the queue status.';
        blocks.push('• ' + (topic || 'Draft') + ' (' + status + '). ' + next + ' ' + creditText(row.credits, true, language));
        continue;
      }
      const next = row.status === 'published' ? '无需审稿'
        : row.status === 'editorial_review' ? '请审阅正文' : '按队列状态跟进';
      blocks.push('• ' + (topic || '稿件') + '（' + status + '）。' + next + '。' + creditText(row.credits, true, language));
    }
    blocks.push(en ? 'Draft text and publication details' : '稿件正文与发布条件：');
  }
  blocks.push(...page.map(row => section === 'drafts' ? draft(row, language) : sectionLine(section, row)));
  if (!blocks.length && en) blocks.push(rows.length ? 'No entries on this page.' : 'The queue is empty.');
  if (!blocks.length) blocks.push(section === 'drafts' && !rows.length ? '编辑队列里没有稿件。' : '这一页没有记录。');
  if (offset + limit < rows.length) blocks.push(en ? `More entries are available starting at ${offset + limit + 1}.` : `还有记录，可以从第 ${offset + limit + 1} 条继续查看。`);
  if (!args.section && !offset) {
    const overview = queueOverview(raw, language);
    if (overview) blocks.unshift(overview);
  }
  return blocks.join('\n\n');
}

// Summarize the queue and its account in a single status call.
function queueOverview(raw, language) {
  const en = language === 'en';
  const drafts = raw.drafts ?? [];
  const lines = [];
  if (drafts.length) {
    const counts = new Map();
    for (const row of drafts) {
      const label = draftStatus(row, language) ?? (en ? 'other' : '其他状态');
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    lines.push(en ? 'Recent drafts: ' + [...counts].map(([label, n]) => n + ' ' + label).join(', ') + '.' : `编辑队列最近 ${drafts.length} 份稿件：${[...counts].map(([label, count]) => `${label} ${count}`).join('，')}。`);
  }
  if ('accountId' in raw) {
    if (en) lines.push(raw.accountId ? 'Account connected. Login was not checked.' : 'No account connected.');
    else lines.push(raw.accountId ? '已绑定账号，本次没有检查在线登录。' : '尚未绑定账号。');
    if (raw.paused) lines.push(en ? 'Operations are paused.' : '运营已暂停。');
  }
  return lines.length ? lines.join('\n') : undefined;
}
