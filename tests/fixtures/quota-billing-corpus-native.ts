// Every message the pinned OpenClaw billing corpus classifies as billing must
// stay billing after the Router's long retry-window normalization, when it
// arrives as a 429 with a long Retry-After or Magpie's allowance annotation.
import { buildAssistantFailoverSignal } from '../../vendor/openclaw/src/agents/embedded-agent-helpers/assistant-message-failures.ts';
import { classifyFailoverSignal } from '../../vendor/openclaw/src/agents/failover/classify.ts';
import { billingCases } from '../../vendor/openclaw/src/agents/failover/failover-classification.billing.cases.ts';
import { legacyBillingACases } from '../../vendor/openclaw/src/agents/failover/failover-classification.legacy-billing-a.cases.ts';
import { legacyBillingBCases } from '../../vendor/openclaw/src/agents/failover/failover-classification.legacy-billing-b.cases.ts';
import { normalizeLongRetryWindowError } from '../../plugins/rein-router/quota.mjs';

const reasonOf = (message: Record<string, unknown>) => {
  const classification = classifyFailoverSignal(buildAssistantFailoverSignal(message as never));
  return classification?.kind === 'reason' ? classification.reason : null;
};
let checked = 0, billing = 0, normalized = 0;
const regressions: string[] = [];
for (const row of [...billingCases, ...legacyBillingACases, ...legacyBillingBCases] as Array<{ id: string; signal: { message?: unknown } }>) {
  const text = row.signal.message;
  if (typeof text !== 'string' || !text.trim()) continue;
  const generic = '429 Too Many Requests; Retry-After: 3600 seconds';
  for (const [variant, errorMessage, errorBody] of [
    ['retry-after', `429 ${text}; Retry-After: 3600 seconds`, undefined],
    ['magpie-rest', `429 ${text} (out of its allowance: not asked again before 7:05)`, undefined],
    // OpenClaw's provider projection carries the HTTP body; classification reads its fields.
    ['body-json', generic, JSON.stringify({ error: { message: text } })],
    ['body-raw', generic, text],
  ] as const) {
    checked++;
    const message = { role: 'assistant', content: [], stopReason: 'error', errorMessage, errorCode: '429',
      ...(errorBody === undefined ? {} : { errorBody }),
      api: 'openai-completions', provider: 'rein-magpie', model: 'general', usage: { input: 0, output: 0 }, timestamp: 1 };
    if (reasonOf(message) !== 'billing') continue;
    billing++;
    const after = normalizeLongRetryWindowError(message);
    if (after !== message) normalized++;
    if (reasonOf(after) !== 'billing') regressions.push(`${row.id}:${variant}`);
  }
}
process.stdout.write(JSON.stringify({ checked, billing, normalized, regressions }));
