import { createHash } from 'node:crypto';

const maxBytes = 20 * 1024 * 1024;
const validName = name => typeof name === 'string' && /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,90}\.[a-z0-9]{1,12}$/iu.test(name);

export function developmentRequirements(args, enabled) {
  const requirements = {};
  if (args.artifacts !== undefined) {
    const names = args.artifacts;
    if (!enabled || !Array.isArray(names) || !names.length || names.length > 8 ||
        !names.every(validName) || new Set(names.map(n => n.normalize().toLowerCase())).size !== names.length)
      throw Error('rein_invalid_artifacts: declare 1–8 distinct output filenames with extensions, never paths');
    requirements.artifacts = names.map(name => ({ name, status: 'pending' }));
  }
  if (args.requiresPr === true) {
    if (!enabled) throw Error('rein_development_acp_required');
    requirements.requiresPr = true;
  }
  return requirements;
}

// The host still validates and fills the fixed ACP parameters at launch.
// An example never selects a harness or authorizes a second spawn.
export function acpLaunch(config, dedicated) {
  const codex = dedicated ? 'codex-development' : config.harnessAgentId;
  const route = (id, cwd, quiet) => `agentId=${JSON.stringify(id)}, cwd=${JSON.stringify(cwd)}, ${quiet ? 'omit streamTo' : 'streamTo="parent"'}`;
  return 'Use sessions_spawn once with runtime="acp", mode="run", thread=false. ' +
    `Codex: ${route(codex, dedicated ? config.developmentCodex.cwd : config.cwd, dedicated)}. ` +
    (config.alternateHarness ? `Claude Code: ${route(config.alternateHarness, config.cwd, false)}. ` : '') +
    'Keep the requested harness. cwd is not an OS security boundary.';
}

const codexCheckout = dedicated => dedicated
  ? 'For authorized repository work as development Codex only, use your own HOME (/var/lib/nori-codex-development/home). Verify gh login and the gh HTTPS credential helper there. Clone with gh repo clone into $HOME/dev-checkouts/<repository>, use HTTPS for authorized pushes and gh for authorized PRs. Full access grants no authority to edit the live deployment.'
  : 'For Codex repository work use a separate checkout under $HOME/dev-checkouts, the configured GitHub SSH key for push and gh for PRs. Never edit the live deployment.';

export function developmentAssignment(state, reviewFile, dedicated) {
  const pending = state.artifacts?.filter(a => a.status === 'pending');
  return [
    'Preflight in your own worker: check identity, writable working directory and HOME, required tools and dependencies. For GitHub work verify gh auth status without printing credentials, HTTPS remote, repository access, git identity and latest base before editing. Record actual failures, not guesses. Never widen permissions or use the live checkout.',
    codexCheckout(dedicated),
    state.requiresPr && 'For the authorized PR, fetch the latest base, resolve routine conflicts preserving both sides, rerun affected tests and update the same branch. Inspect mergeability and checks at the pushed SHA. Empty checks are unobserved, never evidence CI is absent. Return the PR URL, exact head, mergeability, checks and any blockers. Do not merge.',
    state.requiresPr && 'Save current gh pr view --json url,headRefOid,mergeable,statusCheckRollup output (no edits) alongside the verification report as ' + reviewFile + '.pr.json, readable by the gateway group.',
    pending?.length && ('Stage only these requested files under the original configured working directory in ' +
      artifactDirectory(reviewFile) + '/: ' + JSON.stringify(pending.map(a => a.name)) +
      '. Create that directory with inherited gateway group and mode 0750, write regular standalone files mode 0640, no links. Check access and report sizes and SHA-256. Do not post files yourself or copy into the gateway HOME.'),
  ].filter(Boolean).join('\n');
}

export const artifactDirectory = reviewFile => reviewFile.replace(/\.md$/, '-files');

export async function validatePrReview(args, readFileWithinRoot, rootDir, reviewFile) {
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*$/.test(args.prUrl ?? '') ||
      !/^[a-f0-9]{40}$/.test(args.prHead ?? '') || args.mergeable !== true || args.checks !== 'passing' ||
      !args.finalReply?.includes(args.prUrl))
    throw Error('rein_pr_evidence_required: include the PR URL in finalReply, verify head SHA, mergeability and passing hosted checks. Continue routine fixes within bounds or report the unverified gap.');
  let snapshot;
  try {
    const { buffer } = await readFileWithinRoot({ rootDir, relativePath: reviewFile + '.pr.json', maxBytes: 262144,
      allowSymlinkTargetWithinRoot: false, rejectHardlinks: true, nonBlockingRead: true });
    snapshot = JSON.parse(buffer.toString('utf8'));
  } catch { throw Error('rein_pr_snapshot_missing: supply the assigned gh pr view JSON'); }
  const checks = snapshot?.statusCheckRollup;
  const success = c => c?.state === 'SUCCESS' || (c?.status === 'COMPLETED' && c.conclusion === 'SUCCESS');
  if (snapshot?.url !== args.prUrl || snapshot.headRefOid !== args.prHead || snapshot.mergeable !== 'MERGEABLE' ||
      !Array.isArray(checks) || !checks.some(success) ||
      checks.some(c => !success(c) && !(c?.status === 'COMPLETED' && ['NEUTRAL', 'SKIPPED'].includes(c.conclusion))))
    throw Error('rein_pr_snapshot_unverified: reconcile head, conflicts and hosted checks before completion');
  return { url: args.prUrl, head: args.prHead, mergeable: true, checks: args.checks };
}

// The caller fences each commit by Flow revision. Before sharing, only unshared
// uploads exist. After the intent commits, even a lost response is lookup-only.
export async function deliverArtifacts({ state, attempt, rootDir, readFileWithinRoot, transport, thread, check, save }) {
  const route = { channelId: state.source.chatId, thread };
  const artifacts = state.artifacts;
  const pending = artifacts.filter(a => a.status === 'pending');
  if (pending.length) {
    const staged = [];
    for (const item of pending) {
      let buffer;
      try {
        ({ buffer } = await readFileWithinRoot({ rootDir, relativePath: artifactDirectory(attempt.reviewFile) + '/' + item.name,
          allowSymlinkTargetWithinRoot: false, rejectHardlinks: true, nonBlockingRead: true, maxBytes }));
      } catch { throw Error('rein_artifact_unreadable: ' + item.name + ' — restage in assigned directory via bounded supplement'); }
      if (!buffer.length || buffer.length > maxBytes) throw Error('rein_artifact_size_invalid');
      const signature = { png: '89504e470d0a1a0a', jpg: 'ffd8ff', jpeg: 'ffd8ff', pdf: '255044462d' }[item.name.split('.').at(-1).toLowerCase()];
      if (signature && !buffer.subarray(0, 8).toString('hex').startsWith(signature))
        throw Error('rein_artifact_type_mismatch: ' + item.name);
      await check();
      const fileId = await transport.stageFile({ name: item.name, buffer });
      staged.push({ fileId, bytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') });
    }
    await check();
    pending.forEach((item, i) => {
      delete item.rejection;
      Object.assign(item, staged[i], { runId: attempt.runId, status: 'unconfirmed' });
    });
    await save();
    await check();
    let result;
    try { result = await transport.shareFiles({ ...route, files: pending }); }
    catch { /* Slack may have accepted the request. Only history can confirm it. */ }
    if (result?.rejected) {
      for (const item of pending) Object.assign(item, { status: 'pending', rejection: result.rejected });
      await save();
      return;
    }
  }
  for (const item of artifacts) {
    if (item.status !== 'unconfirmed') continue;
    await check();
    let match;
    try { match = await transport.lookup({ ...route, fileId: item.fileId, createdAt: state.createdAt }); }
    catch { continue; }
    if (!match?.ts) continue;
    await check();
    item.status = 'delivered';
    item.receipt = { ...route, fileId: item.fileId, ts: match.ts };
    await save();
  }
}

// Slack may have accepted the message before reporting one of these.
const uncertain = new Set(['fatal_error', 'internal_error', 'service_unavailable', 'request_timeout']);
export function definiteSlackRefusal(response) {
  return response?.ok === false && typeof response.error === 'string' && response.error.trim().length > 0 &&
    !uncertain.has(response.error);
}

export function slackFileTransport(api, fetchImpl, workspaceId, safety) {
  return {
    async stageFile({ name, buffer }) {
      if (safety?.detected([name, buffer.toString('utf8')], 'outbound')) throw Error('credential_withheld');
      const auth = await api('auth.test', {});
      if (!auth.ok || auth.team_id !== workspaceId || !auth.user_id) throw Error('slack_identity_unconfirmed');
      const slot = await api('files.getUploadURLExternal', { filename: name, length: buffer.length });
      if (!slot.ok || !/^F[A-Z0-9]+$/.test(slot.file_id) || !slot.upload_url)
        throw Error('slack_file_slot_unavailable');
      const url = new URL(slot.upload_url);
      if (url.origin !== 'https://files.slack.com' || url.username || url.password)
        throw Error('slack_upload_origin_invalid');
      let response;
      try {
        response = await fetchImpl(url, { method: 'POST', body: buffer, redirect: 'error',
          headers: { 'content-type': 'application/octet-stream' }, signal: AbortSignal.timeout(30000) });
      } catch { throw Error('slack_file_upload_failed'); }
      if (response.status !== 200) throw Error('slack_file_upload_failed');
      return slot.file_id;
    },
    async shareFiles({ channelId, thread, files }) {
      try {
        const response = await api('files.completeUploadExternal', {
          channel_id: channelId, ...(thread ? { thread_ts: thread } : {}),
          files: JSON.stringify(files.map(file => ({ id: file.fileId, title: file.name }))),
        });
        if (definiteSlackRefusal(response)) return { rejected: response.error };
      } catch (error) {
        if (error?.unsent) return { rejected: error.message };
        throw error;
      }
    },
  };
}
