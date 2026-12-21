import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { audit, requireValue, transaction, withStore } from '../plugins/rein-cmo/state.mjs';
import { latestUpdate, previousWeek } from '../plugins/rein-cmo/weekly-updates.mjs';
import { broadcastPayload, sendBroadcast } from './lib/resend-broadcast.mjs';

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function render({ week, items }) {
  const subject = 'Rein Protocol Foundation | Weekly updates · Week of ' + week;
  const html = [
    '<h1>' + subject + '</h1>',
    ...items.map(item => `<h2>${escape(item.title)}</h2><p>${escape(item.summary)}</p>` +
      `<p><a href="${escape(item.sourceUrl)}">Source · ${item.date}</a></p>`),
    '<p>CMO Nori<br>Rein Protocol Foundation</p>',
    '<p>You subscribed to weekly updates. <a href="{{{RESEND_UNSUBSCRIBE_URL}}}">Unsubscribe</a></p>',
  ].join('\n');
  return { subject, html };
}

export async function weeklyEmail({ dbPath, audience, approval, apiKey, fetchImpl, now = new Date() }) {
  const { start: week } = previousWeek(now);
  const sending = approval !== undefined;
  const actor = 'host:uid:' + process.geteuid();
  const edition = withStore(dbPath, !sending, db => {
    requireValue(db, 'no_weekly_update');
    return transaction(db, sending, () => {
      const record = latestUpdate(db, week);
      const paused = Boolean(db.prepare('SELECT pauseReason FROM settings').get().pauseReason);
      const ready = !paused && !record.claim && record.outcome === 'success' && record.items.length > 0;
      const copy = record.items.length ? render(record) : null;
      const payload = copy && audience ? broadcastPayload(audience, copy) : null;
      const digest = ready && payload ? createHash('sha256').update(JSON.stringify({ record, payload })).digest('hex') : null;
      if (!sending) return { record, paused, copy, audience, digest };
      requireValue(ready && digest && digest === approval, 'weekly_send_blocked_or_changed');
      requireValue(typeof apiKey === 'string' && apiKey.trim(), 'weekly_key_missing');
      db.prepare('INSERT INTO weekly_broadcasts VALUES (?,?,?,?,?,NULL)')
        .run(week, record.runId, digest, actor, now.toISOString());
      audit(db, 'claim_weekly_broadcast', actor, now.toISOString(), 'Claimed weekly email', record.runId);
      return { payload, digest };
    });
  });
  if (!sending) return edition;
  const providerId = await sendBroadcast(edition.payload, apiKey, fetchImpl);
  withStore(dbPath, false, db => transaction(db, true, () => {
    const result = db.prepare('UPDATE weekly_broadcasts SET providerId=? WHERE week=? AND digest=? AND providerId IS NULL')
      .run(providerId, week, edition.digest);
    requireValue(result.changes === 1, 'weekly_receipt_unconfirmed');
  }));
  return { week, providerId, accepted: true, deliveryVerified: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, approval, ...extra] = process.argv.slice(2);
  const { NORI_CMO_DB: dbPath, NORI_WEEKLY_FROM: from, NORI_WEEKLY_SEGMENT: segmentId,
    NORI_WEEKLY_TOPIC: topicId, NORI_WEEKLY_RESEND_KEY: apiKey } = process.env;
  if (!dbPath || !isAbsolute(dbPath) || extra.length ||
      !(command === 'preview' && approval === undefined || command === 'send' && /^[a-f0-9]{64}$/.test(approval))) {
    console.error('Set NORI_CMO_DB and use preview or send <reviewed digest>.');
    process.exitCode = 2;
  } else {
    try {
      const audience = from || segmentId || topicId ? { from, segmentId, topicId } : undefined;
      console.log(JSON.stringify(await weeklyEmail({ dbPath, audience, approval, apiKey }), null, 2));
    } catch (error) {
      console.error(error.code ?? error.message);
      process.exitCode = 1;
    }
  }
}
