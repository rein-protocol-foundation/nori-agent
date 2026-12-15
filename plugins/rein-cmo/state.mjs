import { closeSync, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync } from 'node:fs';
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

function databaseGroup() {
  const id = process.env.NORI_CMO_DB_GROUP_ID;
  if (id == null) return null;
  requireValue(/^[1-9]\d{0,9}$/.test(id) && Number(id) < 4_294_967_295,
    'invalid_state_group', 'NORI_CMO_DB_GROUP_ID must be the dedicated numeric operations group ID');
  return Number(id);
}

function checkGroupDirectory(path, groupId) {
  const directory = lstatSync(dirname(path), { throwIfNoEntry: false });
  requireValue(directory?.isDirectory() && directory.gid === groupId && (directory.mode & 0o3777) === 0o2770,
    'invalid_state_directory', 'The CMO database directory must be owned by the configured group with mode 2770');
}

function createStateFile(path, groupId) {
  let fd;
  try {
    fd = openSync(path, 'wx', groupId == null ? 0o600 : 0o660);
  } catch (error) {
    if (error.code === 'EEXIST') return;
    throw error;
  }
  try {
    if (groupId != null) {
      const info = fstatSync(fd);
      requireValue(info.gid === groupId, 'invalid_state_group', 'The database did not inherit the operations group');
      if ((info.mode & 0o777) !== 0o660) fchmodSync(fd, 0o660);
    }
  } finally {
    closeSync(fd);
  }
}

export function withStore(path, readOnly, handler) {
  const groupId = databaseGroup();
  if (!readOnly) {
    if (groupId == null) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    else checkGroupDirectory(path, groupId);
    createStateFile(path, groupId);
  }
  let info;
  try {
    info = lstatSync(path);
  } catch (error) {
    if (readOnly && error.code === 'ENOENT') return handler(null);
    throw error;
  }
  if (groupId != null && readOnly) checkGroupDirectory(path, groupId);
  const allowedPermissions = groupId == null ? (info.mode & 0o037) === 0
    : info.gid === groupId && (info.mode & 0o777) === 0o660;
  requireValue(info.isFile() && info.nlink === 1 && allowedPermissions,
    'invalid_state_file', 'The CMO database must be a private regular file or use its configured operations group');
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

export const laDate = new Intl.DateTimeFormat('en-CA', {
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
