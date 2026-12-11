import { closeSync, lstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  CREATE TABLE settings (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    accountId TEXT, pauseReason TEXT
  ) STRICT;
  INSERT INTO settings (singleton) VALUES (1);
  CREATE TABLE sources (
    sourceUrl TEXT PRIMARY KEY, expiresAt TEXT, revoked INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE scans (
    accountId TEXT NOT NULL, source TEXT NOT NULL, cursor TEXT, importedAt TEXT NOT NULL,
    priorCursor TEXT, batchDigest TEXT NOT NULL,
    PRIMARY KEY (accountId, source)
  ) STRICT;
  CREATE TABLE leads (
    accountId TEXT NOT NULL, postId TEXT NOT NULL, post TEXT NOT NULL,
    projectUrl TEXT, projectEvidence TEXT, skipReason TEXT, importedAt TEXT NOT NULL,
    PRIMARY KEY (accountId, postId)
  ) STRICT;
  CREATE TABLE drafts (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, accountId TEXT, parentPostId TEXT,
    currentVersion INTEGER NOT NULL, approvedVersion INTEGER, updatedAt TEXT NOT NULL,
    FOREIGN KEY (accountId, parentPostId) REFERENCES leads (accountId, postId)
  ) STRICT;
  CREATE TABLE draft_versions (
    draftId TEXT NOT NULL REFERENCES drafts (id), version INTEGER NOT NULL, edition TEXT NOT NULL,
    actor TEXT NOT NULL, reason TEXT NOT NULL, createdAt TEXT NOT NULL,
    PRIMARY KEY (draftId, version)
  ) STRICT;
  CREATE TABLE publications (
    id TEXT PRIMARY KEY, draftId TEXT NOT NULL, version INTEGER NOT NULL,
    accountId TEXT NOT NULL, state TEXT NOT NULL, claimedAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    postId TEXT UNIQUE, publishedAt TEXT, url TEXT, errorCode TEXT, retryAt TEXT, verification TEXT,
    FOREIGN KEY (draftId, version) REFERENCES draft_versions (draftId, version)
  ) STRICT;
  CREATE UNIQUE INDEX one_publication_per_draft ON publications (draftId)
    WHERE state IN ('reconcile_pending', 'published');
  CREATE INDEX publication_draft_history ON publications (draftId, claimedAt);
  CREATE TABLE runs (
    runId TEXT PRIMARY KEY, job TEXT NOT NULL, actor TEXT NOT NULL, outcome TEXT NOT NULL,
    startedAt TEXT NOT NULL, leaseUntil TEXT NOT NULL, finishedAt TEXT, durationMs INTEGER,
    errorCode TEXT, usage TEXT NOT NULL
  ) STRICT;
  CREATE TABLE metrics (
    postId TEXT NOT NULL REFERENCES publications (postId), window TEXT NOT NULL,
    sampledAt TEXT NOT NULL, sample TEXT NOT NULL, PRIMARY KEY (postId, window)
  ) STRICT;
  CREATE TABLE weekly (
    week TEXT PRIMARY KEY, report TEXT NOT NULL, actor TEXT NOT NULL, updatedAt TEXT NOT NULL
  ) STRICT;
  CREATE TABLE audit (
    sequence INTEGER PRIMARY KEY, action TEXT NOT NULL, actor TEXT NOT NULL, target TEXT,
    version INTEGER, reason TEXT NOT NULL, at TEXT NOT NULL
  ) STRICT;
  PRAGMA user_version = 1;
`;

export function transaction(db, write, handler) {
  db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const result = handler();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function withStore(path, readOnly, handler) {
  if (!readOnly) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    try {
      closeSync(openSync(path, 'wx', 0o600));
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  let info;
  try {
    info = lstatSync(path);
  } catch (error) {
    if (readOnly && error.code === 'ENOENT') return handler(null);
    throw error;
  }
  if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o037) !== 0) {
    throw new CmoError('invalid_state_file', 'The CMO database must be a private regular file');
  }
  const db = new DatabaseSync(path, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const version = () => db.prepare('PRAGMA user_version').get().user_version;
    if (readOnly && version() === 0) return handler(null);
    if (!readOnly && version() < 2) {
      transaction(db, true, () => {
        if (version() === 0) db.exec(SCHEMA);
        if (version() === 1) db.exec(`
          ALTER TABLE sources ADD COLUMN title TEXT;
          ALTER TABLE sources ADD COLUMN summary TEXT;
          PRAGMA user_version = 2;
        `);
      });
    }
    if (version() !== 1 && version() !== 2) throw new CmoError('unsupported_schema', 'Unsupported CMO database schema');
    return handler(db);
  } finally {
    db.close();
  }
}

export class CmoError extends Error {
  constructor(code, message = code) {
    super(message);
    this.code = code;
  }
}

export function requireValue(ok, code, message) {
  if (!ok) throw new CmoError(code, message);
}

export function text(value, name, max = 1000) {
  requireValue(typeof value === 'string' && value.trim() && value.length <= max && !value.includes('\0'),
    'invalid_input', `${name} must be nonempty text up to ${max} characters`);
  return value;
}

export function digitalId(value, name) {
  requireValue(typeof value === 'string' && /^[1-9]\d{0,29}$/.test(value),
    'invalid_input', `${name} must be a decimal ID string`);
  return value;
}

export function timestamp(value, name) {
  requireValue(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    && Number.isFinite(Date.parse(value)), 'invalid_input', `${name} must be an ISO timestamp with a timezone`);
  return new Date(value).toISOString();
}

export function httpsUrl(value, name) {
  const string = text(value, name, 2000);
  let url;
  try {
    url = new URL(string);
  } catch {
    throw new CmoError('invalid_input', `${name} must be an HTTPS URL`);
  }
  requireValue(url.protocol === 'https:' && !url.username && !url.password, 'invalid_input', `${name} must be an HTTPS URL`);
  return url.href;
}

export function count(value, name) {
  if (value == null) return null;
  requireValue(Number.isSafeInteger(value) && value >= 0, 'invalid_input', `${name} must be a non-negative integer`);
  return value;
}

const laDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const HOUR = 3_600_000;

export function monday(at) {
  const date = new Date(`${laDate.format(new Date(at))}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function audit(db, action, actor, at, reason, target = null, version = null) {
  db.prepare('INSERT INTO audit (action, actor, target, version, reason, at) VALUES (?,?,?,?,?,?)')
    .run(action, actor, target, version, reason, at);
}
