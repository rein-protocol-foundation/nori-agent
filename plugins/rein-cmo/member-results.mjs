import { creditText } from './attribution.mjs';
import { postingContext } from './posting-context.mjs';

const states = {
  manual_only: '等待手动发布', profile_copy: '个人简介（人工更新）', original: '原创', trend_reply: '回复', published: '已发布', scheduled: '建议时间已记录',
  editorial_review: '待审', ready_to_publish: '等待发布', format_pending: '待支持的格式',
  sensitive_review: '敏感内容需要人工审核',
  expired: '稿件已过期', account_not_bound: '尚未绑定账号', paused: '运营已暂停',
  reconcile_pending: '发送结果待核对', lead_not_ready: '线索仍需核实', retry_later: '等待重试',
  running: '进行中', success: '已完成', failed: '未完成', interrupted: '已中断', needs_input: '等待补充资料',
  needs_context: '缺少上下文', needs_project: '待关联项目', skipped: '已跳过', ready: '已关联',
};

const englishStates = {
  manual_only: 'awaiting manual publication', profile_copy: 'profile copy for manual update', published: 'published', scheduled: 'suggested time recorded', editorial_review: 'awaiting review',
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

function shortLine(value, limit = 46) {
  const chars = Array.from((value ?? '').replace(/\s+/gu, ' ').trim());
  return chars.length > limit ? chars.slice(0, limit).join('') + '…' : chars.join('');
}

// Approval, manual publication and an owner-reported URL are separate decisions.
function decision(row, language, paused = false) {
  const en = language === 'en';
  const status = draftStatus(row, language);
  if (row.status === 'published') return { state: status };
  if (row.status === 'reconcile_pending') return { state: status,
    action: en ? 'Check X manually. Do not resend.' : '请先去 X 看看有没有发出去，别重复发。' };
  if (paused || row.status === 'paused') return { state: en ? 'Paused' : '运营已暂停' };
  if (row.aiReview?.verdict === 'REJECT') return { state: en ? 'Review failed' : '这版没通过审核' };
  if (row.kind === 'original' && row.aiReview?.verdict === 'PASS' && row.status === 'editorial_review') {
    if (row.manualCard === 'sent') return { state: en ? 'Card delivered' : '我把稿子发到频道里了',
      publish: true, action: en ? 'If you post it manually, reply to the original card with the link.' : '如果你决定手动发布，发完请在原卡片下回复新帖链接。' };
    if (row.manualCard === 'queued') return { state: en ? 'The draft passed review and is waiting for delivery' : '稿子审过了，还没发到频道里' };
    if (row.manualCard === 'unconfirmed') return { state: en ? 'Delivery unconfirmed' : '我还没确认卡片有没有送到',
      action: en ? 'Check the channel before posting' : '请先看看频道里有没有这条消息，别重复发。' };
    return { state: en ? 'The draft passed review but has no delivery card' : '稿子审过了，还没生成发布卡片' };
  }
  if (row.aiReview?.verdict === 'PASS' && row.version && row.approvedVersion === row.version &&
      ['ready_to_publish', 'scheduled', 'manual_only'].includes(row.status)) {
    return { state: en ? 'Approved' : '稿子审过了，还没发',
      publish: true, action: en ? 'If you decide to post it, use the copy on the card and reply there with the link.' : '如果你决定手动发布，请用卡片上的正文，发完在卡片下回复新帖链接。' };
  }
  if (row.status === 'editorial_review' && ['bio', 'thread', 'article'].includes(row.kind)) {
    return { state: en ? 'Draft saved' : '我存好了草稿', review: true, action: en ? 'Does this wording work for you?' : '你看这样写合适吗？' };
  }
  if (row.kind?.endsWith('_reply') && row.aiReview?.verdict === 'PASS') {
    return { state: en ? 'Approval no longer valid' : '这条回复之前审过了，现在还不能发' };
  }
  if (row.status === 'sensitive_review') return { state: status, action: en ? 'Review sensitivity. Do not post.' : '请先看看这段敏感内容，暂时别发。' };
  if (row.status === 'editorial_review' || !row.status) return { state: en ? 'Still under review' : '还没审完' };
  return { state: status ?? (en ? 'Status unknown' : '状态待核对') };
}

function handoff(row, language, { paused = false, details = false, revised = false, requested = false } = {}) {
  const en = language === 'en';
  const { state, action, review, publish } = decision(row, language, paused);
  const pending = !paused && !action && !row.manualCard && !row.aiReview?.verdict &&
    (!row.status || row.status === 'editorial_review');
  const saved = revised ? (en ? 'I saved the revision' : '我改好稿子了') : (en ? 'I saved the draft' : '我把草稿存好了');
  const reason = row.aiReview?.verdict === 'REJECT' && shortLine(row.aiReview.reasons?.[0], 80);
  const update = pending
    ? saved + (en ? '. It’s still under review, so there’s nothing for you to check yet.' : '。稿子还没审完，暂时不用你看。')
    : state + (en ? '.' : '。') + (reason ? ' ' + reason : '');
  const summary = [update, action].filter(Boolean).join(en ? ' ' : '');
  if (!requested && (row.manualCard || row.aiReview?.verdict === 'REJECT' || row.status === 'reconcile_pending' || row.status === 'published')) {
    return [summary, row.publishedUrl].filter(Boolean).join('\n');
  }
  const copy = details ? savedCopy(row, language, undefined, true) : [row.title, row.body].filter(Boolean).join('\n');
  const source = linkMissingFrom(copy, row.sourceUrl) && row.sourceUrl;
  const receipt = linkMissingFrom(copy, row.publishedUrl) && row.publishedUrl !== source && row.publishedUrl;
  const credits = details && row.credits && creditText(row.credits, true, language);
  if (review || publish) {
    const opening = review ? (en ? 'Here’s my draft.' : '我写了这一版。') : update;
    return [opening, copy, ...postingContext(row, language, Date.now()), source, action, credits].filter(Boolean).join('\n\n');
  }
  return [summary, copy, source, receipt, credits].filter(Boolean).join('\n\n');
}

function queueText(rows, offset, paused, language) {
  const en = language === 'en';
  const entries = rows.map((row, i) => ({ ...decision(row, language, paused), number: i + 1,
    topic: shortLine((row.title || row.body?.split('\n')[0] || '').replace(/https?:\/\/\S+|<[^>]+>/gu, '')) || (en ? 'Draft' : '稿件') }));
  const todo = entries.filter(item => item.action);
  const rest = entries.filter(item => !item.action);
  const page = [...todo, ...rest].slice(offset, offset + 5);
  if (!page.length) return en ? 'No entries on this page.' : '这一页没有记录。';
  const count = rows.length;
  const summary = en
    ? `I checked ${count} ${count === 1 ? 'draft' : 'drafts'}. ` + (todo.length ? `${todo.length} need${todo.length === 1 ? 's' : ''} your attention.` : 'Nothing needs your review right now.')
    : `我看了 ${count} 篇稿子，` + (todo.length ? `有 ${todo.length} 篇需要你看一下。` : '暂时没有需要你审核的内容。');
  const lines = [summary, ''];
  for (const item of page) {
    lines.push('• #' + item.number + ' ' + item.topic + (item.action ? '\n  ' + item.action : ' · ' + item.state));
  }
  if (offset + page.length < rows.length) lines.push(en ? 'Ask for the next page.' : '还有更多，回复「下一页」查看。');
  return lines.join('\n');
}

function savedCopy(row, language, number, details = false) {
  const en = language === 'en';
  const labels = en ? { manual_reply: 'X reply', bio: 'X bio', article: 'X Article', thread: 'X thread' }
    : { manual_reply: 'X 回复', bio: 'X 简介', article: 'X 文章', thread: 'X 串推' };
  const label = labels[row.kind];
  const lines = [number ? `${number}. ${label ?? (en ? 'X post' : 'X 帖子')}` : label, row.title, row.body];
  if (details && row.alternatives?.length) {
    lines.push(en ? 'Ranked alternatives' : '其他候选（按推荐顺序）',
      ...row.alternatives.map((text, index) => `${index + 2}. ${text}`));
  }
  if (!details) {
    const { state, action, review, publish } = decision(row, language);
    if (row.manualCard || row.aiReview?.verdict === 'REJECT' || ['published', 'reconcile_pending'].includes(row.status)) {
      return [lines[0], state, action, row.publishedUrl].filter(Boolean).join('\n');
    }
    if (review || publish) lines.push(...postingContext(row, language, Date.now()));
    lines.push(action || state);
    return lines.filter(Boolean).join('\n');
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
    return language === 'en' ? 'published (owner-reported)' : '负责人说已经发了，我还没核实';
  }
  return (language === 'en' ? englishStates : states)[row.status];
}

function draft(row, language) {
  const copy = savedCopy(row, language, undefined, true);
  return [draftStatus(row, language), copy, linkMissingFrom(copy, row.sourceUrl) && row.sourceUrl,
    linkMissingFrom(copy, row.publishedUrl) && row.publishedUrl].filter(Boolean).join('\n');
}

export function delegateText(result, language = 'zh') {
  const en = language === 'en';
  if (result.status === 'needs_input') return result.question;
  if (result.errorCode === 'supplement_exhausted') return (en ? 'An editor needs to review this question. ' : '补充资料后仍需编辑判断。') + result.question;
  if (result.errorCode === 'supplement_no_draft_change') return en ? 'The draft still needs an editor after the follow-up.' : '已经补充过一次资料，稿件仍未完成，需要编辑接手。';
  const saved = result.drafts ?? [];
  if (saved.length === 1 && saved[0].version === saved[0].currentVersion && result.status === 'completed') {
    return handoff(saved[0], language);
  }
  if (saved.length) {
    const revised = en ? 'The draft has changed. See the queue for its latest text.' : '稿件后来有修改，请查看队列里的最新正文。';
    const copies = saved.map((row, index) => row.version === row.currentVersion
      ? savedCopy(row, language, saved.length > 1 && index + 1) : revised);
    const outcome = (en ? `I saved ${saved.length} draft${saved.length === 1 ? '' : 's'}.` : `我存好了 ${saved.length} 篇稿子。`) +
      (result.status === 'completed' ? '' : (en ? ' Part of the assignment is unfinished.' : '还有一部分没写完。'));
    const combined = copies.join('\n');
    const sources = new Set(saved.filter(row => !row.manualCard && row.version === row.currentVersion &&
      linkMissingFrom(combined, row.sourceUrl)).map(row => row.sourceUrl));
    const extra = saved.some(row => row.notes || row.imageBrief || row.alternatives?.length);
    return [outcome, ...copies, ...sources, extra && (en ? 'Ask for draft details for notes and alternatives.' : '需要方案、备选或配图说明时，请指定稿件查看详情。')].filter(Boolean).join('\n\n');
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
    return en ? 'I’ve started. I’ll reply here when it’s ready.' : '我已经开始写了，写好就回在这里。';
  }
  if (result.status === 'accepted' || result.outcome === 'running') return en ? 'I’ve started working on it.' : '我已经开始写了。';
  return '本次编辑任务未能确认完成，没有可核实的新稿。';
}

function sectionLine(section, row) {
  switch (section) {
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
  if (action === 'pause') return en ? 'I paused editorial work.' : '我已经暂停运营了。';
  if (action === 'correct_draft') return handoff(raw, language, { revised: true });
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
  const limit = 5;
  const rows = raw[section] ?? [];
  const offset = args.offset || 0;
  if (section === 'drafts') {
    if (action === 'prepare_correction') return rows.slice(offset, offset + limit).map(row => row.body).join('\n\n') || (en ? 'No drafts found.' : '没有找到稿件。');
    if (!rows.length) return en ? 'The queue is empty.' : '我看过了，暂时没有需要你审核的稿子。';
    if (args.view) {
      if (!rows[offset]) return en ? 'Draft not found. Refresh the queue.' : '未找到这篇稿件，请刷新队列。';
      return handoff(rows[offset], language, { paused: raw.paused, details: args.view === 'details', requested: true });
    }
    return queueText(rows, offset, raw.paused, language);
  }
  const blocks = details.rows.map(row => sectionLine(section, row));
  if (section === 'metrics' && offset === 0 && details.growth) {
    const { day, followers, dailyChange, weeklyChange } = details.growth;
    const delta = n => n == null ? (en ? 'unknown' : '未知') : n > 0 ? '+' + n : String(n);
    blocks.unshift(en
      ? `${day} (Los Angeles) · ${followers ?? 'unknown'} followers · day ${delta(dailyChange)} · week ${delta(weeklyChange)}`
      : `${day}（洛杉矶）粉丝 ${followers ?? '未知'}，较前一天 ${delta(dailyChange)}，较七天前 ${delta(weeklyChange)}。`);
  }
  if (!blocks.length) return en ? 'No entries on this page.' : '这一页没有记录。';
  if (offset + limit < rows.length) blocks.push(en ? `More entries are available starting at ${offset + limit + 1}.` : `还有记录，可以从第 ${offset + limit + 1} 条继续查看。`);
  return blocks.join('\n\n');
}
