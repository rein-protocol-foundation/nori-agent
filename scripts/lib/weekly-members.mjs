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

export function communityMembers({ callerId, credential, workspace, channel, fetchImpl = globalThis.fetch }) {
  if (!callerId || !credential || !workspace || !channel) throw Error('invalid_community_source');
  const ids = new Map();
  async function members(id) {
    const active = new Set();
    let offset = 0, count;
    do {
      const response = await fetchImpl('https://www.rein-protocol.org/api/community/weekly-recipients', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { 'x-rein-caller-id': callerId, authorization: 'Bearer ' + credential, 'content-type': 'application/json' },
        body: JSON.stringify({ workspace, channel, offset, id }),
      });
      if (!response.ok) throw Error('community_read_failed');
      const { rows, total } = await response.json();
      if (!Array.isArray(rows) || !Number.isSafeInteger(total) || total < 0 || offset + rows.length > total ||
          (count !== undefined && total !== count) || (!rows.length && offset < total)) throw Error('community_list_changed');
      count = total;
      for (const row of rows) {
        const email = row.email?.trim().toLowerCase();
        if (!row.id || (id && id !== row.id)) throw Error('invalid_community_record');
        if (!email || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email)) continue;
        // Reserved examples and test domains cannot receive community mail.
        // Filter before both the approval count and the per-address recheck.
        const domain = email.split('@')[1].replace(/\.$/, '');
        if (/(?:^|\.)(?:example\.(?:com|net|org)|example|invalid|test|localhost)$/.test(domain)) continue;
        active.add(email);
        if (!id) ids.set(email, row.id);
      }
      offset += rows.length;
    } while (offset < count);
    return [...active].sort();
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
