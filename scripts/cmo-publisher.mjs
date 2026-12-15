#!/usr/bin/env node
import { isAbsolute } from 'node:path';
import { settings } from '../plugins/rein-cmo/editorial.mjs';
import { HOUR, requireValue, withStore } from '../plugins/rein-cmo/state.mjs';
import { createPublicationCoordinator, runAction } from '../plugins/rein-cmo/store.mjs';
import { createTwitterCli, receiptProof } from './lib/cmo-twitter-cli.mjs';

const actor = { role: 'operator', id: 'host:cmo-publisher' };
const topics = ['"AI agent safety" OR "agent permissions"', 'from:AnthropicAI OR from:OpenAI OR from:OpenClaw', '智能体 安全'];
const failures = new Set(['rate_limited', 'authentication_failed', 'account_warning', 'account_mismatch']);

// One bounded tick. Scan-only is the installation default. An exact first edition
// stays pinned until its verified receipt, even across restarts and queue changes.
export async function tick(db, twitter, { now = () => new Date(), mode = 'scan' } = {}) {
  const run = (action, args) => runAction(db, action, args, actor, { now });
  const read = fn => withStore(db, true, fn);
  const { accountId, pauseReason } = read(settings);
  if (pauseReason || !accountId) return { status: pauseReason ? 'paused' : 'account_not_bound' };
  const coordinator = createPublicationCoordinator(db, {
    identify: () => twitter.identify(),
    send: intent => twitter.send(intent),
    readPost: async (id, draft) => receiptProof(await twitter.tweet(id), draft.body, Boolean(draft.image)),
  }, { now });
  try {
    await twitter.checkVersion();
    if (mode !== 'scan') {
      const pending = read(conn => conn.prepare(`SELECT id FROM publications WHERE state='reconcile_pending'
        AND postId IS NOT NULL AND accountId=? AND updatedAt <= ? ORDER BY updatedAt LIMIT 1`)
        .get(accountId, new Date(now().getTime() - 15 * 60000).toISOString()));
      if (pending) {
        requireValue(await twitter.identify() === accountId, 'account_mismatch');
        return coordinator.readback(pending.id, actor);
      }
      const queue = read(conn => conn.prepare(`SELECT id AS draftId, currentVersion AS expectedVersion FROM drafts
        WHERE currentVersion=approvedVersion AND kind IN ('original','trend_reply')
        AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.draftId=drafts.id AND state IN ('published','reconcile_pending'))
        ORDER BY updatedAt, rowid`).all());
      for (const request of queue) {
        if (mode !== 'auto' && mode !== request.draftId + ':' + request.expectedVersion) continue;
        if (run('publish_due', request).status !== 'connection_pending') continue;
        return coordinator.publish({ ...request, expectedAccountId: accountId }, actor);
      }
    }
    const previous = read(conn => conn.prepare(`SELECT MAX(importedAt) AS at FROM scans
      WHERE accountId=? AND source LIKE 'auto:%'`).get(accountId).at);
    if (previous && now() - Date.parse(previous) < HOUR) return { status: 'idle' };
    const query = topics[Math.floor(now().getTime() / HOUR) % topics.length];
    requireValue(await twitter.identify() === accountId, 'account_mismatch');
    const envelope = await twitter.search(query, new Date(now() - 24 * HOUR).toISOString().slice(0, 10));
    envelope.data = envelope.data.filter(post => post.author?.id !== accountId && !post.isRetweet &&
      !post.isPromoted && !post.possiblySensitive && !post.isSubscriberOnly && post.text);
    return run('record_search', { accountId, source: 'auto:' + query, envelope });
  } catch (error) {
    if (failures.has(error.code) && !read(settings).pauseReason) run('pause', { reason: error.code });
    throw error;
  }
}

if (import.meta.main) {
  const { NORI_CMO_DB: db, NORI_CMO_TWITTER_BIN: executable, NORI_CMO_EDITOR_CHROMIUM_DIR: browserDir,
    NORI_CMO_EDITOR_CHROME_PROFILE: profile = 'Default', NORI_CMO_PUBLISH: mode } = process.env;
  let twitter;
  try {
    requireValue([db, executable, browserDir].every(path => path && isAbsolute(path)), 'invalid_configuration');
    twitter = createTwitterCli({ executable, browserDir, profile });
    console.log(JSON.stringify(await tick(db, twitter, { mode })));
  } catch (error) {
    console.error(error.code ?? 'publisher_failed');
    process.exitCode = 1;
  } finally {
    twitter?.close();
  }
}
