import { createCipheriv, createHmac, randomBytes } from 'node:crypto';

// Wire format also exercised by the Foundation site's unsubscribe route.
export function unsubscribeUrl(email, key) {
  if (!/^[a-f0-9]{64}$/i.test(key)) throw Error('weekly_unsubscribe_key_missing');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), nonce);
  cipher.setAAD(Buffer.from('community-unsubscribe-v1:prod'));
  const data = Buffer.concat([cipher.update(email, 'utf8'), cipher.final()]);
  const token = Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64url');
  return 'https://www.rein-protocol.org/api/community/unsubscribe?t=' + token;
}

export function communityMembers({ url, key, fetchImpl = globalThis.fetch }) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || !key) throw Error('invalid_community_source');
  async function page(offset, id) {
    const endpoint = new URL('/rest/v1/prod_community_participants', url);
    endpoint.search = new URLSearchParams({ select: 'id,email,subscription_status,unsubscribed_at,communications_consent_at',
      subscription_status: 'eq.subscribed', unsubscribed_at: 'is.null', communications_consent_at: 'not.is.null',
      order: 'id.asc', offset: String(offset), limit: '500', ...(id ? { id: 'eq.' + id } : {}) });
    const response = await fetchImpl(endpoint, { redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { apikey: key, Prefer: 'count=exact' } });
    const total = response.headers.get('content-range')?.split('/')[1];
    if (!response.ok || !/^\d+$/.test(total)) throw Error('community_read_failed');
    const rows = await response.json();
    if (!Array.isArray(rows)) throw Error('community_read_failed');
    return { rows, total: Number(total) };
  }
  const ids = new Map();
  async function members(id) {
    const active = new Set(), excluded = new Set();
    let offset = 0, count;
    do {
      const { rows, total } = await page(offset, id);
      if (count !== undefined && total !== count || !rows.length && offset < total) throw Error('community_list_changed');
      count = total;
      for (const row of rows) {
        const email = row.email?.trim().toLowerCase();
        if (!email || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email)) continue;
        if (row.subscription_status === 'subscribed' && row.unsubscribed_at === null &&
            Number.isFinite(Date.parse(row.communications_consent_at))) {
          active.add(email);
          if (!id && row.id) ids.set(email, row.id);
        }
        else excluded.add(email);
      }
      offset += rows.length;
    } while (offset < count);
    return [...active].filter(email => !excluded.has(email)).sort();
  }
  return { list: () => members(), active: async email => ids.has(email) && (await members(ids.get(email))).includes(email) };
}

// Contact access stays on the website. Each refresh uses time-scoped address tags.
export async function resendOptOuts(key, fetchImpl = globalThis.fetch) {
  if (!/^[a-f0-9]{64}$/i.test(key)) throw Error('weekly_unsubscribe_key_missing');
  const mac = value => createHmac('sha256', Buffer.from(key, 'hex')).update(value).digest('hex');
  const stamp = String(Date.now());
  const response = await fetchImpl('https://www.rein-protocol.org/api/community/email-exclusions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'X-Review-Time': stamp, Authorization: 'Bearer ' + mac('exclusions-v1:' + stamp) },
  });
  if (!response.ok) throw Error('weekly_preferences_unavailable');
  const data = await response.json();
  if (data.stamp !== stamp || !Array.isArray(data.excluded) || !data.excluded.every(tag => /^[a-f0-9]{64}$/.test(tag))) {
    throw Error('weekly_preferences_invalid');
  }
  const tags = new Set(data.excluded);
  return { has: email => tags.has(mac('address-v1:' + stamp + ':' + email)) };
}
