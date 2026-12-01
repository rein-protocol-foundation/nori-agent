import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// OpenClaw 2026.11 resumes every session that was still running at shutdown with a host
// session event (src/gateway/session-restart-resume.ts; inputProvenance
// { kind: 'internal_system', sourceTool: 'restart' }). There is no config switch (#326).
// A session the run budget stopped, or one an operator braked before an emergency restart,
// must not be resumed automatically. Holds are small, durable and expire.
export const HOLD_TTL_MS = 24 * 60 * 60 * 1000;
const ALL = '*';

export function holdsPath(stateDir) { return join(stateDir, 'rein-router', 'restart-resume-holds.json'); }

export function readHolds(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

export function writeHolds(path, holds) {
  mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(holds, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}

export const isRestartResume = ctx =>
  ctx?.inputProvenance?.kind === 'internal_system' && ctx.inputProvenance.sourceTool === 'restart';

/** Durable per-session holds. `clock` is injectable for tests. */
export function createRestartResumeHolds({ stateDir, clock = Date.now, logger } = {}) {
  const path = holdsPath(stateDir);
  const live = holds => Object.fromEntries(Object.entries(holds).filter(([, hold]) =>
    hold && Number.isFinite(hold.until) && hold.until > clock()));
  return {
    path,
    hold(sessionKey, reason, ttlMs = HOLD_TTL_MS) {
      if (typeof sessionKey !== 'string' || !sessionKey) return;
      try {
        const holds = live(readHolds(path));
        holds[sessionKey] = { reason: String(reason).slice(0, 64), at: clock(), until: clock() + ttlMs };
        writeHolds(path, holds);
      } catch { logger?.warn?.('rein_router_restart_hold_write_failed'); }
    },
    /** The matching hold for a restart-resume turn, or undefined. A session hold is consumed. */
    take(ctx) {
      if (!isRestartResume(ctx) || !ctx.sessionKey) return undefined;
      const holds = live(readHolds(path));
      const hold = holds[ctx.sessionKey] ?? holds[ALL];
      if (!hold) return undefined;
      if (holds[ctx.sessionKey]) {
        delete holds[ctx.sessionKey];
        try { writeHolds(path, holds); } catch { logger?.warn?.('rein_router_restart_hold_write_failed'); }
      }
      return hold;
    },
  };
}

export const RESTART_HOLD_MESSAGE = 'Work in this conversation was interrupted by a gateway restart and was not resumed automatically. ' +
  'Reply "continue" if you still need it.';
