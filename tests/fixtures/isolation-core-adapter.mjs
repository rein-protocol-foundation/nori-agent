// Test-only adapter over packages/isolation-core. It is not a channel, has no
// transport and is never loaded by a gateway. It supplies the trusted-ID policy
// that a future native-hook implementation would own, so the shared primitives
// (scope, memory, memory tools, turn control, receiver and runtime guard) keep
// their regression coverage after the replacement channel adapters were removed.
import { createScopedOwner, ownerMatchesContext, MEMORY_TOOLS } from '../../packages/isolation-core/scope.mjs';
import { assertIsolatedRuntime } from '../../packages/isolation-core/runtime-guard.mjs';
import { createIsolatedReceiver as sharedReceiver } from '../../packages/isolation-core/inbound.mjs';
import { createMemoryToolFactory as sharedFactory } from '../../packages/isolation-core/memory-tools.mjs';

export const ids = { space: '100000000000000001', room: '100000000000000002', alice: '100000000000000003',
  bob: '100000000000000004', dm: '100000000000000005', otherRoom: '100000000000000006',
  otherSpace: '100000000000000007', bot: '100000000000000008', privateRoom: '100000000000000009' };
export const PRIVATE_TOOLS = ['read', 'web_search', 'web_fetch', 'rein_status', ...MEMORY_TOOLS];
export const PUBLIC_TOOLS = [...PRIVATE_TOOLS, 'rein_member_status', 'rein_identity_bind_start', 'rein_identity_bind_status',
  'rein_identity_bind_complete', 'rein_resources_search', 'rein_resource_get', 'rein_events_search', 'rein_event_get'];
export const CHANNEL_TOOLS = [...PUBLIC_TOOLS, 'rein_poll_vote'];

const nativeId = value => typeof value === 'string' && /^[0-9]{17,20}$/.test(value);
export const validEventId = nativeId;

export const config = memoryPath => ({ platform: 'discord', agentId: 'main', accountId: 'default', botUserId: ids.bot,
  memoryPath, requireMention: false, dmAllowFrom: [ids.alice, ids.bob],
  spaces: [{ id: ids.space, userIds: [ids.alice, ids.bob], channels: [
    { id: ids.room, audience: 'public' }, { id: ids.otherRoom, audience: 'public' }, { id: ids.privateRoom, audience: 'private' }] }] });

export const event = (overrides = {}) => ({ id: '100000000000000010', senderId: ids.alice, spaceId: ids.space,
  channelId: ids.room, kind: 'channel', text: 'hello', ...overrides });

// Only authenticated transport fields participate. Text, display names, link
// claims and model arguments are ignored.
export function resolveOwner(c, e) {
  if (!nativeId(e.senderId) || !nativeId(e.channelId) || e.senderId === c.botUserId || e.bot || e.webhook ||
      (e.threadId !== undefined && !nativeId(e.threadId))) return null;
  let spaceId = null;
  let audience;
  if (e.kind === 'direct') {
    if (e.spaceId || !c.dmAllowFrom.includes(e.senderId)) return null;
    audience = 'private';
  } else if (e.kind === 'channel') {
    const space = c.spaces.find(s => s.id === e.spaceId);
    const channel = space?.channels.find(ch => ch.id === e.channelId);
    if (!channel || (space.userIds && !space.userIds.includes(e.senderId))) return null;
    spaceId = space.id;
    audience = channel.audience;
  } else return null;
  return createScopedOwner(c, { spaceId, channelId: e.channelId, senderId: e.senderId, kind: e.kind, audience, threadId: e.threadId });
}

// A host-owned turn carries the exact owner (including thread scope). Without
// one, re-derive the owner from authenticated tool context only.
export function ownerFromToolContext(c, ctx, generation, turns) {
  const turnOwner = turns?.current(ctx.sessionKey)?.owner;
  if (turnOwner) {
    if (!ownerMatchesContext(turnOwner, ctx, generation)) return null;
    const expected = resolveOwner(c, { spaceId: turnOwner.spaceId ?? undefined, channelId: turnOwner.channelId,
      senderId: turnOwner.senderId, kind: turnOwner.kind, threadId: turnOwner.threadId });
    return expected?.key === turnOwner.key ? turnOwner : null;
  }
  const space = c.spaces.find(s => s.channels.some(ch => ch.id === ctx.nativeChannelId));
  const owner = resolveOwner(c, { senderId: ctx.requesterSenderId, channelId: ctx.nativeChannelId,
    spaceId: space?.id, kind: space ? 'channel' : 'direct' });
  return ownerMatchesContext(owner, ctx, generation) ? owner : null;
}

export const toolsFor = owner => owner.kind === 'direct' ? PRIVATE_TOOLS : owner.audience === 'private' ? CHANNEL_TOOLS : PUBLIC_TOOLS;

export function createMemoryToolFactory(c, getMemory, turns) {
  return sharedFactory(c, getMemory, turns, (ctx, generation) => ownerFromToolContext(c, ctx, generation, turns));
}

export function createIsolatedReceiver(options) {
  return sharedReceiver({ ...options, policy: { resolveOwner: e => resolveOwner(options.config, e), validEventId, toolsFor } });
}

export function assertRuntime(cfg, c, workspaceDir) {
  assertIsolatedRuntime(cfg, c, workspaceDir, { platform: c.platform, publicTools: CHANNEL_TOOLS,
    publicReferences: ['DISCORD_ONBOARDING.md'] });
}

export const baseRuntime = () => ({ plugins: { entries: { discord: { enabled: false } } },
  memory: { search: { enabled: false, rememberAcrossConversations: false } },
  agents: { defaults: { skipBootstrap: true, compaction: { memoryFlush: { enabled: false } } } },
  tools: { allow: [...PUBLIC_TOOLS], fs: { workspaceOnly: true }, sessions: { visibility: 'self' }, agentToAgent: { enabled: false } } });
