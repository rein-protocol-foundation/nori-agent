import { createHash } from 'node:crypto';
import { previousWeek } from './weekly-updates.mjs';
import { HOUR, requireValue } from './state.mjs';

const has = (db, name) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const date = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});
const count = n => Number.isSafeInteger(n) && n >= 0;

function editFor(db, runId) {
  const row = has(db, 'weekly_thread_edits') &&
    db.prepare('SELECT proposal FROM weekly_thread_edits WHERE runId=? ORDER BY rowid DESC LIMIT 1').get(runId);
  return row ? JSON.parse(row.proposal) : null;
}

function pending(db, week, at) {
  const row = has(db, 'weekly_updates') && db.prepare(`SELECT u.runId,r.outcome,json_array_length(u.items) AS items
    FROM weekly_updates u JOIN runs r USING(runId) WHERE week=? ORDER BY u.rowid DESC LIMIT 1`).get(week);
  if (!row) return '本周还没有已保存的周报邮件或发送记录。';
  if (row.outcome !== 'success') return '本周周报起草任务尚未成功完成，没有发送记录。';
  if (!row.items) return '本周周报缺少可用素材，没有发送记录。';
  if (db.prepare('SELECT pauseReason FROM settings').get()?.pauseReason) return '运营已暂停，未发送本周周报。';
  const edit = editFor(db, row.runId);
  if (edit && !edit.letter) return '本周周报正在等修订稿，尚未发送。';
  const review = has(db, 'weekly_review_context') && db.prepare(`SELECT thread,afterTs,created,rejected
    FROM weekly_review_context c JOIN weekly_reviews USING(digest) WHERE runId=? ORDER BY c.rowid DESC LIMIT 1`).get(row.runId);
  if (!review?.thread || !review.afterTs || (edit && Number(edit.reply) > Number(review.afterTs))) {
    return '本周周报已存草稿，尚未确认提交审批，也没有发送记录。';
  }
  if (review.rejected) return '本周周报已拒绝发送。';
  if (Date.parse(at) - review.created >= 24 * HOUR) return '本周周报审批已过期，尚未发送。';
  return '本周周报已提交 Slack 审批，尚无发送记录。';
}

// The sender can attest to acceptance only. An operator may separately audit
// delivery against the exact set of provider receipts without exposing addresses.
function verifiedDelivery(db, row, ids, attempted) {
  const audit = db.prepare(`SELECT reason,at FROM audit WHERE target=? AND action='verify_weekly_delivery'
    ORDER BY sequence DESC LIMIT 1`).get(row.runId);
  if (!audit) return;
  const data = JSON.parse(audit.reason);
  const { delivered, bounced, suppressed, rejected, skipped } = data;
  if (data.digest !== row.digest || data.receipts !== createHash('sha256').update(JSON.stringify(ids.sort())).digest('hex') ||
      ![delivered, bounced, suppressed, rejected, skipped].every(count) ||
      delivered + bounced + suppressed !== ids.length || attempted !== ids.length + rejected) return;
  return `截至洛杉矶时间 ${date.format(new Date(audit.at))} 核对，${delivered} 封已送达，${bounced} 封退信，${suppressed} 封被抑制。另有 ${rejected} 个地址被拒绝，${skipped} 个跳过。`;
}

function broadcast(db, row) {
  const title = editFor(db, row.runId)?.letter?.subject || 'Rein Protocol Foundation | Weekly updates';
  const heading = `${date.format(new Date(row.claimedAt))}《${title}》`;
  const attempts = has(db, 'weekly_deliveries') ? db.prepare('SELECT providerId FROM weekly_deliveries WHERE digest=?').all(row.digest) : [];
  const ids = attempts.map(x => x.providerId).filter(Boolean);
  const saved = has(db, 'weekly_reports') && db.prepare('SELECT summary FROM weekly_reports WHERE digest=?').get(row.digest);
  const report = saved && JSON.parse(saved.summary);
  const verified = verifiedDelivery(db, row, ids, attempts.length);
  const accepted = ids.length ? `Resend 已受理 ${ids.length} 封。` : '尚无 Resend 受理回执。';
  if (report) {
    requireValue(report.accepted === ids.length && count(report.skipped), 'inconsistent_report');
    if (report.interrupted) {
      const { rejected, unconfirmed, remaining } = report;
      requireValue([rejected, unconfirmed, remaining].every(count), 'inconsistent_report');
      return heading + '发送中断。' + accepted + `拒绝 ${rejected}，结果待核对 ${unconfirmed}，未尝试 ${remaining}，跳过 ${report.skipped}。`;
    }
    requireValue(attempts.length === ids.length, 'inconsistent_report');
    return heading + (ids.length ? '已发送。' : '未发出。') + accepted +
      (verified || (report.skipped ? `跳过 ${report.skipped} 个地址。` : '') + (ids.length ? '实际送达数尚未核实。' : ''));
  }
  if (verified && ids.length) return heading + '已发送。' + accepted + verified;
  return heading + '已批准，尚未确认发送完成。' + accepted;
}

export function weeklyStatus(db, at, history) {
  const week = previousWeek(at).start;
  const rows = has(db, 'weekly_broadcasts') ? db.prepare(`SELECT week,runId,digest,claimedAt FROM weekly_broadcasts
    WHERE week=? OR ? ORDER BY claimedAt DESC LIMIT 5`).all(week, Number(history)) : [];
  const current = rows.find(row => row.week === week);
  const lines = ['本周周报邮件（洛杉矶时间）', current ? broadcast(db, current) : pending(db, week, at)];
  if (history) {
    const older = rows.filter(row => row !== current);
    if (older.length) lines.push('最近的其他发送记录', ...older.map(row => broadcast(db, row)));
    else lines.push(current ? '发送记录仅此一期。' : '没有历史发送记录。');
  }
  return lines.join('\n');
}
