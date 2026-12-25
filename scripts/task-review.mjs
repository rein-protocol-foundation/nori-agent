import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { reviewEvidence } from './task-links.mjs';
import { createReviewClient } from './task-tracking-client.mjs';
import { desiredStatus, readTrackingConfig } from './task-tracking.mjs';

function requireReview(condition, code) {
  if (!condition) throw Error('task_review_' + code);
}

export async function taskReview({ path, taskId, apply = false, fetchImpl, env }) {
  const config = readTrackingConfig(path);
  const checkAuthority = () => requireReview(isDeepStrictEqual(readTrackingConfig(path), config), 'authority_changed');
  const task = config.tasks.find(t => t.id === taskId);
  const approval = config.taskLinks?.review;
  requireReview(task && approval?.task === taskId && approval.publicApproved === true, 'approval_required');
  const { reportId, round, stage, summary } = approval;
  const labels = { awaiting_review: round === 1 ? 'Ready for review' : 'Fix retested, ready for review',
    returned: 'Returned for correction', accepted: 'Accepted by reviewer' };
  requireReview(typeof reportId === 'string' && typeof stage === 'string' && Object.hasOwn(labels, stage) &&
    typeof summary === 'string' && /^[\p{L}\p{N} ,，。-]{2,240}$/u.test(summary) && summary === summary.trim(),
  'approval_invalid');
  requireReview(Number.isSafeInteger(round) && round > 0, 'round_invalid');
  const body = `Round ${round} — ${labels[stage]}\n\n${summary}`;
  const expected = desiredStatus(config, 'awaiting_acceptance');
  const done = desiredStatus(config, 'done');
  requireReview(expected.github.state === 'open' && done.github.reason === 'completed', 'projection_invalid');
  const client = createReviewClient(config, { fetchImpl, env, checkAuthority });
  const evidence = (claim = false) => reviewEvidence({ config, taskId, reportId, round, stage, body, claim, checkAuthority });
  function inspect(snapshot) {
    const { records, current } = evidence();
    const confirmed = row => snapshot.comments.some(c => c.id === row.comment && c.user?.id === config.linear.actorId &&
      typeof c.body === 'string' && createHash('sha256').update(JSON.stringify(c.body)).digest('hex') === row.bodyHash);
    requireReview(records.slice(0, current ? -1 : records.length).every(confirmed), 'prior_comment_changed');
    const recorded = current && confirmed(records.at(-1));
    const awaiting = snapshot.linear.state === expected.linear.state && snapshot.stateType === 'started' &&
      snapshot.github.state === 'open';
    const completed = recorded && stage === 'accepted' && snapshot.linear.state === done.linear.state &&
      snapshot.stateType === 'completed' && snapshot.github.state === 'closed' && snapshot.github.reason === 'completed';
    const { state, reason } = snapshot.github;
    return { round, stage, comment: recorded ? 'verified' : current ? 'unconfirmed' : 'absent',
      projection: completed ? 'completed' : awaiting ? 'awaiting_acceptance' : 'other',
      github: { state, reason: ['completed', 'not_planned'].includes(reason) ? reason : null } };
  }

  // Refuse stale or hidden links before making any network requests.
  evidence();
  await client.authorize();
  const before = await client.read(task);
  const result = inspect(before);
  if (!apply || result.comment !== 'absent') return result;
  requireReview(result.projection === 'awaiting_acceptance', 'pair_not_awaiting');
  requireReview(isDeepStrictEqual(before, await client.read(task)), 'pair_changed');
  await client.authorize();
  const id = evidence(true);
  try { await client.append(task, id, body); } catch { /* Only exact readback proves delivery. */ }
  return inspect(await client.read(task));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { config: { type: 'string' }, task: { type: 'string' }, apply: { type: 'boolean' } } });
    const result = await taskReview({ path: values.config, taskId: values.task, apply: values.apply });
    console.log(JSON.stringify(result));
    if (result.comment !== 'verified' || result.projection === 'other' ||
        (result.stage === 'accepted' && result.projection !== 'completed')) process.exitCode = 2;
  } catch (error) {
    console.error(/^(task_review|task_links|tracking)_[a-z0-9_]+$/.test(error.message) ? error.message : 'task_review_unavailable');
    process.exitCode = 1;
  }
}
