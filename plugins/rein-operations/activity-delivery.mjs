// No chat entry point. Only the reminder service owns this transport.
const uuid4 = value => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const userId = value => typeof value === 'string' && /^[UW][A-Z0-9]+$/.test(value);
const text = 'Activity reminder. Please check your upcoming activity.';
const ensure = valid => { if (!valid) throw new Error('activity_delivery_unverified'); };
const silent = () => {};
const logger = { debug: silent, info: silent, warn: silent, error: silent };
const slackTime = ms => String(ms).slice(0, -3) + '.' + String(ms).slice(-3) + '000';

export function deliveryConfig(config, profiles, caller, credential) {
  if (config.slackDelivery?.enabled !== true) return;
  const { botUserId, spaceId, leadId, activityId } = config.slackDelivery;
  const actor = process.env.NORI_ACTIVITY_DELIVERY_CALLER;
  const secret = process.env.NORI_ACTIVITY_DELIVERY_CREDENTIAL?.trim();
  const token = process.env.NORI_ACTIVITY_DELIVERY_SLACK_BOT_TOKEN?.trim();
  ensure(config.activityIds.includes(activityId) && /^T[A-Z0-9]+$/.test(config.workspaceId) &&
    typeof spaceId === 'string' && /^D[A-Z0-9]+$/.test(spaceId) &&
    userId(leadId) && userId(botUserId) && leadId !== botUserId &&
    actor && /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(actor) && actor !== caller &&
    secret?.length >= 16 && token?.startsWith('xoxb-') && token.length >= 16 &&
    new Set([token, secret, credential]).size === 3);
  for (const { foundationDb: backend } of Object.values(profiles)) {
    ensure(actor !== process.env[backend.agentCallerIdEnvVar]?.trim());
    for (const name of [backend.agentCredentialEnvVar, backend.proposalConfirmationKeyEnvVar]) {
      ensure(![secret, token].includes(process.env[name]?.trim()));
    }
  }
  return { activityId, botUserId, leadId, spaceId, token, actor, secret };
}

function client(WebClient, token, signal, beforeWrite) {
  return new WebClient(token, {
    retryConfig: { retries: 0 }, rejectRateLimitedCalls: true, allowAbsoluteUrls: false, logger,
    fetch(url, init) {
      ensure(!signal.aborted);
      let timeout = 5000;
      if (url === 'https://slack.com/api/chat.postMessage') {
        timeout = beforeWrite();
      } else {
        ensure(/^https:\/\/slack\.com\/api\/(auth\.test|conversations\.(info|members|history)|users\.info)$/.test(url));
      }
      return fetch(url, { ...init, redirect: 'error', cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
    },
  });
}

// An existing direct conversation can only be used for its original human peer.
// Slack omits some channel-only flags for IMs. Reject contradictory flags.
async function audience(slack, { workspaceId, botUserId, spaceId, leadId }) {
  const auth = await slack.auth.test();
  ensure(auth.ok === true && auth.team_id === workspaceId && auth.user_id === botUserId &&
    typeof auth.bot_id === 'string' && /^B[A-Z0-9]+$/.test(auth.bot_id));
  const { ok, channel } = await slack.conversations.info({ channel: spaceId, include_num_members: true });
  ensure(ok === true && channel?.id === spaceId && channel.is_im === true &&
    channel.user === leadId && (channel.is_open === undefined || channel.is_open === true) &&
    (channel.num_members === undefined || channel.num_members === 2) &&
    channel.is_org_shared === false &&
    ['is_channel', 'is_group', 'is_mpim', 'is_shared', 'is_ext_shared', 'is_pending_ext_shared',
      'is_archived', 'is_user_deleted', 'is_global_shared', 'is_read_only'].every(k => channel[k] === undefined || channel[k] === false) &&
    (channel.context_team_id === undefined || channel.context_team_id === workspaceId) &&
    (channel.shared_team_ids === undefined ||
      (Array.isArray(channel.shared_team_ids) && channel.shared_team_ids.every(t => t === workspaceId))));
  // is_open and num_members are optional. Neither establishes the identity of the pair.
  const roster = await slack.conversations.members({ channel: spaceId, limit: 3 });
  ensure(roster.ok === true && roster.response_metadata?.next_cursor === '' &&
    Array.isArray(roster.members) && roster.members.length === 2 &&
    roster.members.includes(botUserId) && roster.members.includes(leadId));
  const result = await slack.users.info({ user: leadId });
  const { user } = result;
  ensure(result.ok === true && user?.id === leadId && user.team_id === workspaceId &&
    user.deleted === false && user.is_bot === false && user.is_app_user === false &&
    !user.is_stranger && !user.is_restricted && !user.is_ultra_restricted && leadId !== 'USLACKBOT');
  return auth.bot_id;
}

function validTime(ts, attempt) {
  return typeof ts === 'string' && /^\d{10}\.\d{6}$/.test(ts) &&
    ts >= slackTime(attempt.earliest) && ts < slackTime(attempt.notAfter);
}

async function readback(slack, evidence, attempt) {
  const history = await slack.conversations.history({ channel: evidence.spaceId,
    oldest: attempt.postTs ?? slackTime(attempt.earliest),
    latest: attempt.postTs ?? slackTime(attempt.notAfter), inclusive: true, limit: 15 });
  ensure(history.ok === true && history.has_more === false && !history.response_metadata?.next_cursor &&
    Array.isArray(history.messages) && (history.channel === undefined || history.channel === evidence.spaceId));
  const matches = history.messages.filter(m => m.client_msg_id === evidence.attemptId);
  const [m] = matches;
  ensure(matches.length === 1 && m.type === 'message' && m.text === text &&
    m.user === evidence.botUserId && m.bot_id === attempt.botId &&
    (m.channel === undefined || m.channel === evidence.spaceId) &&
    (m.team === undefined || m.team === evidence.workspaceId) &&
    !m.edited && !m.thread_ts && !m.parent_user_id && !m.reply_count && !m.subtype && !m.hidden &&
    validTime(m.ts, attempt) && (!attempt.postTs || m.ts === attempt.postTs));
  return m.ts;
}

export async function openDelivery({ db, config, request, now, signal }) {
  const { WebClient } = await import('@slack/web-api');
  const { botUserId, leadId, spaceId, token } = config;
  const reader = client(WebClient, token, signal);
  const load = db.prepare('SELECT data FROM reminder_attempts WHERE key=?');
  const save = db.prepare('UPDATE reminder_attempts SET data=? WHERE key=?');
  const persist = attempt => save.run(JSON.stringify(attempt), attempt.evidence.deliveryKey);

  async function reconcile(scope, reply, current) {
    const row = load.get(reply.deliveryKey);
    if (!row?.data) return;
    const attempt = JSON.parse(row.data);
    const { evidence, revision } = attempt;
    ensure(!signal.aborted && !attempt.blocked && current(revision) &&
      evidence.receiptId === reply.receiptId && evidence.botUserId === botUserId &&
      evidence.spaceId === spaceId && evidence.leadId === leadId &&
      Object.entries(scope).every(([k, v]) => evidence[k] === v));
    if (!evidence.messageTs) {
      ensure(await audience(reader, evidence) === attempt.botId && current(revision));
      evidence.messageTs = await readback(reader, evidence, attempt);
      ensure(evidence.messageTs <= slackTime(now()));
      persist(attempt);
    }
    ensure(current(revision) && !signal.aborted);
    const receipt = await request('confirm', evidence);
    ensure(receipt?.status === 'delivered' && receipt.receiptId === evidence.receiptId);
    return receipt;
  }

  async function deliver(scope, dispatch, reply, current, allowed) {
    const { deliveryKey, revision, dueAt, expiresAt } = dispatch;
    const { receiptId } = reply;
    const verifiedAt = now();
    const started = performance.now();
    function checkTime() {
      ensure(!signal.aborted && current(revision) &&
        db.prepare("SELECT 1 FROM deliveries WHERE key=? AND status='accepted' AND receipt=?").get(deliveryKey, receiptId));
      const wall = now();
      const elapsed = performance.now() - started;
      ensure(Number.isSafeInteger(wall) &&
        Math.abs(Date.now() - wall) < 100 && Math.abs(wall - verifiedAt - elapsed) < 100 &&
        wall >= verifiedAt && wall >= dueAt && wall < expiresAt && allowed(wall) &&
        wall - verifiedAt <= 5000 && elapsed <= 5000);
      return Math.max(wall, verifiedAt + Math.ceil(elapsed));
    }
    ensure(dispatch.spaceId === spaceId && dispatch.leadId === leadId && uuid4(receiptId));
    checkTime();
    const botId = await audience(reader, { ...scope, botUserId, leadId, spaceId });
    checkTime();
    const earliest = now();
    const permit = await request('claim', { ...dispatch, receiptId, botUserId, peerId: leadId, verifiedAt });
    const { attemptId, notAfter } = permit;
    ensure(permit.ok === true && permit.deliveryKey === deliveryKey && permit.receiptId === receiptId &&
      uuid4(attemptId) && Number.isSafeInteger(notAfter) && notAfter <= now() + 3000 &&
      notAfter <= verifiedAt + 5000 && notAfter <= expiresAt && notAfter > checkTime());
    const evidence = { ...scope, deliveryKey, receiptId, attemptId, spaceId, leadId, botUserId, clientMsgId: attemptId };
    const attempt = { evidence, botId, revision, earliest, notAfter, blocked: true };
    // A crash from this commit onwards permits only a bounded readback and identical confirmation.
    ensure(db.prepare('UPDATE reminder_attempts SET attempt=?,data=? WHERE key=? AND data IS NULL')
      .run(attemptId, JSON.stringify(attempt), deliveryKey).changes === 1);
    // Recheck the same bot and complete audience under the remaining permit budget.
    const budget = notAfter - checkTime();
    ensure(budget > 0);
    const gated = client(WebClient, token, AbortSignal.any([signal, AbortSignal.timeout(budget)]));
    ensure(await audience(gated, evidence) === botId);
    let sent = false;
    const writer = client(WebClient, token, signal, () => {
      ensure(!sent && notAfter > checkTime());
      attempt.blocked = false;
      persist(attempt);
      const remaining = notAfter - checkTime();
      ensure(remaining > 0);
      sent = true;
      return remaining;
    });
    let ack;
    try {
      ack = await writer.chat.postMessage({ channel: spaceId, client_msg_id: attemptId, text,
        mrkdwn: false, unfurl_links: false, unfurl_media: false });
    } catch {
      // Even a network error can follow a successful write. Never retry it.
      ensure(sent);
    }
    if (ack) {
      attempt.blocked = ack.ok !== true || ack.channel !== spaceId || !validTime(ack.ts, attempt);
      if (!attempt.blocked) attempt.postTs = ack.ts;
      persist(attempt);
    }
    return reconcile(scope, reply, current);
  }
  return { deliver, reconcile };
}
