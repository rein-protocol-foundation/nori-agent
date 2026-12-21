import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { audit, requireValue, transaction, withStore } from '../plugins/rein-cmo/state.mjs';
import { latestUpdate, previousWeek } from '../plugins/rein-cmo/weekly-updates.mjs';
import { communityMembers, resendOptOuts, unsubscribeUrl } from './lib/weekly-members.mjs';
import { persistEdit, reviewedDraft, reviewRoots } from './lib/weekly-revisions.mjs';
import { issueDate, weeklyHtml } from './lib/weekly-layout.mjs';
import { slackReview } from './lib/weekly-slack.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const from = 'Nori <nori@rein-protocol.org>';
const footer = 'You registered for Rein community updates. Unsubscribe from community emails';

function render(record, at) {
  const subject = record.edit?.letter?.subject ?? 'Rein Protocol Foundation | Weekly updates';
  return { from, subject, html: weeklyHtml(record, at) };
}

function reviewCopy({ body, items }) {
  if (!body) return items.map(item => `${item.title}\n${item.summary}\nSource · ${item.date}\n${item.sourceUrl}`);
  const text = 'Hi everyone,\n\n' + body;
  if (text.length <= 3000) return [text];
  // Only five legacy summaries can overflow one Slack section. Keep the
  // last summary intact, with no change to the approved email itself.
  const last = items.at(-1).summary;
  return [text.slice(0, -last.length - 1), last];
}

async function deliver(copy, email, id, { apiKey, unsubscribeKey, fetchImpl = globalThis.fetch }) {
  const link = unsubscribeUrl(email, unsubscribeKey);
  try {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json', 'Idempotency-Key': id },
      body: JSON.stringify({ ...copy, to: [email], html: copy.html.replace('{{unsubscribe}}', link),
        headers: { 'List-Unsubscribe': '<' + link + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }),
    });
    const receipt = await response.json();
    if (!response.ok || typeof receipt.id !== 'string' || !/^[\w-]{1,128}$/.test(receipt.id)) throw Error();
    return receipt.id;
  } catch {
    throw Error('weekly_send_unconfirmed');
  }
}

// No caller-supplied approval, recipient, timestamp or draft hash is accepted by the CLI.
export async function weeklyEmail(options) {
  const { dbPath, members, slack, mode = 'preview', clock = () => new Date(), delay = sleep } = options;
  const now = clock();
  const { start: week } = previousWeek(now);
  const store = (write, fn) => withStore(dbPath, !write, db => {
    requireValue(db, 'no_weekly_update');
    return transaction(db, write, () => fn(db));
  });
  const read = db => {
    const record = reviewedDraft(db, latestUpdate(db, week));
    const paused = Boolean(db.prepare('SELECT pauseReason FROM settings').get().pauseReason);
    return { record, paused, copy: record.items.length && (!record.edit || record.edit.letter) ? render(record, mode === 'preview' ? record.claim?.claimedAt ?? now : null) : null };
  };
  let snapshot;
  try { snapshot = store(false, read); } catch (error) {
    if (mode === 'tick' && error.code === 'no_weekly_update') return { status: 'idle' };
    throw error;
  }
  if (mode === 'preview') return snapshot;
  requireValue(['review', 'check', 'tick'].includes(mode), 'weekly_send_blocked');
  // Read every card for this run BEFORE selecting a digest, including replaced
  // templates. A reply is only a proposal and cannot approve a previous card.
  const inspect = async record => {
    const roots = store(false, db => reviewRoots(db, record));
    return roots.length ? slack.revision(roots) : undefined;
  };
  if (!snapshot.paused && !snapshot.record.claim && snapshot.record.outcome === 'success') {
    const proposal = await inspect(snapshot.record);
    if (hash(proposal ?? null) !== hash(snapshot.record.edit ?? null)) {
      snapshot = store(true, db => {
        requireValue(hash(read(db)) === hash(snapshot) && previousWeek(clock()).start === week, 'weekly_edition_changed');
        persistEdit(db, snapshot.record, proposal, clock().toISOString());
        return read(db);
      });
      if (!proposal.letter && slack.hold) await slack.hold(proposal.thread);
    }
    if (snapshot.record.edit && !snapshot.record.edit.letter) return { status: 'awaiting_revision' };
  }
  const { record, copy, paused } = snapshot;
  if (mode === 'tick' && (paused || record.claim || !copy || record.outcome !== 'success')) {
    return { status: record.claim ? 'claimed' : 'idle' };
  }
  requireValue(!paused && !record.claim &&
    record.outcome === 'success' && copy, 'weekly_send_blocked');
  const excluded = await resendOptOuts(options.unsubscribeKey, options.fetchImpl);
  const recipients = (await members.list()).filter(email => !excluded.has(email));
  requireValue(recipients.length > 0, 'weekly_no_subscribers');
  const digest = hash([snapshot, recipients, slack.scope]);
  const lines = record.edit ? [
    `周报修订版 · ${copy.subject}\n日期按实际发送日填写（洛杉矶时间）\n发件人 ${from}\n收件人 ${recipients.length} 位。此前审批卡已失效。请只在本卡用 ✅ 批准或 ❌ 拒绝，24 小时内有效。`,
    'Hi everyone,\n\n' + record.body + '\n\nNori',
    footer,
    '仅供审核 · 模板示例 https://www.rein-protocol.org/admin/email-templates#weekly-updates',
    '仅供审核 · 参考资料，不随邮件发送',
    ...record.items.map(item => item.title + '\n' + item.sourceUrl),
    '本期编号 ' + digest.slice(0, 16),
  ] : [
    `周报审批 · ${copy.subject}\n日期按实际发送日填写（洛杉矶时间）\n发件人 ${from}\n社区注册且仍订阅的邮箱共 ${recipients.length} 个。仅指定管理员可用 ✅ 批准本期发送，❌ 拒绝。24 小时内有效。`,
    ...reviewCopy(record),
    'Warmly,\nCMO Nori\nRein Protocol Foundation\n' + footer,
    '仅供审核 · 基金会模板示例（非本期正文）\nhttps://www.rein-protocol.org/admin/email-templates#weekly-updates',
    ...record.body ? ['仅供审核 · 证据及缺口', ...record.items.map(item =>
      `${item.title} · ${item.date}\n${item.sourceUrl}\n${item.excerpt}`), ...(record.gaps ? [record.gaps] : [])] :
      ['仅供审核 · 证据及缺口\n' + record.items.map(item => item.excerpt).join('\n') + '\n' + record.gaps],
    '本期编号 ' + digest.slice(0, 16),
  ];
  const current = db => {
    requireValue(previousWeek(clock()).start === week && hash(read(db)) === hash(snapshot), 'weekly_edition_changed');
  };
  const review = store(true, db => {
    current(db);
    db.exec(`CREATE TABLE IF NOT EXISTS weekly_reviews (
      digest TEXT PRIMARY KEY, ts TEXT, created INTEGER NOT NULL, rejected INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS weekly_deliveries (
      digest TEXT NOT NULL, recipient TEXT NOT NULL, providerId TEXT UNIQUE, PRIMARY KEY(digest, recipient)
    ) STRICT;`);
    const old = db.prepare('SELECT * FROM weekly_reviews WHERE digest=?').get(digest);
    if (old) return old;
    requireValue(mode !== 'check', 'weekly_review_required');
    db.prepare('INSERT INTO weekly_reviews(digest,created) VALUES (?,?)').run(digest, now.getTime());
  });
  if (!review) {
    const ts = await slack.post(lines);
    store(true, db => {
      current(db);
      db.prepare('UPDATE weekly_reviews SET ts=? WHERE digest=?').run(ts, digest);
    });
    return { status: 'pending', count: recipients.length };
  }
  if (review.rejected) return { status: 'rejected' };
  const valid = () => requireValue(review.ts && clock().getTime() - review.created < 86400000 &&
    previousWeek(clock()).start === week, 'weekly_review_expired_or_unconfirmed');
  valid();
  if (mode === 'review') return { status: 'pending' };
  const decision = await slack.decision(review.ts, lines);
  if (decision === 'rejected') {
    store(true, db => db.prepare('UPDATE weekly_reviews SET rejected=1 WHERE digest=?').run(digest));
    return { status: 'rejected' };
  }
  if (decision !== 'approved') return { status: 'pending' };
  requireValue(options.apiKey?.trim() && /^[a-f0-9]{64}$/i.test(options.unsubscribeKey), 'weekly_credentials_missing');
  // Confirm that the production site understands this sender's key. GET never unsubscribes.
  const probe = await (options.fetchImpl ?? globalThis.fetch)(unsubscribeUrl('check@example.invalid', options.unsubscribeKey),
    { redirect: 'error', signal: AbortSignal.timeout(10000) });
  requireValue(probe.ok && (await probe.text()).includes('name="confirm" value="yes"'), 'weekly_unsubscribe_unavailable');
  // A new edit may have arrived while checking the reaction or unsubscribe page.
  requireValue(hash((await inspect(record)) ?? null) === hash(record.edit ?? null), 'weekly_edition_changed');
  const sentAt = clock();
  const datedCopy = { ...copy, html: copy.html.replace('{{issueDate}}', issueDate(sentAt)) };
  const actor = 'slack:' + slack.scope.approver;
  store(true, db => {
    current(db);
    valid();
    requireValue(db.prepare('SELECT rejected FROM weekly_reviews WHERE digest=?').get(digest).rejected === 0, 'weekly_rejected');
    db.prepare('INSERT INTO weekly_broadcasts VALUES (?,?,?,?,?,NULL)')
      .run(week, record.runId, digest, actor, sentAt.toISOString());
    audit(db, 'claim_weekly_broadcast', actor, clock().toISOString(), 'Approved on Slack ' + review.ts, record.runId);
  });
  let accepted = 0;
  for (const email of recipients) {
    if (accepted) await delay(600);
    if (!await members.active(email)) continue;
    const recipient = hash([digest, email]);
    store(true, db => {
      valid();
      const latest = read(db);
      requireValue(!latest.paused && latest.record.runId === record.runId &&
        latest.record.claim?.digest === digest, 'weekly_run_changed');
      db.prepare('INSERT INTO weekly_deliveries VALUES (?,?,NULL)').run(digest, recipient);
    });
    const receipt = await deliver(datedCopy, email, 'weekly/' + recipient, options);
    store(true, db => db.prepare('UPDATE weekly_deliveries SET providerId=? WHERE digest=? AND recipient=?')
      .run(receipt, digest, recipient));
    accepted++;
  }
  store(true, db => audit(db, 'finish_weekly_broadcast', actor, clock().toISOString(),
    'Resend accepted ' + accepted + ', skipped ' + (recipients.length - accepted), record.runId));
  const result = { accepted, skipped: recipients.length - accepted, deliveryVerified: false };
  if (slack.report) await slack.report(review.ts, result);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...extra] = process.argv.slice(2);
  const env = process.env;
  const dbPath = env.NORI_CMO_DB;
  if (!dbPath || !isAbsolute(dbPath) || extra.length || !['preview', 'review', 'check', 'tick'].includes(mode)) {
    console.error('Set NORI_CMO_DB and use preview, review, check or tick.');
    process.exitCode = 2;
  } else {
    try {
      const services = mode === 'preview' ? {} : {
        members: communityMembers({ callerId: env.REIN_AGENT_CALLER_ID, credential: env.REIN_AGENT_CREDENTIAL,
          workspace: env.NORI_WEEKLY_WORKSPACE, channel: env.NORI_WEEKLY_CHANNEL }),
        slack: slackReview({ token: env.NORI_WEEKLY_SLACK_TOKEN, workspace: env.NORI_WEEKLY_WORKSPACE,
          channel: env.NORI_WEEKLY_CHANNEL, approver: env.NORI_WEEKLY_APPROVER }),
        apiKey: env.NORI_WEEKLY_RESEND_KEY, unsubscribeKey: env.COMMUNITY_UNSUBSCRIBE_KEY,
      };
      console.log(JSON.stringify(await weeklyEmail({ dbPath, mode, ...services }), null, 2));
    } catch (error) {
      console.error(/^weekly_[a-z_]+$/.test(error.message) ? error.message : 'weekly_operation_failed');
      process.exitCode = 1;
    }
  }
}
