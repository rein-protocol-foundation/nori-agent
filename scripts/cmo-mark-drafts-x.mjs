#!/usr/bin/env node
// One-off migration for the X-only release. Earlier releases held a draft in
// "platform pending" until the owner confirmed X. The current code treats every
// draft as an X draft, so those drafts no longer wait on a platform decision.
// This script records that change in each affected draft's audit trail.
// It never approves or publishes a draft: owner approval is still required.
//
// Dry run (default) lists the affected drafts; --apply writes the audit rows.
// Running it again finds nothing to do.
import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { audit, transaction, withStore } from '../plugins/rein-cmo/state.mjs';

export const MIGRATION_ACTOR = 'migration:x-only-platform';
const REASON = 'X is the Foundation’s only platform; the edition no longer waits for a platform decision';

const USAGE = `Usage: node scripts/cmo-mark-drafts-x.mjs [--db /absolute/state.sqlite] [--apply]
NORI_CMO_DB supplies the database path when --db is omitted. Without --apply the script only lists drafts.`;

// Current editions that the previous release reported as "platform pending":
// no admission attestation, no owner confirmation, and no settled publication.
function pendingDrafts(db) {
  return db.prepare(`
    SELECT d.id, d.currentVersion AS version FROM drafts d
    JOIN draft_versions v ON v.draftId = d.id AND v.version = d.currentVersion
    WHERE COALESCE(json_extract(v.edition, '$.platformAttested'), 0) != 1
      AND NOT EXISTS (SELECT 1 FROM audit a WHERE a.action IN ('confirm_x_platform', 'x_only_platform')
        AND a.target = d.id AND a.version = d.currentVersion)
      AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.draftId = d.id
        AND p.state IN ('published', 'reconcile_pending'))
    ORDER BY d.updatedAt, d.id
  `).all();
}

export function markDraftsX(dbPath, { apply = false, now = () => new Date() } = {}) {
  if (!existsSync(dbPath)) return { applied: apply, drafts: [] };
  return withStore(dbPath, !apply, db => {
    if (!db) return { applied: apply, drafts: [] };
    return transaction(db, apply, () => {
      const drafts = pendingDrafts(db).map(({ id, version }) => ({ id, version }));
      if (apply) {
        const at = now().toISOString();
        for (const draft of drafts) audit(db, 'x_only_platform', MIGRATION_ACTOR, at, REASON, draft.id, draft.version);
      }
      return { applied: apply, drafts };
    });
  });
}

function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    db: { type: 'string' }, apply: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) { console.log(USAGE); return; }
  const db = values.db ?? process.env.NORI_CMO_DB;
  if (positionals.length || !db || !isAbsolute(db)) throw new Error(USAGE);
  const result = markDraftsX(db, { apply: values.apply === true });
  console.log(JSON.stringify({ ...result, count: result.drafts.length }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error.code?.startsWith?.('ERR_SQLITE') ? `CMO database access failed ${error.code}` : error.message);
    process.exitCode = 1;
  }
}
