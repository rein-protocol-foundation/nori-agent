import { adminTestMailbox, unsubscribeFooter } from './mail.mjs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createPartnershipStore, taskIdValid } from './store.mjs';
import { developmentChannelFor } from '@rein-protocol/slack-trust/slack-development';
import { partnershipControls, partnershipNamespace, partnershipStatusLabel } from './slack-controls.mjs';

const nativeId = value => typeof value === 'string' && /^[A-Z][A-Z0-9]{5,31}$/.test(value);
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const email = value => typeof value === 'string' && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value) && value.length <= 254;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const result = details => ({ content: [{ type: 'text', text: JSON.stringify(details) }], details });
// The compact Tool Search dispatcher: `tool_call` through OpenClaw 2026.9, `dispatch_action` from 2026.11.
const DISPATCH_TOOL_NAMES = new Set(['tool_call', 'dispatch_action']);
const unwrap = event => DISPATCH_TOOL_NAMES.has(event.toolName)
  ? { name: event.params?.id?.replace(/^openclaw:core:/, ''), params: event.params?.args } : { name: event.toolName, params: event.params };
const finalStates = new Set(['cancelled', 'accepted', 'unknown', 'blocked', 'resuming', 'dispatching', 'expired', 'superseded', 'preparing', 'pending_preview']);

// Commands have no stable event ID. Use one ledger slot per Slack thread, even
// across retries, restarts, recipient changes and interrupted preparation.
function syntheticTaskId(channel, threadId) {
  const id = hash(['synthetic-draft', channel.workspaceId, channel.channelId, threadId]);
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20, 32)}`;
}

// Keep command errors structured for callers. Never echo the input or a provider exception.
function commandRefusal(code) {
  switch (code) {
    case 'partnership_authority_unavailable':
      return 'Nori could not verify your permission in this thread. Check the Slack account and the approved thread.';
    case 'partnership_command_invalid':
      return 'Nori could not read that command. Check the command and its arguments.';
    case 'partnership_task_conflict':
      return 'Nori already has a draft record for this thread. Check its saved status before taking any further action.';
    case 'partnership_locked':
      return 'Nori cannot access this draft while an operation is pending. Ask an administrator to check the saved status. Do not resend.';
    case 'partnership_approver_changed':
    case 'partnership_decision_stale':
      return 'Nori cannot use this approval after a change. Check the latest draft and designated approver in the original thread.';
    case 'partnership_no_receipt':
    case 'partnership_provider_evidence_mismatch':
      return 'Nori could not verify delivery. Ask an administrator to check the provider receipt. Do not resend.';
    default:
      return 'Nori could not confirm this request. Check your access and the saved draft status in the original thread before taking any further action.';
  }
}

export function formatPartnershipReport(details) {
  const lines = [`Nori · Partnership test draft — ${details.status}`, `Task: ${details.taskId} · version ${details.version}`];
  if (details.material) lines.push(details.status === 'expired' ? 'Saved draft (approval expired):'
    : 'Proposed action: send this exact plain-text draft once to the designated test recipient.',
    `From: ${details.material.from}`, `Test recipient: ${details.material.to}`, `Subject: ${details.material.subject}`,
    '', details.material.text, '', `Selected entry: ${details.material.entry}`, `Source task: ${details.material.sourceTaskId}`);
  if (details.approverId) lines.push(`Designated approver: ${details.approverId}`);
  if (details.expiresAt) lines.push(`Approval expires: ${new Date(details.expiresAt).toISOString()}`);
  if (details.approvalMode === 'buttons' && details.status === 'awaiting_approval') lines.push('', '请核对以上完整草稿，然后使用同一线程中的「批准并发送测试邮件」或「取消」按钮，无需输入命令。');
  else if (details.approveCommand) lines.push('',
    'Slack: reply in this same thread as a plain-text message. Add one space before / so Slack does not intercept it as an app slash command. Send only the command, without a signature or connector attribution.',
    'Approve this exact draft:', details.approveCommand, 'Cancel:', details.cancelCommand);
  if (details.receipt) lines.push(`Resend accepted: ${details.receipt.id}. ${details.receipt.deliveryVerified ? 'Provider evidence verified delivery.' : 'Delivery is not verified.'}`);
  if (details.providerEvidence) lines.push(`Latest provider event: ${details.providerEvidence.lastEvent ?? 'unknown'}`);
  if (details.blocker) lines.push(`Blocked: ${details.blocker}`);
  return lines.join('\n');
}

export function validatePartnershipConfig(raw = {}) {
  if (raw.enabled !== true) return { enabled: false };
  const channel = raw.channel;
  const pins = [raw.syntheticDraftThreadId, raw.syntheticAdminDraftThreadId].filter(id => id !== undefined);
  if (!channel || !text(channel.accountId, 128) || !nativeId(channel.workspaceId) || !nativeId(channel.channelId) ||
      !/^[a-z0-9][a-z0-9_-]*$/.test(channel.agentId ?? '') || !/^[A-Z][A-Z0-9_]*$/.test(channel.botTokenEnvVar ?? '') ||
      !email(raw.from) || !Array.isArray(raw.testRecipients) || !raw.testRecipients.length || raw.testRecipients.length > 10 ||
      raw.testRecipients.some(value => !email(value)) || (raw.approverId !== undefined && !nativeId(raw.approverId)) ||
      (raw.syntheticDraftThreadId !== undefined && raw.testRecipients.length !== 1) ||
      new Set(pins).size !== pins.length ||
      (pins.length && (pins.some(id => typeof id !== 'string' || !/^[1-9]\d{9}\.\d{6}$/.test(id)) ||
        !/^[UW][A-Z0-9]{5,31}$/.test(raw.approverId ?? '') || !/^[CG]/.test(channel.channelId))) ||
      (raw.approvalTtlMs !== undefined && (!Number.isSafeInteger(raw.approvalTtlMs) || raw.approvalTtlMs < 1000 || raw.approvalTtlMs > 86_400_000)) ||
      !/^[A-Z][A-Z0-9_]*$/.test(raw.apiKeyEnvVar ?? 'RESEND_API_KEY')) throw Error('partnership_config_invalid');
  return { enabled: true, channel: { ...channel }, from: raw.from, testRecipients: [...new Set(raw.testRecipients)],
    syntheticDraftThreadId: raw.syntheticDraftThreadId,
    syntheticAdminDraftThreadId: raw.syntheticAdminDraftThreadId,
    approverId: raw.approverId, approvalTtlMs: raw.approvalTtlMs ?? 3_600_000, apiKeyEnvVar: raw.apiKeyEnvVar ?? 'RESEND_API_KEY' };
}

export function assertPartnershipRuntimeConfig(config, host) {
  if (!config.enabled) return;
  const entry = host.plugins?.entries?.['rein-partnership'];
  const agent = host.agents?.entries?.[config.channel.agentId] ?? host.agents?.list?.find(value => value.id === config.channel.agentId);
  if (entry?.hooks?.allowConversationAccess !== true || !agent ||
      (agent.sandbox?.mode ?? host.agents?.defaults?.sandbox?.mode) !== 'off')
    throw Error('partnership_runtime_invalid: grant conversation hooks and configure the trusted parent sandbox off');
}

/** A fixed action association and receipt ledger, not a replacement task scheduler. */
export function createPartnershipWorkflow({ config, liveConfig, authorize, stateDir, lobster, mail, publishControls, clock = Date.now, store = createPartnershipStore(stateDir) }) {
  const turns = new Map(), calls = new Map();
  const scopeOf = source => ({ agentId: source.agentId, accountId: source.accountId, workspaceId: config.channel.workspaceId, channelId: config.channel.channelId,
    sessionKey: source.sessionKey, threadId: source.threadId == null ? null : String(source.threadId) });
  const membership = async source => {
    try { return await authorize(source) === true; } catch { return false; }
  };
  const requireScope = (record, source, decision = false) => {
    if (!record || !isDeepStrictEqual(record.scope, scopeOf(source)) ||
        (record.adminDraft && (!record.syntheticDraft || !adminThreadCurrent(source))) ||
        !(decision ? [record.approverId] : [record.initiator, record.approverId]).includes(source.senderId))
      throw Error('partnership_unavailable');
  };
  const publicRecord = record => {
    const value = { status: record.status, taskId: record.taskId, version: record.version, material: record.material,
      approverId: record.approverId, digest: record.digest, checkpointId: record.checkpoint?.approvalId,
      expiresAt: record.expiresAt, receipt: record.receipt, blocker: record.blocker, providerEvidence: record.providerEvidence,
      ...(record.controls ? { approvalMode: 'buttons' } : {}),
      ...(record.syntheticDraft ? { syntheticDraft: true } : {}),
      notice: 'Test recipient only. A provider receipt proves acceptance; delivery requires provider delivery evidence.' };
    if (record.status === 'awaiting_approval') {
      const tail = `${record.taskId} ${record.version} ${record.digest} ${record.checkpoint.approvalId}`;
      if (!record.controls) {
        value.approveCommand = `/partnership approve ${tail}`; value.cancelCommand = `/partnership cancel ${tail}`;
      }
      value.proposedAction = 'Send the exact displayed plain-text draft once to the designated test recipient.';
    }
    return value;
  };
  const read = async (taskId, source) => { const record = await store.read(taskId); requireScope(record, source); return record; };
  const statusRecord = record => {
    // A status read must leave the saved decision and native checkpoint untouched.
    if (record.status === 'awaiting_approval' && clock() >= record.expiresAt)
      return publicRecord({ ...record, status: 'expired', blocker: 'Approval expired; no send attempted.' });
    return publicRecord(record);
  };
  // Only the native command selects this route. Never add its address to the tool enum.
  // Persist the route so an old card cannot fall back to a different pin after rollback.
  function adminThreadCurrent(source) {
    try {
      const host = liveConfig();
      assertPartnershipRuntimeConfig(config, host);
      const entry = host.plugins?.entries?.['rein-partnership'];
      const current = entry?.config;
      return Boolean(config.syntheticAdminDraftThreadId && source.threadId === config.syntheticAdminDraftThreadId &&
        config.approverId === source.senderId && host.plugins.enabled !== false && entry.enabled === true && current.enabled === true &&
        current.syntheticAdminDraftThreadId === source.threadId && current.approverId === source.senderId &&
        current.from === config.from && isDeepStrictEqual(current.channel, config.channel) &&
        Array.isArray(host.commands?.ownerAllowFrom) && host.commands.ownerAllowFrom.includes('slack:' + source.senderId));
    } catch { return false; }
  }
  function allowedRecipient(to, source, adminDraft) {
    return adminDraft ? to === adminTestMailbox && adminThreadCurrent(source) : config.testRecipients.includes(to);
  }
  async function prepare(args, source, current, { preview, syntheticDraft = false, adminDraft = false, ...controlsContext }) {
    if (!text(args.sourceTaskId, 512) || !text(args.entry, 4000) || !allowedRecipient(args.to, source, adminDraft) ||
        !text(args.subject, 500) || /[\r\n]/.test(args.subject) || !text(args.text, 32_000) ||
        Object.keys(args).some(key => !['action', 'sourceTaskId', 'entry', 'to', 'subject', 'text', 'taskId', 'expectedVersion'].includes(key)) ||
        (args.taskId !== undefined && (!taskIdValid(args.taskId) || !Number.isSafeInteger(args.expectedVersion))) ||
        (args.taskId === undefined && args.expectedVersion !== undefined)) throw Error('partnership_material_invalid');
    const taskId = syntheticDraft ? syntheticTaskId(config.channel, source.threadId) : args.taskId ?? randomUUID();
    return store.locked(taskId, async () => {
      const old = await store.read(taskId);
      if (args.taskId) {
        requireScope(old, source);
        if (old.syntheticDraft || old.initiator !== source.senderId || old.status !== 'awaiting_approval' || old.version !== args.expectedVersion)
          throw Error('partnership_supersession_unavailable');
        old.status = 'superseded'; await current(); await store.write(old);
        try { await lobster.resume({ checkpoint: old.checkpoint, approve: false, actor: source.senderId }); } catch { /* Old association is permanently unsendable. */ }
      } else if (old) throw Error('partnership_task_conflict');
      const material = { sourceTaskId: args.sourceTaskId, entry: args.entry, from: config.from, to: args.to, subject: args.subject, text: args.text + unsubscribeFooter };
      const record = { taskId, version: (old?.version ?? 0) + 1, scope: scopeOf(source), initiator: source.senderId,
        ...(syntheticDraft ? { syntheticDraft: true } : {}),
        ...(adminDraft ? { adminDraft: true } : {}),
        approverId: config.approverId ?? source.senderId, material, materialHash: hash(material), status: 'preparing',
        createdAt: clock(), expiresAt: clock() + config.approvalTtlMs };
      await current(); await store.write(record);
      let envelope;
      try { envelope = await lobster.prepare({ material, initiator: record.initiator, approver: record.approverId }); }
      catch { /* Preserve an interrupted prepare as a blocker; never restart implicitly. */ }
      if (!envelope?.ok || envelope.status !== 'needs_approval' || !text(envelope.requiresApproval?.resumeToken, 16_384) ||
          !/^[A-Za-z0-9_-]{1,128}$/.test(envelope.requiresApproval?.approvalId ?? '') ||
          !/^[0-9a-f]{64}$/.test(envelope.requiresApproval?.templateDigest ?? '') ||
          !isDeepStrictEqual(envelope.requiresApproval.items, [material])) {
        record.status = 'blocked'; record.blocker = 'Native approval checkpoint or exact preview unavailable; preparation was not rerun.';
      } else {
        record.checkpoint = { resumeToken: envelope.requiresApproval.resumeToken, approvalId: envelope.requiresApproval.approvalId,
          templateDigest: envelope.requiresApproval.templateDigest };
        record.digest = hash([taskId, record.version, record.materialHash, record.scope, record.approverId, record.expiresAt, record.checkpoint]);
        record.status = 'awaiting_approval';
      }
      await current(); await store.write(record);
      if (record.status === 'awaiting_approval') {
        if (publishControls) record.controls = { nonce: randomUUID() };
        const details = publicRecord(record);
        record.status = 'pending_preview'; await store.write(record);
        try {
          // Fixed synthetic material fits on the button card itself.
          if (!syntheticDraft) { await current(); await preview(details); }
          await current();
          if (publishControls) {
            record.controls.messageId = await publishControls({ details, nonce: record.controls.nonce, source, current, ...controlsContext });
            if (!/^\d+\.\d+$/.test(record.controls.messageId ?? '')) throw Error('partnership_interactive_receipt_unavailable');
            await current();
          }
          record.status = 'awaiting_approval';
        } catch {
          record.status = 'blocked'; record.blocker = 'Exact approval preview delivery or current invocation could not be confirmed; no send is authorized.';
        }
        await store.write(record);
      }
      return publicRecord(record);
    });
  }
  function commandSource(ctx) {
    // Slack's native command authorization lowercases allow-list identities.
    // Restore the canonical ID only after validating its ASCII ID shape.
    const senderId = typeof ctx.senderId === 'string' && /^[UuWw][A-Za-z0-9]{5,31}$/.test(ctx.senderId)
      ? ctx.senderId.toUpperCase() : undefined;
    const channel = /^(?:slack:)?(?:channel:)?([A-Z][A-Z0-9]{5,31})$/.exec(ctx.to ?? '')?.[1];
    if (ctx.channel !== 'slack' || ctx.isAuthorizedSender !== true || channel !== config.channel.channelId ||
        ctx.accountId !== config.channel.accountId || ctx.agentId !== config.channel.agentId || !senderId || !text(ctx.sessionKey, 1024))
      throw Error('partnership_authority_unavailable');
    return { channel: 'slack', accountId: ctx.accountId, agentId: ctx.agentId, sessionKey: ctx.sessionKey,
      senderId, chatId: channel, threadId: ctx.messageThreadId,
      runId: `partnership-command:${randomUUID()}`, trigger: 'user', messageProvider: 'slack' };
  }
  async function prepareTest(ctx, source) {
    const thread = source.threadId;
    const adminDraft = thread === config.syntheticAdminDraftThreadId;
    const { agentId, accountId, channelId } = config.channel;
    const suffix = `channel:${channelId.toLowerCase()}:thread:${thread}`;
    const prefix = `agent:${agentId}:slack:`;
    if (!thread || source.senderId !== config.approverId ||
        (adminDraft ? !adminThreadCurrent(source) : thread !== config.syntheticDraftThreadId || config.testRecipients.length !== 1) ||
        (ctx.channelId !== undefined && ctx.channelId !== 'slack') ||
        (ctx.threadParentId !== undefined && ctx.threadParentId !== channelId) ||
        ctx.gatewayClientScopes !== undefined || !publishControls ||
        ![prefix + suffix, prefix + accountId.toLowerCase() + ':' + suffix].includes(source.sessionKey))
      throw Error('partnership_authority_unavailable');
    const assertCurrent = () => {
      ctx.assertOwnerCurrent?.();
      if (adminDraft && !adminThreadCurrent(source)) throw Error('partnership_authority_unavailable');
    };
    const current = async () => {
      if (!await membership(source)) throw Error('partnership_authority_unavailable');
      assertCurrent();
    };
    const details = await prepare({
      sourceTaskId: 'slack-synthetic-draft', entry: 'Synthetic test only. No partner outreach.',
      to: adminDraft ? adminTestMailbox : config.testRecipients[0], subject: 'Nori email approval test',
      text: 'This is a synthetic test of the Slack email approval buttons. No reply or action is needed.',
    }, source, current, { syntheticDraft: true, adminDraft, assertInvocationCurrent: assertCurrent });
    return details.status === 'awaiting_approval' ? { suppressReply: true, details }
      : { text: 'Nori 未能确认测试草稿已展示，已阻止发送。请核对保存状态。', details };
  }
  function requireSyntheticButton(record, source) {
    if (record.syntheticDraft && (!source.buttonMessageId || source.buttonMessageId !== record.controls?.messageId ||
        config.approverId !== source.senderId || !allowedRecipient(record.material.to, source, record.adminDraft) ||
        (!record.adminDraft && (config.syntheticDraftThreadId !== source.threadId || config.testRecipients.length !== 1))))
      throw Error('partnership_unavailable');
  }
  async function decide(parts, source) {
    const [action, taskId, version, digest, checkpointId] = parts;
    if (parts.length !== 5 || !taskIdValid(taskId) || !/^[1-9][0-9]{0,8}$/.test(version) || !/^[0-9a-f]{64}$/.test(digest) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(checkpointId)) throw Error('partnership_command_invalid');
    return store.locked(taskId, async () => {
      const record = await read(taskId, source); requireScope(record, source, true);
      requireSyntheticButton(record, source);
      if (record.approverId !== (config.approverId ?? record.initiator)) throw Error('partnership_approver_changed');
      if (record.version !== Number(version) || record.digest !== digest || record.checkpoint?.approvalId !== checkpointId)
        throw Error('partnership_decision_stale');
      if (finalStates.has(record.status)) return publicRecord(record);
      if (record.status !== 'awaiting_approval') throw Error('partnership_checkpoint_unavailable');
      if (!await membership(source)) throw Error('partnership_authority_unavailable');
      requireSyntheticButton(record, source);
      if (clock() >= record.expiresAt) {
        record.status = 'expired'; record.blocker = 'Approval expired; no send attempted.'; await store.write(record); return publicRecord(record);
      }
      record.decision = { actor: source.senderId, action, at: clock(), digest, checkpointId };
      record.status = action === 'cancel' ? 'cancelled' : 'resuming';
      await store.write(record);
      let resumed;
      try { resumed = await lobster.resume({ checkpoint: record.checkpoint, approve: action === 'approve', actor: source.senderId }); }
      catch { /* Resume uncertainty must never cause a replay. */ }
      if (action === 'cancel') {
        if (!resumed?.ok || resumed.status !== 'cancelled') record.blocker = 'Cancellation is durable; native checkpoint cleanup was not confirmed.';
        await store.write(record); return publicRecord(record);
      }
      if (!resumed?.ok || resumed.status !== 'ok' || !isDeepStrictEqual(resumed.output, [record.material]) || hash(record.material) !== record.materialHash) {
        record.status = 'blocked'; record.blocker = 'Native checkpoint missing, invalid, or resumed material mismatch; no send attempted.';
        await store.write(record); return publicRecord(record);
      }
      if (!await membership(source) || clock() >= record.expiresAt || !allowedRecipient(record.material.to, source, record.adminDraft) || record.material.from !== config.from) {
        record.status = 'blocked'; record.blocker = 'Authority, test-recipient configuration, or approval expiry changed before dispatch; no send attempted.';
        await store.write(record); return publicRecord(record);
      }
      // The durable claim precedes the only POST. A crash on either side is never an automatic retry.
      record.status = 'dispatching';
      record.intent = { idempotencyKey: `partnership/${taskId}/${record.version}/${record.materialHash}`, at: clock(), materialHash: record.materialHash };
      await store.write(record);
      if (record.adminDraft && !adminThreadCurrent(source)) {
        record.status = 'blocked'; record.blocker = 'Administrator thread authorization expired before dispatch. No send attempted.';
        await store.write(record); return publicRecord(record);
      }
      try {
        const receipt = await mail.send(resumed.output[0], record.intent.idempotencyKey);
        if (!receipt || receipt.provider !== 'resend' || receipt.accepted !== true || !/^[A-Za-z0-9_-]{1,128}$/.test(receipt.id ?? '')) throw Error('invalid_receipt');
        record.receipt = receipt; record.status = 'accepted';
      } catch {
        record.status = 'unknown'; record.blocker = 'Send outcome uncertain. Do not retry; reconcile provider evidence or require operator resolution.';
      }
      await store.write(record); return publicRecord(record);
    });
  }
  async function reconcile(taskId, source) {
    return store.locked(taskId, async () => {
      const record = await read(taskId, source);
      requireSyntheticButton(record, source);
      if (!record.receipt?.id) throw Error('partnership_no_receipt: unknown sends require operator evidence; no retry');
      const evidence = await mail.retrieve(record.receipt.id);
      if (!await membership(source)) throw Error('partnership_authority_unavailable');
      requireSyntheticButton(record, source);
      if (evidence.id !== record.receipt.id || evidence.from !== record.material.from || !isDeepStrictEqual(evidence.to, [record.material.to]) ||
          evidence.subject !== record.material.subject || evidence.text !== record.material.text) throw Error('partnership_provider_evidence_mismatch');
      record.providerEvidence = { id: evidence.id, lastEvent: evidence.last_event, checkedAt: clock() };
      record.receipt.deliveryVerified = record.receipt.deliveryVerified === true || evidence.last_event === 'delivered';
      await store.write(record); return publicRecord(record);
    });
  }
  return {
    async interactive(ctx) {
      try {
        if (!config.enabled || ctx.channel !== 'slack' || ctx.auth?.isAuthorizedSender !== true ||
            ctx.accountId !== config.channel.accountId || ctx.conversationId !== config.channel.channelId ||
            ctx.interaction?.namespace !== partnershipNamespace || ctx.interaction.kind !== 'button' || !nativeId(ctx.senderId))
          throw Error('partnership_authority_unavailable');
        const parts = ctx.interaction.payload?.split(':') ?? [];
        const [action, taskId, nonce] = parts;
        if (parts.length !== 3 || !['approve', 'cancel', 'reconcile'].includes(action) || !taskIdValid(taskId) || !taskIdValid(nonce))
          throw Error('partnership_command_invalid');
        const record = await store.read(taskId);
        // Restore the host-owned session only after matching the persisted native message binding.
        if (!record?.controls?.messageId || record.controls.nonce !== nonce || record.controls.messageId !== ctx.interaction.messageTs ||
            record.scope.accountId !== ctx.accountId || record.scope.channelId !== ctx.conversationId ||
            record.scope.workspaceId !== config.channel.workspaceId || record.scope.agentId !== config.channel.agentId ||
            record.scope.threadId !== (ctx.threadId == null ? null : String(ctx.threadId)) ||
            record.approverId !== ctx.senderId || record.approverId !== (config.approverId ?? record.initiator))
          throw Error('partnership_unavailable');
        const source = { ...record.scope, channel: 'slack', chatId: ctx.conversationId, senderId: ctx.senderId,
          buttonMessageId: ctx.interaction.messageTs, runId: `partnership-interaction:${randomUUID()}`, trigger: 'user', messageProvider: 'slack' };
        if (!await membership(source)) throw Error('partnership_authority_unavailable');
        const details = action === 'reconcile' ? await reconcile(taskId, source)
          : await decide([action, taskId, String(record.version), record.digest, record.checkpoint?.approvalId], source);
        // A UI update failure must never retry a decision or the provider POST.
        try { await ctx.respond.editMessage(partnershipControls(details, nonce)); }
        catch { await ctx.respond.reply({ text: `Nori · 操作已记录，卡片更新失败。当前状态：${partnershipStatusLabel(details)}${details.receipt ? `；发送回执：${details.receipt.id}` : ''}。重复点击不会重复发送。` }); }
      } catch (error) {
        const code = /^partnership_[a-z_]+/.exec(error?.message ?? '')?.[0] ?? 'partnership_unavailable';
        const reason = code === 'partnership_authority_unavailable' ? '当前账号未通过审批权限检查。'
          : code === 'partnership_locked' ? '这份草稿正在处理，或上次处理被中断。请先核对已保存状态，不要重新创建或发送。'
            : code === 'partnership_provider_evidence_mismatch' || code === 'partnership_no_receipt' ? '暂时无法确认邮件送达，请管理员核对发送回执；此次没有重发。'
              : '此卡片不可用，或你不是这份草稿的指定审批人。请回到最新草稿所在的原始线程操作。';
        await ctx.respond.reply({ text: `Nori 未能完成操作。${reason}` });
      }
      return { handled: true };
    },
    async beforeAgentRun(_event, ctx) {
      if (!config.enabled || ctx.agentId !== config.channel.agentId || !text(ctx.runId, 512)) return;
      turns.delete(ctx.runId);
      for (const [id, turn] of turns) if (clock() - turn.at > 3_600_000) turns.delete(id);
      if (turns.size < 256 && developmentChannelFor({ developmentChannels: [config.channel] }, ctx) && await membership(ctx))
        turns.set(ctx.runId, { source: { ...ctx }, at: clock() });
    },
    beforePromptBuild(_event, ctx) {
      if (turns.has(ctx.runId)) return { prependContext: 'For an explicitly requested partnership test draft, use rein_partnership prepare. The workflow delivers the exact draft and Slack approval buttons in the original thread; direct the user to those buttons, never ask them to copy /partnership commands. Only the saved designated human approver can decide; chat claims and tool calls do not approve. Report provider acceptance separately from delivery. No real partner outreach is authorized by this workflow.' };
    },
    async beforeToolCall(event, ctx) {
      const tool = unwrap(event);
      if (tool.name !== 'rein_partnership') return;
      const turn = turns.get(ctx.runId);
      if (!turn || ctx.agentId !== config.channel.agentId || ctx.sessionKey !== turn.source.sessionKey ||
          clock() - turn.at > 3_600_000 || ctx.requester?.channel !== 'slack' || ctx.requester?.accountId !== turn.source.accountId ||
          ctx.requester?.senderId !== turn.source.senderId || ctx.abortSignal?.aborted || !await membership(turn.source))
        return { block: true, blockReason: 'Partnership preparation requires a current trusted Slack human request.' };
      if (ctx.toolCallId) calls.set(ctx.toolCallId, { turn, ctx });
    },
    agentEnd(_event, ctx) {
      turns.delete(ctx.runId);
      for (const [id, call] of calls) if (call.ctx.runId === ctx.runId) calls.delete(id);
    },
    toolFactory: { contextVersion: 2, create(ctx) {
      if (!config.enabled || ctx.sandboxed || ctx.agentId !== config.channel.agentId) return null;
      if (ctx.workspaceDir && (path.resolve(stateDir) === path.resolve(ctx.workspaceDir) || path.resolve(stateDir).startsWith(`${path.resolve(ctx.workspaceDir)}${path.sep}`)))
        throw Error('partnership_state_must_be_outside_workspace');
      return { name: 'rein_partnership', label: 'Partnership test draft', description: 'Prepare one exact partnership email for a configured test recipient and native human approval. Cannot approve or send by tool call.',
        parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
          action: { type: 'string', enum: ['prepare', 'status'] }, taskId: { type: 'string' }, expectedVersion: { type: 'integer', minimum: 1 },
          sourceTaskId: { type: 'string', maxLength: 512 }, entry: { type: 'string', maxLength: 4000 },
          to: { type: 'string', enum: config.testRecipients }, subject: { type: 'string', maxLength: 500 }, text: { type: 'string', maxLength: 32_000 },
        } },
        async execute(toolCallId, args) {
          const call = calls.get(toolCallId); calls.delete(toolCallId);
          const current = async () => {
            ctx.assertInvocationCurrent();
            if (!call || turns.get(call.ctx.runId) !== call.turn || clock() - call.turn.at > 3_600_000 || call.ctx.abortSignal?.aborted ||
                ctx.sessionKey !== call.turn.source.sessionKey || ctx.requesterSenderId !== call.turn.source.senderId ||
                !await membership(call.turn.source)) throw Error('partnership_authority_unavailable');
            ctx.assertInvocationCurrent();
          };
          await current();
          const route = ctx.deliveryContext;
          const routeChannel = /^(?:slack:)?(?:channel:)?([A-Z][A-Z0-9]{5,31})$/.exec(route?.to ?? '')?.[1];
          if (!route || route.channel !== 'slack' || route.accountId !== config.channel.accountId || routeChannel !== config.channel.channelId)
            throw Error('partnership_delivery_scope_unavailable');
          const source = { ...call.turn.source, threadId: route.threadId };
          if (args.action === 'prepare') {
            if (typeof ctx.delivery?.send !== 'function') throw Error('partnership_preview_delivery_unavailable');
            const details = await prepare(args, source, current, {
              preview: details => ctx.delivery.send({ text: formatPartnershipReport(details) }),
              assertInvocationCurrent: () => ctx.assertInvocationCurrent(), signal: call.ctx.abortSignal,
            });
            return result(details);
          }
          if (args.action === 'status' && taskIdValid(args.taskId)) return result(statusRecord(await read(args.taskId, source)));
          throw Error('partnership_action_invalid');
        },
      };
    } },
    async command(ctx) {
      try {
        if (!config.enabled) throw Error('partnership_disabled');
        const source = commandSource(ctx);
        if (!await membership(source)) throw Error('partnership_authority_unavailable');
        const parts = (ctx.args ?? '').trim().split(/\s+/);
        if (parts.length === 1 && parts[0] === 'prepare-test') return await prepareTest(ctx, source);
        let details;
        if (['approve', 'cancel'].includes(parts[0])) details = await decide(parts, source);
        else if (['status', 'reconcile'].includes(parts[0]) && parts.length === 2 && taskIdValid(parts[1])) {
          if (parts[0] === 'status') {
            const record = await read(parts[1], source); details = statusRecord(record);
            if (['preparing', 'pending_preview', 'resuming', 'dispatching'].includes(record.status)) details.blocker = 'Interrupted or in-flight operation; inspect durable evidence and resolve explicitly. No automatic retry.';
          } else details = await reconcile(parts[1], source);
        } else throw Error('partnership_command_invalid');
        return { text: formatPartnershipReport(details), details };
      } catch (error) {
        const code = /^partnership_[a-z_]+/.exec(error?.message ?? '')?.[0] ?? 'partnership_unavailable';
        return { text: commandRefusal(code), details: { status: 'unavailable', error: code } };
      }
    },
  };
}
