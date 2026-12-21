// Request and response shaping for the Querit Search API (POST /v1/search).
// SDK-free so it can be tested without an OpenClaw build; index.ts supplies the transport,
// content wrapping and cache from the public plugin SDK.

export const QUERIT_PROVIDER_ID = 'querit';
export const QUERIT_PLUGIN_ID = 'rein-querit-search';
export const QUERIT_CREDENTIAL_PATH = `plugins.entries.${QUERIT_PLUGIN_ID}.config.webSearch.apiKey`;
export const QUERIT_ENV_VARS = ['QUERIT_API_KEY'];
export const QUERIT_DEFAULT_BASE_URL = 'https://api.querit.ai';
export const QUERIT_DEFAULT_COUNT = 5;
// Free and pay-as-you-go plans return at most 10 results per request.
export const QUERIT_MAX_COUNT = 10;
// Querit snippets can run to several thousand characters of page text. Bound each one and the
// whole response so a single search cannot flood the model context.
export const QUERIT_SNIPPET_MAX_CHARS = 1_200;
export const QUERIT_TOTAL_TEXT_MAX_CHARS = 12_000;
const MAX_DOMAINS = 20;
const URL_MAX_CHARS = 2_048;

const FRESHNESS = { day: 'd1', week: 'w1', month: 'm1', year: 'y1' };

// Querit accepts English names. Accept the ISO codes the native web_search contract uses too.
const LANGUAGES = {
  en: 'english', ja: 'japanese', ko: 'korean', de: 'german',
  fr: 'french', es: 'spanish', pt: 'portuguese', ru: 'russian',
};
const COUNTRIES = {
  ar: 'argentina', au: 'australia', br: 'brazil', ca: 'canada', co: 'colombia',
  fr: 'france', de: 'germany', in: 'india', id: 'indonesia', jp: 'japan',
  mx: 'mexico', ng: 'nigeria', ph: 'philippines', kr: 'south korea', es: 'spain',
  gb: 'united kingdom', uk: 'united kingdom', us: 'united states',
};
const LANGUAGE_NAMES = new Set(Object.values(LANGUAGES));
const COUNTRY_NAMES = new Set(Object.values(COUNTRIES));

export const QUERIT_SEARCH_SCHEMA = {
  type: 'object',
  properties: {
    query: { type: 'string', description: 'Search query string.' },
    count: {
      type: 'integer',
      description: `Number of results to return (1-${QUERIT_MAX_COUNT}).`,
      minimum: 1,
      maximum: QUERIT_MAX_COUNT,
    },
    freshness: {
      type: 'string',
      enum: Object.keys(FRESHNESS),
      description: 'Only results from the past "day", "week", "month" or "year".',
    },
    date_after: { type: 'string', description: 'Only results published on or after this date (YYYY-MM-DD).' },
    date_before: { type: 'string', description: 'Only results published on or before this date (YYYY-MM-DD).' },
    language: {
      type: 'string',
      description: 'Result language: en, ja, ko, de, fr, es, pt or ru (or the English name, e.g. "german").',
    },
    country: {
      type: 'string',
      description: 'Result country as a two-letter code (e.g. US, GB, JP) or English name. Supported: AR, AU, BR, CA, CO, FR, DE, IN, ID, JP, MX, NG, PH, KR, ES, GB, US.',
    },
    include_domains: {
      type: 'array', items: { type: 'string' }, maxItems: MAX_DOMAINS,
      description: 'Only return results from these hostnames (e.g. "who.int").',
    },
    exclude_domains: {
      type: 'array', items: { type: 'string' }, maxItems: MAX_DOMAINS,
      description: 'Never return results from these hostnames.',
    },
  },
  required: ['query'],
  additionalProperties: false,
};

const invalid = (error, message) => ({ error, message, docs: 'https://querit.ai/en/docs/reference/post' });
const str = value => typeof value === 'string' ? value.trim() : '';

function isoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
}

function hostnames(value, field) {
  if (value === undefined) return { list: [] };
  if (!Array.isArray(value) || value.length > MAX_DOMAINS) {
    return { error: invalid('invalid_domains', `${field} must be an array of up to ${MAX_DOMAINS} hostnames.`) };
  }
  const list = [];
  for (const raw of value) {
    let host = str(raw).toLowerCase();
    if (!host) continue;
    // Querit wants bare hostnames: drop a scheme, path or port if the model added one.
    host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '');
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host)) {
      return { error: invalid('invalid_domains', `${field} entry "${str(raw)}" is not a hostname.`) };
    }
    if (!list.includes(host)) list.push(host);
  }
  return { list };
}

/**
 * Turn web_search tool arguments into a Querit request body.
 * Returns `{ body, count }`, or `{ error }` with a tool-facing error payload.
 */
export function buildQueritSearchRequest(args = {}, { defaultCount, today = new Date() } = {}) {
  const query = str(args.query);
  if (!query) return { error: invalid('missing_query', 'query is required.') };

  let count = args.count ?? defaultCount ?? QUERIT_DEFAULT_COUNT;
  if (typeof count === 'string' && /^\d+$/.test(count.trim())) count = Number(count);
  if (!Number.isInteger(count) || count < 1) {
    return { error: invalid('invalid_count', `count must be an integer from 1 to ${QUERIT_MAX_COUNT}.`) };
  }
  count = Math.min(count, QUERIT_MAX_COUNT);

  const filters = {};
  const freshness = str(args.freshness).toLowerCase();
  const rawAfter = str(args.date_after);
  const rawBefore = str(args.date_before);
  if (freshness && !FRESHNESS[freshness]) {
    return { error: invalid('invalid_freshness', 'freshness must be one of "day", "week", "month" or "year".') };
  }
  if (freshness && (rawAfter || rawBefore)) {
    return { error: invalid('conflicting_time_filters', 'freshness cannot be combined with date_after or date_before.') };
  }
  if (freshness) filters.timeRange = { date: FRESHNESS[freshness] };
  if (rawAfter || rawBefore) {
    const after = rawAfter ? isoDate(rawAfter) : '1990-01-01';
    const before = rawBefore ? isoDate(rawBefore) : today.toISOString().slice(0, 10);
    if (!after) return { error: invalid('invalid_date', 'date_after must be YYYY-MM-DD.') };
    if (!before) return { error: invalid('invalid_date', 'date_before must be YYYY-MM-DD.') };
    if (after > before) return { error: invalid('invalid_date_range', 'date_after must be on or before date_before.') };
    filters.timeRange = { date: `${after}to${before}` };
  }

  const language = str(args.language).toLowerCase();
  if (language) {
    const name = LANGUAGES[language] ?? (LANGUAGE_NAMES.has(language) ? language : undefined);
    if (!name) return { error: invalid('unsupported_language', `Querit does not support language "${str(args.language)}". Supported: ${Object.keys(LANGUAGES).join(', ')}.`) };
    filters.languages = { include: [name] };
  }
  const country = str(args.country).toLowerCase();
  if (country) {
    const name = COUNTRIES[country] ?? (COUNTRY_NAMES.has(country) ? country : undefined);
    if (!name) return { error: invalid('unsupported_country', `Querit does not support country "${str(args.country)}". Omit country to search worldwide.`) };
    filters.geo = { countries: { include: [name] } };
  }

  const include = hostnames(args.include_domains, 'include_domains');
  if (include.error) return include;
  const exclude = hostnames(args.exclude_domains, 'exclude_domains');
  if (exclude.error) return exclude;
  if (include.list.length || exclude.list.length) {
    filters.sites = {
      ...(include.list.length ? { include: include.list } : {}),
      ...(exclude.list.length ? { exclude: exclude.list } : {}),
    };
  }

  return { count, body: { query, count, ...(Object.keys(filters).length ? { filters } : {}) } };
}

/** Resolve the /v1/search endpoint from an optional base URL override. */
export function resolveQueritEndpoint(baseUrl) {
  const configured = str(baseUrl) || QUERIT_DEFAULT_BASE_URL;
  let url;
  try {
    url = new URL(configured);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:') return undefined;
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith('/v1/search') ? path : `${path}/v1/search`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

function resultUrl(value) {
  if (typeof value !== 'string' || value.length > URL_MAX_CHARS) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function publishedAt(value) {
  if (typeof value !== 'string' || value.length > 40) return undefined;
  const date = new Date(value);
  // Querit reports an unknown page age as the Unix epoch; treat it as missing.
  return /^\d{4}-\d{2}-\d{2}/.test(value) && Number.isFinite(date.getTime()) && date.getUTCFullYear() > 1970
    ? date.toISOString() : undefined;
}

/**
 * Validate a Querit response body and map it to native web_search results.
 * Throws when Querit reports an error inside an HTTP 200 body.
 * `wrap` marks untrusted page text (the SDK's wrapWebContent in production).
 */
export function shapeQueritResults(payload, { count, wrap = text => text } = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Querit Search returned a non-object response.');
  const code = Number(payload.error_code ?? 200);
  if (code !== 200) {
    const message = typeof payload.error_msg === 'string' ? payload.error_msg.slice(0, 300) : 'unknown error';
    throw new Error(`Querit Search error (${code}): ${message}`);
  }
  const raw = Array.isArray(payload.results?.result) ? payload.results.result : [];
  let budget = QUERIT_TOTAL_TEXT_MAX_CHARS;
  let truncated = raw.length > count;
  const bounded = (text, max) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    const limit = Math.max(0, Math.min(max, budget));
    const out = clean.length > limit ? `${clean.slice(0, limit).trimEnd()}…` : clean;
    if (out !== clean) truncated = true;
    budget -= Math.min(clean.length, limit);
    return out;
  };
  const results = [];
  for (const entry of raw) {
    if (results.length >= count) break;
    if (!entry || typeof entry !== 'object') continue;
    const url = resultUrl(entry.url);
    if (!url) continue;
    const title = typeof entry.title === 'string' ? bounded(entry.title, 300) : '';
    const snippet = typeof entry.snippet === 'string' ? bounded(entry.snippet, QUERIT_SNIPPET_MAX_CHARS) : '';
    const published = publishedAt(entry.page_age);
    results.push({
      title: title ? wrap(title) : '',
      url,
      snippet: snippet ? wrap(snippet) : '',
      ...(published ? { published } : {}),
    });
  }
  const costUsd = typeof payload.cost?.total === 'number' && Number.isFinite(payload.cost.total)
    ? payload.cost.total : undefined;
  return { results, truncated, ...(costUsd !== undefined ? { costUsd } : {}) };
}

// Read-only host resolver. A provider configured for a private endpoint must
// never have its credential forwarded to the public Querit service.
export function publicQueritKey(config, env = process.env) {
  const plugins = config.plugins;
  const entry = plugins?.entries?.[QUERIT_PLUGIN_ID];
  const search = entry?.config?.webSearch;
  if (plugins?.enabled === false || entry?.enabled !== true ||
      plugins.deny?.includes(QUERIT_PLUGIN_ID) ||
      (plugins.allow?.length && !plugins.allow.includes(QUERIT_PLUGIN_ID)) ||
      resolveQueritEndpoint(search?.baseUrl) !== resolveQueritEndpoint()) return undefined;
  // An explicit SecretRef must be resolved by the gateway, never silently replaced.
  const key = search?.apiKey;
  if (key != null && typeof key !== 'string') return key;
  return str(key) || QUERIT_ENV_VARS.map(name => str(env[name])).find(Boolean);
}
