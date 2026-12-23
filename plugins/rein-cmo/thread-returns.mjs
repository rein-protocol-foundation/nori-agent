import { transaction, withStore } from './state.mjs';

// This optional table is additive to the editorial store. A deployment rollback can
// continue to use the same database. Never persist the host's opaque session target.
// Instances loaded for tools and for the Gateway service share this process identity.
const bootId = `${process.pid}:${performance.timeOrigin}`;
const schema = `CREATE TABLE IF NOT EXISTS thread_returns (
  runId TEXT PRIMARY KEY, ownerSessionKey TEXT NOT NULL, ownerSessionId TEXT NOT NULL,
  accountId TEXT NOT NULL, channelId TEXT NOT NULL, threadId TEXT NOT NULL,
  requestRunId TEXT NOT NULL, senderId TEXT NOT NULL, workspaceId TEXT NOT NULL, agentId TEXT NOT NULL,
  revision TEXT, recoverable INTEGER NOT NULL, bootId TEXT NOT NULL,
  state TEXT NOT NULL, changedAt TEXT NOT NULL, summary TEXT, slackReceipt TEXT
) STRICT`;

const observationSchema = `CREATE TABLE IF NOT EXISTS cmo_return_observations (
  runId TEXT PRIMARY KEY, createdAt TEXT NOT NULL, flowId TEXT, condition TEXT, tool TEXT
) STRICT`;
const hasObservations = db => db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='cmo_return_observations'").get();

export function prepareReturn(dbPath, runId, source, route, workspaceId, entry, captured, language) {
  return withStore(dbPath, false, db => transaction(db, true, () => {
    db.exec(schema);
    db.exec(observationSchema);
    if (language) {
      db.exec('CREATE TABLE IF NOT EXISTS cmo_reply_languages (runId TEXT PRIMARY KEY, language TEXT NOT NULL) STRICT');
      db.prepare('INSERT OR IGNORE INTO cmo_reply_languages VALUES (?,?)').run(runId, language);
    }
    db.prepare('INSERT OR IGNORE INTO cmo_return_observations (runId,createdAt) VALUES (?,?)')
      .run(runId, new Date().toISOString());
    db.prepare(`INSERT INTO thread_returns VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
      ON CONFLICT(runId) DO NOTHING`).run(runId, source.sessionKey, source.sessionId, source.accountId,
      source.chatId, route?.threadId ?? '', source.runId, source.senderId, workspaceId, source.agentId, entry?.lifecycleRevision ?? null,
      captured && entry?.sessionId === source.sessionId ? 1 : 0, bootId,
      captured ? 'foreground' : 'foreground_untracked', new Date().toISOString());
  }));
}

export function moveReturn(dbPath, runId, from, to) {
  return withStore(dbPath, false, db => transaction(db, true, () => db.prepare(
    'UPDATE thread_returns SET state = ?, changedAt = ?, bootId = ? WHERE runId = ? AND state = ?'
  ).run(to, new Date().toISOString(), bootId, runId, from).changes === 1));
}

export function readThreadReturn(db, runId) {
  if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='thread_returns'").get()) return;
  return db.prepare('SELECT state, summary, slackReceipt FROM thread_returns WHERE runId=?').get(runId);
}

export function confirmReply(dbPath, runId, messageId) {
  withStore(dbPath, false, db => db.prepare(`UPDATE thread_returns SET state = 'slack_confirmed',
    changedAt = ?, slackReceipt = ? WHERE runId = ? AND state IN ('returned_to_main','unconfirmed','investigated_unconfirmed')`)
    .run(new Date().toISOString(), messageId, runId));
}

export function saveReturnSummary(dbPath, runId, summary) {
  if (summary === undefined) return;
  withStore(dbPath, false, db => db.prepare('UPDATE thread_returns SET summary = ? WHERE runId = ?')
    .run(summary, runId));
}

export function interruptedReturns(dbPath, afterRunId, overdueBefore) {
  return withStore(dbPath, true, db => {
    if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='thread_returns'").get()) return [];
    const withLanguage = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='cmo_reply_languages'").get();
    const withObservation = hasObservations(db);
    const started = withObservation ? 'COALESCE(r.startedAt, o.createdAt, t.changedAt)' : 'COALESCE(r.startedAt, t.changedAt)';
    const closeInspection = withObservation ? `o.condition IN ('active','unknown','paused','blocked') AND
      t.state IN ('slack_confirmed','host_delivered','continued')` : '0';
    return db.prepare(`SELECT t.*, ${withLanguage ? 'l.language' : 'NULL'} AS replyLanguage, ${started} AS startedAt, (${closeInspection}) AS closeInspection FROM thread_returns t LEFT JOIN runs r ON r.runId=t.runId
      ${withLanguage ? 'LEFT JOIN cmo_reply_languages l ON l.runId=t.runId' : ''}
      ${withObservation ? 'LEFT JOIN cmo_return_observations o ON o.runId=t.runId' : ''}
      WHERE t.runId > ? AND ((${closeInspection}) OR t.state = 'waiting' OR (bootId <> ? AND t.state IN ('foreground','foreground_untracked','returned_to_main','sending'))
        OR (${started} <= ? AND t.state IN ('unconfirmed','foreground','foreground_untracked','returned_to_main','sending')))
      ORDER BY t.runId LIMIT 100`).all(afterRunId, bootId, overdueBefore);
  });
}

export function returnStates(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='thread_returns'").get()) return new Map();
  return new Map(db.prepare('SELECT runId, state FROM thread_returns ORDER BY changedAt DESC LIMIT 100')
    .all().map(row => [row.runId, row.state]));
}

export function moveProgressNotice(dbPath, runId, from, to) {
  return withStore(dbPath, false, db => transaction(db, true, () => {
    db.exec('CREATE TABLE IF NOT EXISTS cmo_progress_notices(runId TEXT PRIMARY KEY, state TEXT NOT NULL) STRICT');
    if (from === 'waiting') return db.prepare(`INSERT OR IGNORE INTO cmo_progress_notices
      SELECT runId, ? FROM thread_returns WHERE runId=? AND state='waiting'`).run(to, runId).changes === 1;
    return db.prepare('UPDATE cmo_progress_notices SET state=? WHERE runId=? AND state=?').run(to, runId, from).changes === 1;
  }));
}

export function recordInvestigation(dbPath, row, { flowId, condition, tool }) {
  withStore(dbPath, false, db => transaction(db, true, () => {
    db.exec(observationSchema);
    db.prepare(`INSERT INTO cmo_return_observations (runId,createdAt,flowId,condition,tool) VALUES (?,?,?,?,?)
      ON CONFLICT(runId) DO UPDATE SET flowId=excluded.flowId, condition=excluded.condition, tool=excluded.tool`)
      .run(row.runId, row.startedAt, flowId, condition, tool ?? null);
  }));
}

export function runInvestigations(db, runs) {
  if (!hasObservations(db)) return;
  const query = db.prepare('SELECT flowId, condition, tool FROM cmo_return_observations WHERE runId=? AND flowId IS NOT NULL');
  for (const run of runs) {
    const observation = query.get(run.runId);
    if (observation) run.investigation = { ...observation };
  }
}
