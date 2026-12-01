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

/** A missing file is no holds. An unreadable or corrupt file is reported through `onError`
 * (the gateway logs it and fails open; the operator CLI refuses to continue). */
export function readHolds(path, { onError } = {}) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (error) {
    if (error?.code !== 'ENOENT') onError?.(error?.code ?? 'read_failed');
    return {};
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* reported below */ }
  onError?.('corrupt');
  return {};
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
  const read = () => readHolds(path, {
    onError: code => logger?.warn?.(`rein_router_restart_holds_unreadable code=${code}; restart-resume brake inactive`),
  });
  const live = holds => Object.fromEntries(Object.entries(holds).filter(([, hold]) =>
    hold && Number.isFinite(hold.until) && hold.until > clock()));
  return {
    path,
    hold(sessionKey, reason, ttlMs = HOLD_TTL_MS) {
      if (typeof sessionKey !== 'string' || !sessionKey) return;
      try {
        const holds = live(read());
        holds[sessionKey] = { reason: String(reason).slice(0, 64), at: clock(), until: clock() + ttlMs };
        writeHolds(path, holds);
      } catch { logger?.warn?.('rein_router_restart_hold_write_failed'); }
    },
    /** The matching hold for a restart-resume turn, or undefined. A session hold is consumed. */
    take(ctx) {
      if (!isRestartResume(ctx) || !ctx.sessionKey) return undefined;
      const holds = live(read());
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

// OpenClaw prefixes a before_agent_run block with "Your message could not be sent:", so the text
// says what happened to the earlier work rather than to a message the user did not send.
export const RESTART_HOLD_MESSAGE = 'the earlier work in this conversation was stopped and was not resumed after a gateway restart. ' +
  'Reply "continue" if you still need it.';
