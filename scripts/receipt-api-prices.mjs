// Standard USD / million tokens. Sources and assumptions in daily-agent-receipt.md.
// Inputs supplied by the collector exclude cache reads and writes. Output includes reasoning.
export const priceVersion = '2026-12-27';
const million = 1_000_000;
const holidays2027 = [[101, 103], [205, 213], [403, 405], [501, 505], [609, 609], [915, 915], [1001, 1007]];

function deepseek(time) {
  const date = new Date(time + 8 * 3600000);
  const day = date.getUTCDay(), hour = date.getUTCHours();
  const mmdd = 100 * (date.getUTCMonth() + 1) + date.getUTCDate();
  const year = date.getUTCFullYear();
  const peak = day > 0 && day < 6 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
  if (!peak || (year === 2027 && holidays2027.some(([a, b]) => a <= mmdd && mmdd <= b))) return [0.141, 0.003, 0.565];
  // Don't extrapolate a holiday calendar to another year.
  if (year === 2027 || (year === 2026 && mmdd >= 1101)) return [0.283, 0.006, 1.131];
}

function rates({ provider, model, time, input, cacheRead, cacheWrite }) {
  if (['bailian-token-plan', 'bailian'].includes(provider)) {
    if (model === 'qwen3.8-flash') return [0.113, 0.014, 0.382, 0.177];
    if (model === 'deepseek-v4.1-flash') return deepseek(time);
  }
  if (provider === 'google') {
    if (model === 'gemini-3.8-flash') return time < Date.UTC(2027, 0, 1)
      ? [0.75, 0.075, 3.75] : [1.50, 0.15, 7.50];
    if (model === 'gemini-3.1-flash-image') return [0.50, null, 3, null, 60];
  }
  if (provider === 'openai') {
    const long = input + cacheRead + cacheWrite > 272000;
    if (['gpt-6.2-astra', 'gpt-6.3-astra'].includes(model)) return long ? [16, 0.8, 60, 20] : [8, 0.4, 40, 10];
    if (['gpt-6.1-sol', 'gpt-6.2-sol'].includes(model)) return long ? [4, 0.2, 15, 5] : [2, 0.1, 10, 2.5];
    if (model === 'gpt-5.4-mini') return [0.75, 0.075, 4.5];
    if (/^gpt-image-2\.[56]-(sunburst|flare)$/.test(model)) return [5, 1.25, 0, null, 30];
  }
}

// Map only the price lookup. Routing, response identities and receipt labels
// retain the provider and model recorded by the gateway.
const providers = new Map([
  ['gemini', 'google'], ['antigravity', 'google'],
  ['chatgpt-api', 'openai'], ['codex', 'openai'],
]);

export function apiCost(event, aliases = {}) {
  const route = Object.hasOwn(aliases, event.provider) ? aliases[event.provider] : event.provider;
  const provider = providers.get(route) ?? route;
  const model = provider === 'google' ? event.model.replace(/^models\//, '') : event.model;
  const row = { ...event, provider, model };
  const rate = rates(row);
  if (!rate || row.partial || row.cacheMissing) return null;
  const [prompt, read, completion, write, image] = rate;
  const { input, output, cacheRead, cacheWrite, imageOutput, imageInput = 0 } = row;
  if ((cacheRead && !read) || (cacheWrite && !write) || (image && !Number.isSafeInteger(imageOutput)) ||
      (imageOutput && !image) || imageOutput > output || imageInput > input) return null;
  // OpenAI image inputs have a separate price. A mixed cache requires modality details.
  if (row.provider === 'openai' && image && (output !== imageOutput || cacheRead)) return null;
  return ((input - imageInput) * prompt + imageInput * 8 + cacheRead * (read ?? 0) +
    cacheWrite * (write ?? 0) + (output - (imageOutput ?? 0)) * completion +
    (imageOutput ?? 0) * (image ?? 0)) / million;
}
