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

export function prepareReturn(dbPath, runId, source, route, workspaceId, entry, captured) {
  return withStore(dbPath, false, db => transaction(db, true, () => {
    db.exec(schema);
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
    changedAt = ?, slackReceipt = ? WHERE runId = ? AND state IN ('returned_to_main','unconfirmed')`)
    .run(new Date().toISOString(), messageId, runId));
}

export function saveReturnSummary(dbPath, runId, summary) {
  if (!summary) return;
  withStore(dbPath, false, db => db.prepare('UPDATE thread_returns SET summary = ? WHERE runId = ?')
    .run(summary, runId));
}

export function interruptedReturns(dbPath, afterRunId) {
  return withStore(dbPath, true, db => {
    if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='thread_returns'").get()) return [];
    return db.prepare(`SELECT * FROM thread_returns WHERE runId > ? AND
      (state = 'waiting' OR (bootId <> ? AND state IN ('foreground','foreground_untracked','returned_to_main','sending')))
      ORDER BY runId LIMIT 100`).all(afterRunId, bootId);
  });
}

export function returnStates(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='thread_returns'").get()) return new Map();
  return new Map(db.prepare('SELECT runId, state FROM thread_returns ORDER BY changedAt DESC LIMIT 100')
    .all().map(row => [row.runId, row.state]));
}
