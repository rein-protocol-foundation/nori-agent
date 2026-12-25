import { partnerGaps } from './editorial-intent.mjs';
import { answerText, readWorkerResult, synthesize, taskResult } from '@rein-protocol/reply-presentation/task-result';
import { sensitive } from './private-work.mjs';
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
  if (row.status === 'marketing_revision_required') return {
    state: en ? 'Marketing standards changed' : '营销规范已更新',
    action: en ? 'Revise before posting.' : '这版请先修改，暂时别发。',
  };
  const status = draftStatus(row, language);
  if (row.status === 'published') return { state: status };
  if (row.status === 'reconcile_pending') return { state: status,
    action: en ? 'Check X manually. Do not resend.' : '请先去 X 看看有没有发出去，别重复发。' };
  if (paused || row.status === 'paused') return { state: en ? 'Paused' : '运营已暂停' };
  if (row.aiReview?.verdict === 'REJECT') return { state: en ? 'Review failed' : '这版没通过审核' };
  if (row.kind === 'original' && row.aiReview?.verdict === 'PASS' && row.status === 'editorial_review') {
    if (row.manualCard === 'sent') return { state: en ? 'Card delivered' : '我把稿子发到频道里了',
      publish: true, action: en ? 'If you post it manually, reply to the original card with the link.' : '如果你决定手动发布，发完请在原卡片下回复新帖链接。' };
    if (row.manualCard === 'queued') return { state: en ? 'Draft reviewed. Card delivery not yet confirmed' : '稿件已审，审核卡送达情况待确认' };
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
  if (row.kind === 'manual_reply' && row.status === 'needs_context') {
    return { state: en ? 'Preview only. Confirm the parent URL before posting' : '这是根据原文写的预览稿，发布前还需核对原帖链接' };
  }
  if (row.kind?.endsWith('_reply') && row.aiReview?.verdict === 'PASS') {
    return { state: en ? 'Approval no longer valid' : '这条回复之前审过了，现在还不能发' };
  }
  if (row.status === 'sensitive_review') return { state: status, action: en ? 'Review sensitivity. Do not post.' : '请先看看这段敏感内容，暂时别发。' };
  if (row.status === 'editorial_review' || !row.status) return { state: en ? 'Still under review' : '还没审完' };
  return { state: status ?? (en ? 'Status unknown' : '状态待核对') };
}

// Never treat a review failure as a publication invitation. Only return the
// assignment's current working text, without private evidence or reviewer metadata.
function handoff(row, language, { paused = false, details = false, revised = false, requested = false } = {}) {
  const en = language === 'en';
  const { state, action, review, publish } = decision(row, language, paused);
  const pending = !paused && !action && !row.manualCard && !row.aiReview?.verdict &&
    (!row.status || row.status === 'editorial_review');
  const saved = revised ? (en ? 'I saved the revision' : '我改好稿子了') : (en ? 'I saved the draft' : '我把草稿存好了');
  if (!requested && row.aiReview?.verdict === 'REJECT' && !['published', 'reconcile_pending'].includes(row.status)) {
    return delegateText({ status: 'failed', drafts: [{ ...row, currentVersion: row.currentVersion ?? row.version }] }, language);
  }
  const update = pending
    ? saved + (en ? '. It’s still under review, so there’s nothing for you to check yet.' : '。稿子还没审完，暂时不用你看。')
    : state + (en ? '.' : '。');
  const summary = [update, action].filter(Boolean).join(en ? ' ' : '');
  if (!requested && (row.manualCard || row.status === 'reconcile_pending' || row.status === 'published')) {
    return [summary, row.publishedUrl].filter(Boolean).join('\n');
  }
  const copy = details ? savedCopy(row, language) : [row.title, row.body].filter(Boolean).join('\n');
  const source = linkMissingFrom(copy, row.sourceUrl) && row.sourceUrl;
  const receipt = linkMissingFrom(copy, row.publishedUrl) && row.publishedUrl !== source && row.publishedUrl;
  const credits = details && row.credits && creditText(row.credits, true, language);
  if (review || publish) {
    const opening = review ? (en ? 'Here’s my draft.' : '我写了这一版。') : update;
    return [opening, copy, ...postingContext(row, language, Date.now()), source, action, credits].filter(Boolean).join('\n\n');
  }
  return [summary, copy, row.status === 'needs_context' && row.topicReason, source, receipt, credits].filter(Boolean).join('\n\n');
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

function savedCopy(row, language) {
  const en = language === 'en';
  const labels = en ? { manual_reply: 'X reply', bio: 'X bio', article: 'X Article', thread: 'X thread' }
    : { manual_reply: 'X 回复', bio: 'X 简介', article: 'X 文章', thread: 'X 串推' };
  const lines = [labels[row.kind], row.title, row.body];
  if (row.alternatives?.length) {
    lines.push(en ? 'Ranked alternatives' : '其他候选（按推荐顺序）',
      ...row.alternatives.map((text, index) => `${index + 2}. ${text}`));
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
  const copy = savedCopy(row, language);
  return [draftStatus(row, language), copy, linkMissingFrom(copy, row.sourceUrl) && row.sourceUrl,
    linkMissingFrom(copy, row.publishedUrl) && row.publishedUrl].filter(Boolean).join('\n');
}

// A failed save can still have a visible draft. Legacy status claims and private
// execution traces are not evidence of copy. Prefer the worker's public projection.
export function visibleWork(text) {
  const worker = readWorkerResult(text);
  if (worker) return worker;
  const body = answerText(text);
  if (!body || /(?:^|\n)\s*(?:runId|draft[ _-]?id|toolCallId|sessionKey|internal summary)\b|\b(?:cmo-run:|rein_cmo_|supplement_already_applied)\b|^(?:推文已存入队列|已写好。?$|(?:draft |post )?(?:saved|published|queued)\b)/i.test(body)) return;
  return { deliverable: body };
}

// The manual publishing card has its own delivery lifecycle. Its receipt is
// neither a prerequisite for returning the draft nor evidence of X publication.
function singlePost(result) {
  const row = result.drafts?.[0];
  return result.drafts?.length === 1 && !result.partnerPair && !(result.expectedDrafts > 1) &&
    row.kind === 'original' && row.status === 'editorial_review' && row.aiReview?.verdict === 'PASS' &&
    row.version === row.currentVersion && row.body && !row.sensitive && !sensitive([row.title, row.body]);
}

function workerHasGap(worker) {
  return Boolean(worker?.blockers?.length || ['failed', 'blocked_with_partial_output'].includes(worker?.outcome));
}

function imageProblem(row, en) {
  if (!row.imageBrief || row.imageBrief.generate === false || row.image) return;
  switch (row.imageFailure) {
    case 'limit': return en ? 'Image generation hit a usage limit.' : '图片生成达到用量上限，未能生成配图。';
    case 'timeout': return en ? 'Image generation or review timed out.' : '配图生成或审核超时。';
    case 'review': return en ? 'The image did not pass visual review.' : '配图未通过视觉审核。';
    case 'disabled': return en ? 'Image generation is not configured.' : '尚未配置图片生成服务，未能生成配图。';
    default: return en ? 'No reviewed image was available to attach.' : '未能取得通过审核的配图。';
  }
}

export function delegateEnvelope(result, language = 'zh') {
  const en = language === 'en';
  if (result.standardsUpdate !== undefined) {
    const rules = result.standardsUpdate;
    if (!rules) return taskResult({ outcome: 'failed', deliverable: '',
      blockers: [en ? 'No marketing standards update was saved.' : '本次营销规则未保存。'],
      next_action: en ? 'Check the current rules and try again.' : '请核对当前规则后重试。' }, { language });
    const heading = en ? 'CMO saved marketing standards' : 'CMO 已保存营销规则';
    const terms = en ? 'Terms to avoid' : '对外文案禁用词';
    return taskResult({ outcome: 'completed', deliverable: [
      heading + ' (v' + rules.revision + ')', rules.naming, rules.voice, rules.style,
      rules.avoid.length && terms + ' · ' + rules.avoid.join(', '),
    ].filter(Boolean).join('\n') }, { language });
  }
  const saved = result.drafts ?? [];
  const single = singlePost(result);
  const worker = visibleWork(result.summary);
  const copies = [], blockers = [], next = [], sources = new Set(), visible = [];
  const steps = [en ? 'I delegated the work to the editorial team.' : '我把任务交给了内容团队。'];
  let count = 0, pending = false;
  for (const [index, row] of saved.entries()) {
    if (row.version !== row.currentVersion) {
      blockers.push(en ? 'A newer edition exists. Check the current queue.' : '稿件后来有修改，请查看队列里的最新正文。');
      continue;
    }
    if (single) {
      const reason = sensitive(row.topicReason ?? '') ? undefined : row.topicReason;
      const timing = postingContext({ ...row, topicReason: undefined }, language, Date.now());
      copies.push([row.body, reason, ...timing].filter(Boolean).join('\n\n'));
      const problem = imageProblem(row, en);
      if (problem) blockers.push(problem);
      count++;
      continue;
    }
    const { state, action, publish, review } = decision(row, language);
    const rejected = row.aiReview?.verdict === 'REJECT';
    const preview = row.status === 'needs_context';
    const label = saved.length > 1 ? (index + 1) + '. ' +
      ({ manual_reply: en ? 'X reply' : 'X 回复', original: en ? 'X post' : 'X 帖子',
        thread: en ? 'X thread' : 'X 串推', article: en ? 'X Article' : 'X 文章' }[row.kind] ?? row.kind) : '';
    if (row.sensitive || row.status === 'sensitive_review' || sensitive([row.title, row.body])) {
      blockers.push(en ? 'Sensitive content withheld for editorial review.' : '这版涉及敏感内容，暂不展示，请勿发布。');
      continue;
    }
    const warning = rejected ? (en ? '[Draft / Review failed. Do not post.]' : '[草稿 / 这版没通过审核，请勿发布]') :
      preview ? (en ? '[Preview / Do not post]' : '[预览稿 / 请勿直接发布]') :
      !publish && !review && row.status !== 'published' ? '[' + state + ']' : '';
    if (rejected) {
      blockers.push(...(row.aiReview.reasons?.length ? row.aiReview.reasons : [state]));
      next.push(en ? 'Revise the flagged claims and resubmit for review before posting.' : '请按审核意见核实并修改，再送审。');
    } else if (preview) {
      blockers.push(state);
      next.push(en ? 'Supply the original post URL to verify the target.' : '请补充原帖链接，以便核对发布对象。');
    } else {
      if (action) next.push(action);
      if (row.manualCard === 'unconfirmed' ||
          (row.aiReview?.verdict === 'PASS' && row.manualCard !== 'queued' && !publish && row.status !== 'published') || ['expired', 'paused', 'reconcile_pending'].includes(row.status)) blockers.push(state);
      if (row.status === 'editorial_review' && !review && !row.aiReview) pending = true;
    }
    if (!row.body) continue;
    count++;
    if (result.partnerPair) visible.push({ kind: row.kind, topicReason: row.topicReason && !sensitive(row.topicReason) ? row.topicReason : '' });
    const context = publish || review ? postingContext(row, language, Date.now()) : [row.topicReason];
    copies.push([[label, warning, row.title, row.body].filter(Boolean).join('\n'), ...context.filter(item => item && !sensitive(item))].filter(Boolean).join('\n\n'));
    if (row.sourceUrl && !sensitive(row.sourceUrl)) sources.add(row.sourceUrl);
    if (row.revisedAfterReview) steps.push(en ? 'I revised the draft after the first review.' : '初审退回后，我在原稿上做了修改。');
    if (!warning && !review) steps.push(state + (en ? '.' : '。'));
  }
  if (result.partnerPair) {
    const gaps = partnerGaps(visible, language);
    blockers.push(...gaps);
    if (gaps.length) next.push(en ? 'Complete the missing parts here before posting.' : '请先在本线程补齐缺少的部分，再考虑发布。');
  }
  const body = copies.join('\n\n');
  for (const source of sources) if (linkMissingFrom(body, source)) copies.push(source);
  if (count) steps.push(en ? `I verified ${count} saved draft${count === 1 ? '' : 's'}.` : `我核对了 ${count} 篇已保存的稿件。`);
  if (result.correctionRunId) steps.push(en ? 'I retried the missing save once.' : '首次未存稿后，我补试了一次。');
  // A reviewed post proves the copy exists, but other requested work can still be blocked.
  if (single && workerHasGap(worker)) {
    blockers.push(...(worker.blockers ?? []));
    if (worker.next_action) next.push(worker.next_action);
  }
  if (!single && worker && (!saved.length || (worker.outcome && count === saved.length))) {
    // Workers often repeat the saved copy alongside their advice. Keep the
    // verified edition once and never echo private editorial notes.
    const additions = worker.deliverable?.split(/\n{2,}/).filter(part => part.trim() && !body.includes(part.trim()) &&
      !saved.some(row => row.notes && part.includes(row.notes)) && !sensitive(part)).join('\n\n');
    if (additions) {
      const unsaved = !/^\[(?:未存稿|Unsaved draft)/.test(additions) && (result.errorCode === 'draft_not_saved' || result.expectedDrafts && !count);
      copies.push((unsaved ? (en ? '[Unsaved draft / Do not post]' : '[未存稿 / 请勿直接发布]') + '\n\n' : '') + additions);
    }
    steps.push(...(worker.execution_summary ?? []));
    blockers.push(...(worker.blockers ?? []));
    if (worker.next_action) next.push(worker.next_action);
  }
  const failure = {
    launch_unconfirmed: en ? 'I could not verify whether the editorial worker started.' : '未能确认编辑任务是否已启动。',
    followup_unavailable: en ? 'The editor has no confirmed return path. Check progress in this thread before retrying.' : '编辑任务的回传通道尚未确认，请先在本线程核对进度。',
    model_rate_limited: en ? 'The editorial model hit a usage limit.' : (count ? '编辑模型被限流。' : '编辑模型被限流，没有保存新稿。'),
    agent_runtime_failed: en ? (count ? 'The editorial worker stopped early.' : 'CMO stopped before saving a new draft.') : '编辑任务意外中断。',
    correction_unconfirmed: en ? 'I could not confirm the correction started.' : '未能确认补救任务是否已启动。',
    supplement_unconfirmed: en ? 'The follow-up has no confirmed result.' : '补充资料后的处理结果尚未确认。',
    draft_not_saved: en ? 'No draft was saved. Please retry the save in this thread.' : '编辑队列里没有这次的草稿，未能确认保存。',
    draft_batch_incomplete: en ? 'Part of the assignment is unfinished.' : '还有一部分没写完。',
    stalled_editorial_cutoff: en ? 'Editing stalled. Worker exit is unconfirmed.' : '编辑任务卡住了。我已停止它继续改稿，后台进程是否退出尚未确认。',
    worker_did_not_settle: en ? 'The worker timed out or stopped without a confirmed result.' : '子任务超时或异常结束，尚未确认最终结果。',
    supplement_exhausted: en ? 'An editor needs to review the remaining question.' : '补充资料后仍需编辑判断。',
    supplement_no_draft_change: en ? 'The supplement did not produce a revision.' : '补充资料后仍未完成修改。',
  }[result.errorCode];
  if (failure) blockers.push(failure);
  if (['launch_unconfirmed', 'correction_unconfirmed', 'supplement_unconfirmed', 'followup_unavailable', 'worker_did_not_settle'].includes(result.errorCode))
    next.push(en ? 'Check progress here before retrying. The worker may still be running.' : '请先在原线程核对进度，后台任务可能还在运行。');
  if (result.question) {
    blockers.push(en ? 'More information is needed.' : '仍缺少一项资料。');
    next.push(result.question);
  }
  if (result.status !== 'completed' && !blockers.length) blockers.push(en ? 'Part of the assignment is unfinished.' : '还有一部分没写完。');
  if (pending) steps.push(en ? 'Review is still pending.' : '稿子还没审完。');
  if (!single && result.status !== 'completed' && !next.length)
    next.push(en ? 'Retry the unfinished work in this thread.' : '请在这个线程重试尚未完成的部分。');
  return taskResult({ deliverable: copies.join('\n\n'), execution_summary: steps, blockers,
    outcome: result.status !== 'completed' ? 'failed' : worker?.outcome ?? (pending ? 'completed_with_warnings' : 'completed'),
    next_action: [...new Set(next)].join('\n') }, { language, expected: result.expectedDrafts, fulfilled: count });
}

export function delegateText(result, language = 'zh') {
  const en = language === 'en';
  if (result.status === 'accepted' && result.followup === 'on_settlement')
    return en ? 'I’ve started. I’ll reply here when it’s ready.' : '我已经开始写了，写好就回在这里。';
  if (result.status === 'accepted' && result.errorCode) return synthesize(delegateEnvelope(result, language), language);
  if (result.status === 'accepted' || result.outcome === 'running')
    return en ? 'I’ve started working. A thread follow-up is not confirmed.' : '我已开始处理，尚未确认后续能否回传。';
  const envelope = delegateEnvelope(result, language);
  if (singlePost(result)) {
    const worker = readWorkerResult(result.summary);
    const needsAction = result.question || (workerHasGap(worker) && worker.next_action);
    return [...new Set([envelope.deliverable, ...envelope.blockers, needsAction && envelope.next_action].filter(Boolean))].join('\n\n');
  }
  if (envelope.outcome === 'completed' && result.drafts?.some(row => decision(row, language).review))
    return [envelope.deliverable, envelope.next_action].filter(Boolean).join('\n\n');
  return synthesize(envelope, language);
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
