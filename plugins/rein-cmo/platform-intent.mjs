import { randomBytes } from 'node:crypto';

// Recognize direct writing briefs with a named destination. Examples, quoted posts,
// competing destinations and negation leave the draft pending for an editor.
export function requestsXCopy(text) {
  if (typeof text !== 'string' || !text || text.length > 8000) return false;
  // Connector attribution and leading Slack addresses are outside the brief.
  text = text.trim().replace(/^(?:<@[A-Z0-9]+(?:\|[^<>\r\n]+)?>[ \t]*)+/u, '')
    .replace(/(?:[ \t]+|\r?\n[ \t]*)\*?Sent using\*?[ \t]+<@[A-Z0-9]+(?:\|[^<>\r\n]+)?>[ \t]*$/iu, '').trim();
  // Slack link labels and URLs may name X without choosing it as the destination.
  text = text.replace(/<(?:https?:\/\/|www\.)[^<>\r\n]+>/giu, 'source')
    .replace(/(?:https?:\/\/|www\.)[^\s<>“”‘’「」『』，。？！）]+/giu, 'source');
  if (/[\r\n“”‘’「」『』'"`<>？?]/iu.test(text)) return false;
  if (/不|勿|别|无法|禁止|如果|假如|是否|还是|以外|而非|只查|为例|例如|比如|引用|提及|链接|脚本|\b(?:not|never|except|rather|unless|whether|example|quote|if|instead|without|or)\b/iu.test(text)) return false;
  if (/微博|小红书|公众号|微信|抖音|领英|\b(?:linkedin|reddit|threads|mastodon|bluesky|instagram|facebook|tiktok|wechat|weibo|youtube|discord|slack)\b/iu.test(text)) return false;
  const brief = text.trim().replace(/[。.!！]+$/u, '');
  if (/^(?:推|推文|发推|tweet|X\s*帖子)$/iu.test(brief)) return true;
  return /^(?:(?:请|帮我|麻烦|帮忙|我们需要|给我)\s*)*(?:把[^，,。！？]{1,160})?(?:写成|整理成|改写成|起草|写|发|准备)(?:一)?(?:条|个|篇|则|串)?(?:(?:给[^，,。！？]{1,40}看的)|(?:关于[^，,。！？]{1,100}的))?(?:推文?|推特帖(?:子)?|(?:X|Twitter)\s*(?:帖(?:子)?|推文))$/iu.test(brief) ||
    /^(?:(?:请|帮我|麻烦)\s*)*(?:在|为)\s*(?:X|Twitter|推特)(?:\s*上)?\s*(?:起草|写|发|准备)(?:一)?(?:条|篇|则)(?:推文?|动态|帖子|回复)(?:[：:]\s*[^，,。！？]+)?$/iu.test(brief) ||
    /^(?:(?:please|can you|could you)\s+)?(?:draft|write|prepare|compose)\s+(?:an?\s+)?(?:tweet|(?:X|Twitter)\s+(?:post|reply|thread))(?:\s+(?:about|on)\s+[^;.!?]+)?$/iu.test(brief) ||
    /^(?:please\s+)?turn\s+[^;.!?]+\s+into\s+(?:an?\s+)?(?:tweet|(?:X|Twitter)\s+post)$/iu.test(brief);
}

export function createPlatformConfirmations(now = Date.now) {
  const offers = new Map();
  return {
    prepare(scope, drafts) {
      const at = now();
      for (const [code, row] of offers) if (row.expires <= at) offers.delete(code);
      return drafts.map(draft => {
        const code = randomBytes(8).toString('hex');
        if (offers.size >= 128) offers.delete(offers.keys().next().value);
        offers.set(code, { scope, id: draft.id, version: draft.version, body: draft.body, expires: at + 15 * 60_000 });
        return [draft.body, '如果这版稿件用于 X，请回复「确认这版用于 X ' + code + '」。'].join('\n\n');
      }).join('\n\n') || '没有等待确认发布平台的稿件。';
    },
    claim(scope, memberText) {
      const code = /^确认这版用于\s*X\s+([0-9a-f]{16})[。.!！]?$/iu.exec(memberText ?? '')?.[1]?.toLowerCase();
      let offer = offers.get(code);
      if (!offer) {
        const body = /^确认(?:这版用于|发到)\s*X[：:]?\r?\n([\s\S]+)$/iu.exec(memberText ?? '')?.[1];
        const candidates = new Map();
        for (const row of offers.values()) {
          if (row.scope === scope && row.expires > now() && row.body === body) {
            candidates.set(JSON.stringify([row.id, row.version]), row);
          }
        }
        if (candidates.size === 1) offer = candidates.values().next().value;
      }
      if (!offer || offer.scope !== scope || offer.expires <= now()) throw new Error('请先查看待确认的稿件，再按提示确认这一版用于 X。');
      for (const [key, row] of offers) {
        if (row.scope === scope && row.id === offer.id && row.version === offer.version) offers.delete(key);
      }
      return offer;
    },
  };
}
