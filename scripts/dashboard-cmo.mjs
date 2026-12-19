import { creditText } from '../plugins/rein-cmo/attribution.mjs';
import { escapeHtml } from "./dashboard-pages.mjs";

const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", month: "short", day: "numeric",
  hour: "2-digit", minute: "2-digit", timeZoneName: "short",
});
function localTime(value) {
  const date = value == null ? null : new Date(value);
  return date && Number.isFinite(date.getTime()) ? timeFormat.format(date) : null;
}
function table(title, headers, rows) {
  const heading = '<h2>' + title + '</h2>';
  if (!rows.length) return heading + '<p>暂无记录</p>';
  const body = rows.map(row => '<tr>' + row.map(value =>
    '<td>' + escapeHtml(value ?? '未知') + '</td>').join('') + '</tr>').join('');
  return heading + '<div class="scroll"><table><thead><tr>' +
    headers.map(label => '<th scope="col">' + label + '</th>').join('') +
    '</tr></thead><tbody>' + body + '</tbody></table></div>';
}

const states = {
  original: '原创', trend_reply: '热点回复', published: '已核验发布', reconcile_pending: '等待核对回执',
  format_pending: '待支持的格式', manual_reply: '人工回复', manual_only: '等待手动发布', ready_to_publish: '等待手动发布', editorial_review: '待审稿', scheduled: '已排期',
  account_not_bound: '尚未绑定账号', account_bound: '账号已绑定', paused: '已暂停', expired: '已过期', sensitive_review: '敏感内容待审',
  lead_not_ready: '线索待核实', retry_later: '等待重试时间',
  success: '成功', failed: '失败', running: '运行中', interrupted: '已中断',
  foreground: '等待编辑结果', foreground_untracked: '等待本轮结果', waiting: '等待回到原线程',
  returned_to_main: '已交给 Main', sending: '正在回报', slack_confirmed: '已取得 Slack 消息回执', host_delivered: '宿主已确认送达',
  investigated_unconfirmed: '已排查，原线程送达仍待核对', continued: '已收到补充', needs_input: '等待成员补充',
  unconfirmed: '请核对原线程', original_session_unavailable: '原会话已不可用', authority_unavailable: '频道权限不可用',
  needs_context: '缺少上下文', needs_project: '待关联项目', skipped: '已跳过', ready: '已关联项目',
};
function stateLabel(value) {
  return Object.hasOwn(states, value) ? states[value] : value;
}

function investigationLabel(observation) {
  if (!observation) return;
  const labels = { active: '子任务执行异常：已超时，仍在运行', unknown: '子任务执行异常：无法确认是否仍在运行',
    paused: '子任务执行异常：已暂停', blocked: '子任务执行异常：遇到阻碍', fenced: '子任务执行异常：已停止继续改稿',
    needs_input: '等待成员补充', result_recovered: '已找回结果', delivery_unconfirmed: '送达仍待核对' };
  return [labels[observation.condition], observation.tool].filter(Boolean).join(' · ');
}

export function cmoPage(report, now = Date.now()) {
  const handoff = { queued: '审稿通过，等待交稿', sent: '已交稿，等待手动发布', unconfirmed: '卡片送达待核对' };
  function progress(draft) {
    if (draft.publication?.verification === 'owner_reported') return '已发布（负责人报告）';
    if (draft.status === 'editorial_review' && draft.manualCard) return handoff[draft.manualCard] ?? stateLabel(draft.status);
    return stateLabel(draft.status);
  }
  const accountAccess = stateLabel(report.connection);
  const content = [
    table('编辑队列', ['稿件 ID', '正文', '署名', '来源', '类别', '版本', '进度', '异常', '发布回执'], report.drafts.map(d =>
      [d.id, d.body, creditText(d.credits), d.sourceUrl, stateLabel(d.kind), d.version, progress(d), d.publication?.errorCode, d.publishedUrl])),
    table('选题线索', ['帖子', '来源', '项目证据', '处理状态', '跳过原因'], (report.leads ?? []).map(l =>
      [l.body, l.url, l.projectEvidence, stateLabel(l.status), l.skipReason])),
    table('采集覆盖', ['来源', '最近批次', '此后缺少采集的完整小时数'], (report.scans ?? []).map(s =>
      [s.source, localTime(s.importedAt), Math.max(0, Math.floor((now - Date.parse(s.importedAt)) / 3600000))])),
    table('公开帖子指标', ['帖子 ID', '窗口', '公开浏览', '点赞', '转发', '回复', '引用', '收藏'], report.metrics.map(m =>
      [m.postId, m.window, m.publicViews, m.likes, m.reposts, m.replies, m.quotes, m.bookmarks])),
    table('参与和归因', ['帖子 ID', '窗口', '可归因访问', '外部参与者', '回访参与者', '数据来源'], report.metrics.map(m =>
      [m.postId, m.window, m.attributableVisits, m.outsideParticipants, m.returningParticipants, [m.source, ...(m.supplements ?? []).map(s => s.source)].filter(Boolean).join(' · ') || null])),
    table('传播效果', ['帖子 ID', '测量窗口', '采样时间', '曝光', '互动', '点击', '有效回复'], report.metrics.map(m =>
      [m.postId, m.window, localTime(m.sampledAt), m.impressions, m.engagements, m.clicks, m.substantiveReplies])),
    table('待采样', ['帖子 ID', '缺失窗口', '发布时间'], (report.dueMetrics ?? []).map(m =>
      [m.postId, m.window, localTime(m.publishedAt)])),
    table('CMO 路由用量', ['路由', '已记录调用', '缺少调用明细的运行', '输入 token', '其中缓存', '输出 token'],
      (report.routeUsage ?? []).map(row => [row.route, row.calls, row.unmeteredRuns ?? 0, row.input, row.cached, row.output])),
    table('运行与异常', ['任务', '开始时间', '运行毫秒', '结果', '频道回报', '异常', '输入 token', '其中缓存', '输出 token'], report.runs.map(r =>
      [r.job, localTime(r.startedAt), r.durationMs, stateLabel(r.outcome), stateLabel(r.returnState) ?? '—', [r.errorCode, investigationLabel(r.investigation)].filter(Boolean).join(' · ') || null, r.usage?.input, r.usage?.cached, r.usage?.output])),
    table('每周运营实验', ['周', '负责人报告', '已核验发布', '上轮结果', '实验', '假设', '成功指标', '证据'], report.weekly.map(w =>
      [w.week, w.ownerReported, w.verified, w.previousOutcome, w.experiment, w.hypothesis, w.successMeasure, w.evidence])),
    table('监督记录', ['时间', '操作者', '操作', '对象', '原因'], (report.audit ?? []).map(a =>
      [localTime(a.at), a.actor, a.action, a.target, a.reason])),
  ].join('');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>CMO 运营 · Nori</title><link rel="stylesheet" href="/_dashboard/style.css"></head><body><div class="shell"><main class="cmo-report">' +
    '<a href="/apps">返回应用</a><h1>CMO 运营</h1><p>基金会账号 ID · ' + escapeHtml(report.accountId ?? '待绑定') + '</p><p>最近一次采集 · ' +
    escapeHtml(localTime(report.lastScanAt) ?? '暂无记录') + '</p><p>账号操作 · ' + escapeHtml(accountAccess) + '（本次查看未检查登录）' +
    '</p><p>CMO 任务与发行 · ' + (report.paused ? '已暂停 ' + escapeHtml(report.pauseReason ?? '') : '未暂停') +
    '</p><p>最近成功 · ' + escapeHtml(localTime(report.lastSuccessAt) ?? '暂无记录') + '</p>' + content + '</main></div></body></html>';
}
