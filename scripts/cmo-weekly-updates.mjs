import { checkCopy } from '../plugins/rein-cmo/marketing-standards.mjs';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { audit, requireValue, transaction, withStore } from '../plugins/rein-cmo/state.mjs';
import { latestUpdate, previousWeek } from '../plugins/rein-cmo/weekly-updates.mjs';
import { communityMembers, resendOptOuts, unsubscribeUrl } from './lib/weekly-members.mjs';
import { persistEdit, replyDecision, reviewedDraft, reviewRoots } from './lib/weekly-revisions.mjs';
import { issueDate, weeklyHtml } from './lib/weekly-layout.mjs';
import { communityPublisher, publicationPlan, publishCommunity, reviewPosts } from './lib/weekly-community.mjs';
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
    if (response.status === 422) throw Error('weekly_send_rejected_422');
    const receipt = await response.json();
    if (!response.ok || typeof receipt.id !== 'string' || !/^[\w-]{1,128}$/.test(receipt.id)) throw Error();
    return receipt.id;
  } catch (error) {
    if (error.message === 'weekly_send_rejected_422') throw error;
    throw Error('weekly_send_unconfirmed');
  }
}

// Retry only the aggregate Slack receipt. Delivery claims are never cleared.
async function flushReport(store, slack, digest) {
  if (!slack.report) return;
  const queued = store(false, db => {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='weekly_reports'").get()) return;
    return db.prepare('SELECT * FROM weekly_reports WHERE digest=? AND posted=0').get(digest);
  });
  if (!queued) return;
  requireValue(queued.scope === hash(slack.scope), 'weekly_report_scope_changed');
  await slack.report(queued.thread, JSON.parse(queued.summary));
  store(true, db => db.prepare('UPDATE weekly_reports SET posted=1 WHERE digest=?').run(digest));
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
  // templates. Decisions are read separately and never stored as letter content.
  const actions = [];
  const inspect = async (record, replies) => {
    const roots = store(false, db => reviewRoots(db, record));
    return roots.length ? slack.revision(roots, replies) : undefined;
  };
  if (!snapshot.paused && !snapshot.record.claim && snapshot.record.outcome === 'success') {
    const proposal = await inspect(snapshot.record, actions);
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
    if (record.claim) await flushReport(store, slack, record.claim.digest);
    return { status: record.claim ? 'claimed' : 'idle' };
  }
  requireValue(!paused && !record.claim &&
    record.outcome === 'success' && copy, 'weekly_send_blocked');
  const excluded = await resendOptOuts(options.unsubscribeKey, options.fetchImpl);
  const recipients = (await members.list()).filter(email => !excluded.has(email));
  requireValue(recipients.length > 0, 'weekly_no_subscribers');
  const plan = publicationPlan(options.publisher, record);
  const posts = !plan && record.community
    ? ['未配置社区频道，仅发送邮件。请管理员手动转发微信稿。', record.community.wechat]
    : reviewPosts(plan);
  const digest = hash(['thread-approval-v1', snapshot, recipients, slack.scope, ...(plan ? [plan] : [])]);
  // The initial post establishes who will receive the newsletter and which
  // template will wrap it. Plain text edits can then be approved immediately.
  const scope = hash([record.runId, recipients, slack.scope, from, footer,
    ...(plan ? [options.publisher.targets, plan.posts.map(p => p.title), Boolean(plan.wechat)] : []),
    weeklyHtml({ edit: { letter: { subject: '', body: '' } } }, null)]);
  const lines = record.edit ? [] : [
    `周报审批 · ${copy.subject}\n日期按实际发送日填写（洛杉矶时间）\n发件人 ${from}\n社区注册且仍订阅的邮箱共 ${recipients.length} 个。指定管理员请在本线程单独回复「审批通过」或「拒绝发送」。未改稿时也可用 ✅ 或 ❌。24 小时内有效。`,
    ...reviewCopy(record),
    'Warmly,\nCMO Nori\nRein Protocol Foundation\n' + footer,
    '仅供审核 · 基金会模板示例（非本期正文）\nhttps://www.rein-protocol.org/admin/email-templates#weekly-updates',
    ...record.body ? ['仅供审核 · 证据及缺口', ...record.items.map(item =>
      `${item.title} · ${item.date}\n${item.sourceUrl}\n${item.excerpt}`), ...(record.gaps ? [record.gaps] : [])] :
      ['仅供审核 · 证据及缺口\n' + record.items.map(item => item.excerpt).join('\n') + '\n' + record.gaps],
    ...posts,
    '本期编号 ' + digest.slice(0, 16),
  ];
  const checkEdition = db => checkCopy(db, [
    copy.subject, record.body,
    ...(record.body ? [] : record.items.flatMap(item => [item.title, item.summary])),
    ...(plan?.posts.map(post => post.title) ?? []), ...Object.values(record.community ?? {}),
  ]);
  const current = db => {
    checkEdition(db);
    requireValue(previousWeek(clock()).start === week && hash(read(db)) === hash(snapshot), 'weekly_edition_changed');
  };
  const review = store(true, db => {
    current(db);
    db.exec(`CREATE TABLE IF NOT EXISTS weekly_reviews (
      digest TEXT PRIMARY KEY, ts TEXT, created INTEGER NOT NULL, rejected INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS weekly_deliveries (
      digest TEXT NOT NULL, recipient TEXT NOT NULL, providerId TEXT UNIQUE, PRIMARY KEY(digest, recipient)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS weekly_review_context (
      digest TEXT PRIMARY KEY REFERENCES weekly_reviews(digest), runId TEXT NOT NULL,
      scope TEXT NOT NULL, thread TEXT, afterTs TEXT
    ) STRICT;`);
    const latest = db.prepare('SELECT * FROM weekly_review_context WHERE runId=? ORDER BY rowid DESC LIMIT 1').get(record.runId);
    const old = db.prepare('SELECT * FROM weekly_reviews WHERE digest=?').get(digest);
    if (old) {
      requireValue(latest?.digest === digest, 'weekly_review_superseded');
      return { ...old, ...latest };
    }
    requireValue(mode !== 'check', 'weekly_review_required');
    const edit = record.edit;
    const thread = edit?.thread ?? null;
    // The revision itself is the review surface. A changed audience/template
    // or a legacy thread needs a single inline notice to establish the scope.
    const afterTs = edit && latest?.thread === thread && latest.scope === scope && latest.afterTs
      ? edit.reply : null;
    const created = edit ? Math.floor(Number(edit.reply) * 1000) : now.getTime();
    db.prepare('INSERT INTO weekly_reviews(digest,created) VALUES (?,?)').run(digest, created);
    db.prepare('INSERT INTO weekly_review_context VALUES (?,?,?,?,?)').run(digest, record.runId, scope, thread, afterTs);
    if (afterTs) return { thread, afterTs, created };
  });
  if (!review) {
    const ts = record.edit ? await slack.notice(record.edit.thread, copy.subject, recipients.length, posts) : await slack.post(lines);
    store(true, db => {
      current(db);
      // Only top-level Slack messages are roots for conversations.replies.
      if (!record.edit) db.prepare('UPDATE weekly_reviews SET ts=? WHERE digest=?').run(ts, digest);
      db.prepare('UPDATE weekly_review_context SET thread=?, afterTs=? WHERE digest=?')
        .run(record.edit?.thread ?? ts, ts, digest);
    });
    return { status: 'pending', count: recipients.length };
  }
  if (plan && !plan.wechat) return { status: 'awaiting_community_copy' };
  if (review.rejected) return { status: 'rejected' };
  const valid = () => requireValue(review.thread && review.afterTs && clock().getTime() - review.created < 86400000 &&
    previousWeek(clock()).start === week, 'weekly_review_expired_or_unconfirmed');
  valid();
  if (mode === 'review') return { status: 'pending' };
  const draft = record.edit?.reply ?? review.thread;
  const reply = replyDecision(actions, review, draft);
  // Only the original, unchanged top-level post can be approved by reaction.
  const reaction = record.edit ? 'pending' : await slack.decision(review.thread, lines);
  const decision = reaction === 'rejected' ? reaction : reply?.decision ?? reaction;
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
  const fresh = [];
  requireValue(hash((await inspect(record, fresh)) ?? null) === hash(record.edit ?? null) &&
    hash(replyDecision(fresh, review, draft) ?? null) === hash(reply ?? null), 'weekly_edition_changed');
  if (!record.edit) requireValue(await slack.decision(review.thread, lines) === reaction, 'weekly_edition_changed');
  const sentAt = clock();
  const datedCopy = { ...copy, html: copy.html.replace('{{issueDate}}', issueDate(sentAt)) };
  const actor = 'slack:' + slack.scope.approver;
  store(true, db => {
    current(db);
    valid();
    requireValue(db.prepare('SELECT digest FROM weekly_review_context WHERE runId=? ORDER BY rowid DESC LIMIT 1')
      .get(record.runId)?.digest === digest, 'weekly_review_superseded');
    requireValue(db.prepare('SELECT rejected FROM weekly_reviews WHERE digest=?').get(digest).rejected === 0, 'weekly_rejected');
    db.prepare('INSERT INTO weekly_broadcasts VALUES (?,?,?,?,?,NULL)')
      .run(week, record.runId, digest, actor, sentAt.toISOString());
    audit(db, 'claim_weekly_broadcast', actor, clock().toISOString(), 'Approved on Slack ' + (reply?.ts ?? review.thread) + ' for ' + draft, record.runId);
  });
  let accepted = 0, skipped = 0;
  // A notification failure cannot cancel a verified approval or authorize a retry.
  if (slack.started) {
    try { await slack.started(review.thread, recipients.length); }
    catch { console.error('weekly_start_notice_failed'); }
  }
  const validateClaim = db => {
    checkEdition(db);
    valid();
    const latest = read(db);
    requireValue(!latest.paused && latest.record.runId === record.runId &&
      latest.record.claim?.digest === digest, 'weekly_run_changed');
  };
  const community = plan && Object.fromEntries(plan.posts.map(p => [p.platform, '未尝试']));
  const queueReport = error => store(true, db => {
    const { attempted, confirmed } = db.prepare(`SELECT count(*) AS attempted, count(providerId) AS confirmed
      FROM weekly_deliveries WHERE digest=?`).get(digest);
    const rejected = error?.message === 'weekly_send_rejected_422' ? 1 : 0;
    const result = { accepted: confirmed, skipped, deliveryVerified: false,
      ...(community && { community }),
      ...(error ? { interrupted: true, rejected, unconfirmed: attempted - confirmed - rejected,
        remaining: recipients.length - attempted - skipped } : {}) };
    db.exec(`CREATE TABLE IF NOT EXISTS weekly_reports (
      digest TEXT PRIMARY KEY, scope TEXT NOT NULL, thread TEXT NOT NULL, summary TEXT NOT NULL,
      posted INTEGER NOT NULL DEFAULT 0
    ) STRICT`);
    db.prepare('INSERT INTO weekly_reports(digest,scope,thread,summary) VALUES (?,?,?,?)')
      .run(digest, hash(slack.scope), review.thread, JSON.stringify({ ...result, wechat: record.community?.wechat }));
    audit(db, error ? 'interrupt_weekly_broadcast' : 'finish_weekly_broadcast',
      actor, clock().toISOString(), JSON.stringify(result), record.runId);
    return result;
  });
  try {
    if (plan) await publishCommunity(options.publisher, plan, store, digest, validateClaim, community);
    for (const email of recipients) {
      if (accepted) await delay(600);
      if (!await members.active(email)) { skipped++; continue; }
      const recipient = hash([digest, email]);
      store(true, db => {
        validateClaim(db);
        db.prepare('INSERT INTO weekly_deliveries VALUES (?,?,NULL)').run(digest, recipient);
      });
      const receipt = await deliver(datedCopy, email, 'weekly/' + recipient, options);
      store(true, db => db.prepare('UPDATE weekly_deliveries SET providerId=? WHERE digest=? AND recipient=?')
        .run(receipt, digest, recipient));
      accepted++;
    }
  } catch (error) {
    queueReport(error);
    try { await flushReport(store, slack, digest); }
    catch { console.error('weekly_receipt_pending'); }
    throw error;
  }
  const result = queueReport();
  await flushReport(store, slack, digest);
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
      if (services.slack) services.publisher = communityPublisher(env, services.slack);
      console.log(JSON.stringify(await weeklyEmail({ dbPath, mode, ...services }), null, 2));
    } catch (error) {
      console.error(/^weekly_[a-z_]+$/.test(error.message) ? error.message : 'weekly_operation_failed');
      process.exitCode = 1;
    }
  }
}
