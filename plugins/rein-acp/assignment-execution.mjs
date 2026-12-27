import { isDeepStrictEqual } from 'node:util';
import { createProfileContactAuthorizer } from '@rein-protocol/foundation-backend/authority';
import { enabledFoundationBackendConfig } from '@rein-protocol/foundation-backend/host-config';
import { createPrivateAudienceAuthorizer } from '@rein-protocol/slack-trust/slack-development';
import { readSettledExecution } from './flow-store-sqlite.mjs';
import { boundSources } from './assignment-resolution.mjs';

const requireMatch = ok => { if (!ok) throw Error('execution_unavailable'); };
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const stamp = value => typeof value === 'string' && /^\d{10}\.\d{6}$/.test(value);

// A private operator grant is the explicit pair-to-attempt binding. Neither a
// thread match nor a unique run in a time window can stand in for that binding.
export function validExecutionGrants(policy, channel) {
  const grants = policy.executionGrants;
  if (grants === undefined) return true;
  return Array.isArray(grants) && grants.length > 0 && grants.length <= 64 && grants.every(g =>
    g?.workspaceId === channel.workspaceId && g.channelId === policy.channelId && g.projectId === policy.projectId &&
    policy.senders.includes(g.senderId) && [g.contactId, g.issueId, g.flowId, g.runId].every(uuid) &&
    typeof g.identifier === 'string' && g.identifier.startsWith(policy.teamKey + '-') &&
    /^[1-9]\d*$/.test(g.identifier.slice(policy.teamKey.length + 1)) &&
    Number.isSafeInteger(g.githubIssue) && g.githubIssue > 0 && stamp(g.event) && stamp(g.thread) && g.thread <= g.event &&
    Number.isSafeInteger(g.expiresAt) && Array.isArray(g.audience) && g.audience.length >= 2 && g.audience.length <= 64 &&
    g.audience.includes(g.senderId) && g.audience.every(id => typeof id === 'string' && /^[UW][A-Z0-9]{5,31}$/.test(id)) &&
    new Set(g.audience).size === g.audience.length);
}

function paired(db, digest, policy, grant, record) {
  const id = digest(grant.workspaceId, grant.channelId);
  const event = digest('event', id, grant.event), thread = digest('thread', id, grant.thread);
  const row = db.prepare(`SELECT task, fingerprint FROM intents WHERE source=? AND marker=source AND peer=?`)
    .get(grant.issueId, policy.repositoryId + '/' + grant.githubIssue);
  const acceptance = row && digest('acceptance', digest(policy.teamId, policy.projectId), row.fingerprint);
  requireMatch(row && [event, thread, acceptance].every(key =>
    db.prepare('SELECT task FROM bindings WHERE key=?').get(key)?.task === row.task));
  for (const keys of [[event, thread], [digest('event', id, record.id), digest('thread', id, record.thread)]])
    requireMatch(boundSources(db, ...keys).every(source => source === grant.issueId));
}

export async function lookupExecution({ record, source, policy, channel, delivery, stateDir, current, check,
  clock, liveConfig, env, fetchImpl, transportForProfile, provider, digest, openLedger }) {
  const reference = record.reference;
  requireMatch(reference && !/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i.test(record.message));
  const urlFor = g => 'https://github.com/' + policy.repository + '/issues/' + g.githubIssue;
  const grants = policy.executionGrants.filter(g => reference.identifier === g.identifier || reference.github === urlFor(g));
  const grant = grants[0];
  requireMatch(grants.length === 1 && grant.senderId === source.senderId && grant.thread !== record.thread &&
    grant.event < record.id && grant.expiresAt > clock() && delivery.threadId === record.thread &&
    policy.executionGrants.every(g => g === grant || (g.identifier !== grant.identifier && g.issueId !== grant.issueId && g.githubIssue !== grant.githubIssue &&
      g.runId !== grant.runId && g.flowId !== grant.flowId)));
  const prefix = 'agent:' + channel.agentId + ':slack:channel:' + policy.channelId.toLowerCase() + ':thread:';
  requireMatch(source.sessionKey === prefix + record.thread && record.thread <= record.id);
  const operationsConfig = structuredClone(enabledFoundationBackendConfig(liveConfig()));
  const contact = createProfileContactAuthorizer({ operationsConfig, workspaceId: channel.workspaceId, env,
    transportForProfile }, grant.contactId);
  const audience = createPrivateAudienceAuthorizer({ config: { developmentChannels: [{ ...channel, channelId: policy.channelId }] },
    env, fetchImpl }, grant.audience);
  const authorize = async () => {
    await current();
    check();
    requireMatch(await contact(source) && await audience(source));
    check();
    requireMatch(grant.expiresAt > clock() && isDeepStrictEqual(operationsConfig, enabledFoundationBackendConfig(liveConfig())));
  };
  const verifyBinding = () => {
    const db = openLedger();
    try { paired(db, digest, policy, grant, record); } finally { db.close(); }
    return readSettledExecution(stateDir, { ...grant, agentId: channel.agentId,
      accountId: channel.accountId, owner: prefix + grant.thread, now: clock() });
  };
  await authorize();
  const executionStatus = verifyBinding();
  requireMatch(executionStatus);
  await provider.authorize();
  await provider.verifyExecutionPair(grant);
  await provider.authorize();
  await authorize();
  requireMatch(verifyBinding() === executionStatus);
  check();
  requireMatch(grant.expiresAt > clock());
  return { status: 'execution', identifier: grant.identifier, url: urlFor(grant),
    githubIssue: grant.githubIssue, runId: grant.runId, executionStatus,
    instruction: 'Return only these references and the execution status in this thread. This is not product acceptance. Do not resume work.' };
}
