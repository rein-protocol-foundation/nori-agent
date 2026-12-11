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

export function cmoPage(report) {
  const content = [
    table('编辑队列', ['稿件', '类别', '版本', '进度', '原因', '发布回执'], report.drafts.map(d =>
      [d.body, d.kind, d.version, d.status, d.reason, d.publishedUrl])),
    table('选题线索', ['帖子', '来源', '项目证据', '处理状态', '跳过原因'], (report.leads ?? []).map(l =>
      [l.body, l.url, l.projectEvidence, l.status, l.skipReason])),
    table('传播效果', ['帖子 ID', '测量窗口', '采样时间', '曝光', '互动', '点击', '有效回复'], report.metrics.map(m =>
      [m.postId, m.window, localTime(m.sampledAt), m.impressions, m.engagements, m.clicks, m.substantiveReplies])),
    table('待采样', ['帖子 ID', '缺失窗口', '发布时间'], (report.dueMetrics ?? []).map(m =>
      [m.postId, m.window, localTime(m.publishedAt)])),
    table('运行与异常', ['任务', '开始时间', '运行毫秒', '结果', '异常', '输入 token', '其中缓存', '输出 token'], report.runs.map(r =>
      [r.job, localTime(r.startedAt), r.durationMs, r.outcome, r.errorCode, r.usage?.input, r.usage?.cached, r.usage?.output])),
    table('每周运营实验', ['周', '实验', '假设', '成功指标', '观察'], report.weekly.map(w =>
      [w.week, w.experiment, w.hypothesis, w.successMeasure, w.evidence])),
    table('监督记录', ['时间', '操作者', '操作', '对象', '原因'], (report.audit ?? []).map(a =>
      [localTime(a.at), a.actor, a.action, a.target, a.reason])),
  ].join('');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>CMO 运营 · Nori</title><link rel="stylesheet" href="/_dashboard/style.css"></head><body><div class="shell"><main class="cmo-report">' +
    '<a href="/apps">返回应用</a><h1>CMO 运营</h1><p>最近一次采集 · ' +
    escapeHtml(localTime(report.scans?.[0]?.importedAt) ?? '暂无记录') + '</p><p>后台连接 · ' + escapeHtml(report.connection) +
    '</p><p>发行 · ' + (report.paused ? '已暂停 ' + escapeHtml(report.pauseReason ?? '') : '未暂停') +
    '</p><p>最近成功 · ' + escapeHtml(localTime(report.lastSuccessAt) ?? '暂无记录') + '</p>' + content + '</main></div></body></html>';
}
