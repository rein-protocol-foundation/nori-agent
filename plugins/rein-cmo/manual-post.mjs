import { registerVideo } from './video-research.mjs';
import { marketingStatus, statusTopics, weeklyQuestion } from './marketing-status.mjs';
import { deliveryQuestion } from './weekly-updates.mjs';
import { asksForOrigin, reportAnswers, reportOrigin, readReviewParent, weeklyThread } from './report-threads.mjs';
import { randomUUID } from 'node:crypto';
import { hasHandoffs, matchingCard, settings, viewDraft } from './editorial.mjs';
import { readImage } from './images.mjs';
import { audit, requireValue, transaction, withStore } from './state.mjs';
import { makeSlackAuthorization } from './slack-authority.mjs';
import { postingContext } from './posting-context.mjs';

const receipt = /^https:\/\/(?:www\.)?x\.com\/reinfoundation\/status\/([1-9]\d{0,19})\/?(?:\?[^\s<>|]*)?$/i;
const eligible = draft => ['ready_to_publish', 'scheduled', 'manual_only'].includes(draft.status)
  && draft.approvedVersion === draft.version && draft.aiReview?.verdict === 'PASS';

// Only Slack delivery metadata lives here. Approval and publication remain in the editorial ledger.
function write(path, fn) {
  return withStore(path, false, db => transaction(db, true, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS manual_cards (
      draftId TEXT NOT NULL, version INTEGER NOT NULL, accountId TEXT NOT NULL,
      route TEXT NOT NULL, thread TEXT, claimedAt TEXT NOT NULL,
      PRIMARY KEY(draftId,version), UNIQUE(route,thread),
      FOREIGN KEY(draftId,version) REFERENCES draft_versions(draftId,version)
    ) STRICT`);
    return fn(db);
  }));
}

function nextDraft(db, route, at) {
  if (!db) return;
  const { accountId, pauseReason } = settings(db);
  if (!accountId || pauseReason) return;
  const hasCards = db.prepare("SELECT 1 FROM sqlite_master WHERE name='manual_cards'").get();
  const handoffs = hasHandoffs(db);
  const selection = handoffs ? `CASE WHEN EXISTS (SELECT 1 FROM manual_handoffs WHERE draftId=d.id AND version=d.currentVersion)
    THEN EXISTS (
    SELECT 1 FROM manual_handoffs h WHERE h.draftId=d.id AND h.version=d.currentVersion
      AND h.accountId=? AND h.route=?) ELSE currentVersion=approvedVersion END` : 'currentVersion=approvedVersion';
  const rows = db.prepare(`SELECT id FROM drafts d WHERE (${selection})
    AND kind IN ('original','trend_reply','manual_reply')
    ${hasCards ? 'AND NOT EXISTS (SELECT 1 FROM manual_cards WHERE draftId=d.id AND version=d.currentVersion)' : ''}
    AND NOT EXISTS (SELECT 1 FROM publications WHERE draftId=d.id AND state IN ('published','reconcile_pending'))
    ORDER BY updatedAt`).all(...(handoffs ? [accountId, route] : []));
  for (const { id } of rows) {
    const draft = viewDraft(db, id, at);
    if (hasCards && matchingCard(db, draft, accountId, route)) continue;
    if (eligible(draft) || (draft.manualCard === 'queued' && draft.status === 'editorial_review' &&
        draft.aiReview?.verdict === 'PASS')) return draft;
  }
}

function claim(db, route, at) {
  const draft = nextDraft(db, route, at);
  if (!draft) return;
  const image = draft.image && readImage(db, draft);
  db.prepare('INSERT INTO manual_cards VALUES (?,?,?,?,NULL,?)')
    .run(draft.id, draft.version, settings(db).accountId, route, at);
  return { draft, image };
}

function record(db, row, postId, actor, at) {
  const draft = viewDraft(db, row.draftId, at);
  const found = db.prepare('SELECT draftId,version FROM publications WHERE postId=?').get(postId);
  const card = matchingCard(db, draft, row.accountId, row.route);
  if (found?.draftId === row.draftId && (found.version === row.version ||
      (found.version === draft.version && card?.thread === row.thread))) return;
  requireValue(!found && card?.thread === row.thread &&
    (draft.approvedVersion === draft.version || (draft.manualCard === 'sent' && draft.aiReview?.verdict === 'PASS')) &&
    row.accountId === settings(db).accountId && !['published','reconcile_pending'].includes(draft.status) &&
    postId !== draft.parentPostId && !(draft.kind === 'manual_reply' && draft.sourceUrl.replace(/\/$/, '').endsWith('/' + postId)),
  'receipt_mismatch');
  const url = 'https://x.com/reinfoundation/status/' + postId;
  db.prepare(`INSERT INTO publications
    (id,draftId,version,accountId,state,claimedAt,updatedAt,postId,publishedAt,url,verification)
    VALUES (?,?,?,?,'published',?,?,?,?,?,'owner_reported')`)
    .run(randomUUID(), row.draftId, draft.version, row.accountId, row.claimedAt, at, postId, at, url);
  audit(db, 'manual_publish', actor, at, 'Owner reported URL in the delivery thread', row.draftId, draft.version);
}

const cardAction = draft => '如果你觉得合适，请用 @reinfoundation 手动' +
  (draft.kind === 'original' ? '发帖' : '回复原帖') + '。发完后，在这里单独回复新帖链接就好。';

export function cardBlocks(draft, at, owner) {
  const target = draft.parentPostId ? 'https://x.com/i/web/status/' + draft.parentPostId :
    draft.kind === 'manual_reply' ? draft.sourceUrl : null;
  const section = text => ({ type: 'section', text: { type: 'plain_text', text, emoji: false } });
  const recommendation = draft.kind === 'manual_reply' && owner && draft.origin?.recommendation;
  let opening = section(draft.kind === 'original' ? '这条推文审过了，你看这样发合适吗？' : '这条回复审过了，你看这样回合适吗？');
  if (recommendation) {
    // Only the verified Slack owner and the validated status URL enter mrkdwn.
    const author = new URL(target).pathname.split('/')[1];
    opening = { type: 'section', text: { type: 'mrkdwn', verbatim: true,
      text: `<@${owner}> 这条回复审过了。请先看一下 <${target}|@${author} 的原帖>，你觉得这样回合适吗？` } };
  }
  return [
    opening,
    section(draft.body),
    ...(target && !recommendation ? [section('回复目标\n' + target)] : []),
    ...postingContext({ ...draft, topicReason: recommendation || draft.topicReason }, 'zh', Date.parse(at)).map(section),
    ...(draft.image ? [section('配图在这条消息下。')] : []),
    ...(!target && draft.sourceUrl && !draft.body.includes(draft.sourceUrl) ? [section('来源\n' + draft.sourceUrl)] : []),
    section(cardAction(draft)),
  ];
}

async function sendCard({ scope, owner }, draft, image, at, fetchImpl) {
  const token = process.env[scope.botTokenEnvVar];
  const channel = scope.channelId;
  const signal = AbortSignal.timeout(30000);
  async function api(method, params, form = false) {
    const response = await fetchImpl('https://slack.com/api/' + method, {
      method: 'POST', signal, redirect: 'error', headers: { authorization: 'Bearer ' + token,
        'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8' },
      body: form ? new URLSearchParams(params) : JSON.stringify(params),
    });
    const data = await response.json();
    requireValue(response.ok && data.ok, 'slack_delivery_failed');
    return data;
  }
  const mention = owner && draft.kind === 'manual_reply' && draft.origin?.recommendation ? `<@${owner}> ` : '';
  const card = { channel, text: mention + cardAction(draft), blocks: cardBlocks(draft, at, owner),
    unfurl_links: false, unfurl_media: false };
  const root = await api('chat.postMessage', image ? { channel, text: '正在附加已审核的配图，请等待完整稿件。' } : card);
  requireValue(root.channel === channel && /^\d+\.\d+$/.test(root.ts), 'invalid_slack_receipt');
  if (image) {
    const filename = image.mimeType === 'image/png' ? 'post.png' : 'post.jpg';
    const upload = await api('files.getUploadURLExternal', { filename, length: image.buffer.length }, true);
    requireValue(new URL(upload.upload_url).origin === 'https://files.slack.com' && upload.file_id, 'invalid_upload');
    const result = await fetchImpl(upload.upload_url, { method: 'POST', body: image.buffer, signal, redirect: 'error',
      headers: { 'content-type': 'application/octet-stream' } });
    requireValue(result.ok, 'upload_failed');
    await api('files.completeUploadExternal', { files: [{ id: upload.file_id, title: filename }], channel_id: channel, thread_ts: root.ts });
    await api('chat.update', { ...card, ts: root.ts });
  }
  return root.ts;
}

export function manualPosts(currentConfig, hostConfig, { authorize = makeSlackAuthorization(), fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString() } = {}) {
  function destination() {
    const config = currentConfig();
    const scope = config?.slackMemberChannels?.find(s => s.channelId === config.manualPostChannelId);
    const owners = hostConfig()?.commands?.ownerAllowFrom?.filter(id => /^slack:U[A-Z0-9]+$/.test(id)) ?? [];
    if (!scope || owners.length !== 1) return;
    const owner = owners[0].slice(6);
    return { path: config.dbPath, scope, owner, route: [scope.workspaceId, scope.accountId, scope.channelId].join(':') };
  }
  async function allowed(dest, sessionKey) {
    const { owner, scope } = dest;
    const ok = await authorize(scope, { channel: 'slack', accountId: scope.accountId, agentId: scope.agentId,
      chatId: scope.channelId, trigger: 'user', senderId: owner, sessionKey, runId: randomUUID() });
    return ok && JSON.stringify(destination()) === JSON.stringify(dest);
  }
  function reviewParent(source) {
    const dest = destination();
    if (!dest || source.senderId !== dest.owner || source.accountId !== dest.scope.accountId ||
        source.agentId !== dest.scope.agentId || source.chatId !== dest.scope.channelId) return;
    const prefix = 'agent:' + source.agentId + ':slack:channel:' + source.chatId.toLowerCase() + ':thread:';
    const thread = source.sessionKey?.startsWith(prefix) && source.sessionKey.slice(prefix.length);
    if (!thread || !/^\d+\.\d+$/.test(thread)) return;
    return lookupParent(dest, source.sessionKey, thread);
  }
  async function lookupParent(dest, sessionKey, thread) {
    if (!await allowed(dest, sessionKey)) return;
    const parent = await readReviewParent(dest.scope, thread, fetchImpl);
    if (JSON.stringify(destination()) === JSON.stringify(dest)) return parent;
  }
  async function deliver() {
    const dest = destination();
    if (!dest) return;
    const { path, route } = dest;
    const pending = withStore(path, true, db => nextDraft(db, route, now()));
    if (!pending) return;
    requireValue(await allowed(dest, 'manual-card'), 'slack_authority_unavailable');
    const at = now();
    const item = write(path, db => claim(db, route, at));
    if (!item) return;
    // A lost Slack response must not cause a second card after a restart.
    const thread = await sendCard(dest, item.draft, item.image, at, fetchImpl);
    write(path, db => db.prepare('UPDATE manual_cards SET thread=? WHERE draftId=? AND version=? AND route=?')
      .run(thread, item.draft.id, item.draft.version, route));
  }
  async function beforeDispatch(event, ctx) {
    if (ctx.channelId !== 'slack' || !event.isGroup || typeof event.content !== 'string') return;
    const dest = destination();
    if (!dest || ctx.senderId !== dest.owner || ctx.accountId !== dest.scope.accountId) return;
    const { scope, path, route } = dest;
    const channel = 'agent:' + scope.agentId + ':slack:channel:' + scope.channelId.toLowerCase();
    const prefix = channel + ':thread:';
    const root = ctx.sessionKey === channel;
    const thread = ctx.sessionKey?.startsWith(prefix) && ctx.sessionKey.slice(prefix.length);
    if (!root && !/^\d+\.\d+$/.test(thread)) return;
    const input = event.content.trim().replace(/^<@U[A-Z0-9]+(?:\|[^>]+)?>\s*/, '');
    if (/^视频已发布(?:[：:\s]|$)/.test(input)) {
      try {
        requireValue(await allowed(dest, ctx.sessionKey), 'forbidden');
        return { handled: true, text: registerVideo(path, input, now()) };
      } catch {
        return { handled: true, text: '暂时无法登记视频，请核对频道权限和服务状态。' };
      }
    }
    if (thread && /^审核通过[。！!]?$/.test(input)) {
      // Do not reinterpret a near miss as authorization, including on cards
      // produced outside the weekly mail ledger.
      const parent = await reviewParent({ senderId: ctx.senderId, accountId: ctx.accountId,
        agentId: scope.agentId, chatId: scope.channelId, sessionKey: ctx.sessionKey })?.catch(() => undefined);
      if (parent) return { handled: true, text: (parent.communityOnly ? '这是周报社区补发审批，不会重发邮件。' : '这是周报审批。') +
        '「审核通过」不是卡片指定的「审批通过」，不能据此确认已经发布。请先核对最新审批卡是否仍有效。' };
    }
    const query = weeklyQuestion(input);
    const topics = asksForOrigin(input) ? [] : statusTopics(input, query);
    if (topics.length || (thread && deliveryQuestion(input))) {
      try {
        requireValue(await allowed(dest, ctx.sessionKey), 'forbidden');
        if (!topics.length) {
          if (!weeklyThread(path, thread)) return;
          return { handled: true, text: marketingStatus(path, ['email'], now(),
            { zh: true, current: /本周|这周/.test(input) }, thread) };
        }
        return { handled: true, text: marketingStatus(path, topics, now(), query, thread) };
      } catch {
        // Never fall through to an unrelated model-generated queue answer.
        return { handled: true, text: '暂时无法核实这次查询，请稍后再试。' };
      }
    }
    if (root) return;
    const actor = 'slack:' + scope.workspaceId + ':' + dest.owner;
    const postId = receipt.exec(input.replace(/^<([^<>]+)>$/, '$1'))?.[1];
    if (asksForOrigin(input)) {
      if (!await allowed(dest, ctx.sessionKey)) return;
      const job = await reportOrigin(dest, thread, fetchImpl).catch(() => undefined);
      if (job && JSON.stringify(destination()) === JSON.stringify(dest)) return { handled: true, text: reportAnswers[job] };
      return;
    }
    if (!postId) return;
    const row = withStore(path, true, db => db?.prepare("SELECT 1 FROM sqlite_master WHERE name='manual_cards'").get()
      && db.prepare('SELECT * FROM manual_cards WHERE route=? AND thread=?').get(route, thread));
    if (!row) return;
    try {
      requireValue(await allowed(dest, ctx.sessionKey), 'forbidden');
      write(path, db => record(db, row, postId, actor, now()));
      return { handled: true, text: '我按你给的链接记为已发布了，还没在 X 上核实。' };
    } catch {
      return { handled: true, text: '未能登记，请核对稿件版本、链接和频道权限。' };
    }
  }
  function route(channel) {
    const dest = destination();
    if (dest && channel === dest.scope.channelId) return dest.route;
  }
  function weeklyDispatch(event, context) {
    return answerWeeklyStatus(event, context, { destination, allowed, now });
  }
  function marketingOwner(source) {
    const dest = destination();
    return Boolean(dest && source?.senderId === dest.owner && source.accountId === dest.scope.accountId &&
      source.agentId === dest.scope.agentId && source.chatId === dest.scope.channelId);
  }
  return { deliver, beforeDispatch, route, weeklyDispatch, reviewParent, marketingOwner };
}

// Run after Slack participation and membership guards. Use the host dispatcher
// so the reply stays in the originating channel/thread, without a model tool loop.
async function answerWeeklyStatus(event, context, { destination, allowed, now }) {
  const { ctx, sessionKey } = event;
  if (ctx?.Provider !== 'slack' || ctx.Surface !== 'slack' || ctx.InboundEventKind !== 'user_request' ||
      ctx.SenderIsSelf || ctx.SenderIsBot || !ctx.SenderId || !/^[CG][A-Z0-9]+$/.test(ctx.NativeChannelId) ||
      (ctx.InputProvenance && ctx.InputProvenance.kind !== 'external_user') ||
      event.isTailDispatch || event.sendPolicy !== 'allow' || event.suppressUserDelivery || event.shouldRouteToOriginating ||
      context?.abortSignal?.aborted || !context?.dispatcher) return;
  const raw = ctx.CommandBody || ctx.BodyForCommands || ctx.RawBody;
  if (typeof raw !== 'string') return;
  const input = raw.trim().replace(/^<@U[A-Z0-9]+(?:\|[^>]+)?>\s*/, '');
  if (asksForOrigin(input)) return;
  const query = weeklyQuestion(input);
  if (!query || query.social) return;
  const dest = query.community ? undefined : destination();
  const scope = dest?.scope;
  let text = query.zh ? '周报邮件的发送记录仅供授权人员在私有营销频道核对。我在这里不能确认是否已发送。' :
    'I can’t confirm newsletter delivery here. An authorized reviewer can check in the private marketing channel.';
  if (query.community) {
    text = query.zh ? '我无法从邮件回执确认社区帖是否已发布，请核对对应平台的发布记录。' :
      'Email receipts cannot confirm a community post. Please check the publication record on that platform.';
  }
  if (scope && ctx.GroupSpace === scope.workspaceId && ctx.NativeChannelId === scope.channelId &&
      ctx.AccountId === scope.accountId && ctx.SenderId === dest.owner && (!ctx.AgentId || ctx.AgentId === scope.agentId)) {
    const base = 'agent:' + scope.agentId + ':slack:channel:' + scope.channelId.toLowerCase();
    const prefix = base + ':thread:';
    const suffix = sessionKey?.startsWith(prefix) && sessionKey.slice(prefix.length);
    const ids = [suffix || undefined, ctx.MessageThreadId, event.originatingThreadId]
      .filter(id => id != null).map(String);
    const valid = (sessionKey === base || suffix) && new Set(ids).size <= 1 && ids.every(id => /^\d+\.\d+$/.test(id));
    const target = event.originatingTo?.toLowerCase();
    const sameChannel = !target || [scope.channelId, 'channel:' + scope.channelId, 'slack:channel:' + scope.channelId]
      .some(value => value.toLowerCase() === target);
    if (valid && sameChannel && (!event.originatingAccountId || event.originatingAccountId === scope.accountId) &&
        (!event.originatingChannel || event.originatingChannel === 'slack') &&
        await allowed(dest, sessionKey).catch(() => false)) {
      try {
        text = marketingStatus(dest.path, statusTopics(input, query), now(), query, ids[0]);
      } catch {
        text = query.zh ? '暂时无法核实周报发送记录，请稍后再试。' : 'I can’t verify the newsletter sending record right now.';
      }
    }
  }
  if (context.abortSignal?.aborted) return;
  const queuedFinal = context.dispatcher.sendFinalReply({ text });
  context.recordProcessed('completed', { reason: 'cmo_weekly_email_status' });
  context.markIdle('message_completed');
  return { handled: true, queuedFinal, counts: context.dispatcher.getQueuedCounts() };
}
