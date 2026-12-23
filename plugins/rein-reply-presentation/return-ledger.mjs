// The opaque target is valid only within one host lifetime. Persist the
// accepted route and public envelope, never the target, member prompt or logs.
export const retention = 2 * 3600000;

export function createReturnLedger({ state, session, logger, clock = Date.now }) {
  if (!state?.openKeyedStoreV2 || !session?.getSessionEntryAsync) return;
  let store;
  const open = () => store ??= state.openKeyedStoreV2({
    namespace: 'delegated-returns-v1', maxEntries: 4096, overflowPolicy: 'reject-new', defaultTtlMs: retention,
  });
  const warn = () => logger?.warn?.('delegated_reply durable state unavailable');
  async function current(job) {
    const entry = await session.getSessionEntryAsync({
      agentId: job.agentId, sessionKey: job.owner, readConsistency: 'latest',
    });
    return entry?.sessionId === job.sessionId ? (entry.lifecycleRevision ?? null) : undefined;
  }
  function snapshot(job, delivery) {
    const { owner, sessionId, revision, agentId, channel, accountId, child, runId,
      route, language, deadlineAt, expiresAt } = job;
    return { owner, sessionId, revision, agentId, channel, accountId, child, runId,
      route, language, deadlineAt, expiresAt, delivery,
      ...(delivery === 'pending' && job.result && { result: job.result, ended: Boolean(job.ended) }) };
  }
  async function register(job) {
    try {
      job.revision = await current(job);
      if (job.revision === undefined) return false;
      return await open().registerIfAbsent(job.runId, snapshot(job, 'pending'), { ttlMs: retention });
    } catch {
      // Keep foreground handling and the in-process watchdog on a host
      // without usable storage. Never adopt another owner's existing row.
      warn();
      job.volatile = true;
      return true;
    }
  }
  async function update(job, delivery) {
    if (!await job.ready) return false;
    if (job.volatile) return true;
    try {
      // A settlement can race a native reply. Re-read the row on conflict.
      for (let i = 0; i < 3; i++) {
        const { value, comparison } = await open().observe(job.runId);
        const ttlMs = job.expiresAt - clock();
        if (ttlMs <= 0 || value?.delivery !== 'pending' || value.owner !== job.owner ||
            value.sessionId !== job.sessionId || value.revision !== job.revision || value.child !== job.child ||
            value.agentId !== job.agentId || value.route.to !== job.route.to || value.route.threadId !== job.route.threadId ||
            value.channel !== job.channel || value.accountId !== job.accountId) return false;
        const result = await open().compareAndApply(job.runId, comparison, {
          operation: 'update', action: 'set', value: snapshot(job, delivery), ttlMs,
        });
        if (result.status !== 'conflict') return true;
      }
    } catch { warn(); }
    return false;
  }
  async function recover(restore, enabled, system) {
    let rows;
    try { rows = await open().entries(); } catch { warn(); return; }
    for (const { key, value: job } of rows) {
      if (!job || key !== job.runId || !job.owner || !job.sessionId || !job.child || !job.agentId ||
          !job.route?.to || !job.accountId || job.route.channel !== job.channel || job.route.accountId !== job.accountId ||
          !enabled(job.channel) || !Number.isFinite(job.deadlineAt) || !(job.expiresAt > clock()) ||
          !['pending', 'attempted'].includes(job.delivery)) continue;
      try {
        if (job.revision === undefined || await current(job) !== job.revision) continue;
        if (job.delivery === 'pending') {
          job.target = await system.captureSessionEventTarget(job.agentId, job.owner);
          if (!job.target || await current(job) !== job.revision) continue;
        }
        job.ready = Promise.resolve(true);
        await restore(job);
      } catch { warn(); }
    }
  }
  return { register, update, recover };
}
