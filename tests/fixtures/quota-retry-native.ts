// Runs the pinned OpenClaw failover classification and same-model retry
// controller on Magpie 429 terminal errors, with and without the Router's
// stream normalization. No network, gateway, credential or channel.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAssistantFailoverSignal } from '../../vendor/openclaw/src/agents/embedded-agent-helpers/assistant-message-failures.ts';
import { formatAssistantErrorText } from '../../vendor/openclaw/src/agents/embedded-agent-helpers/error-text.ts';
import { createEmbeddedRunFailoverRetryController } from '../../vendor/openclaw/src/agents/embedded-agent-runner/run/failover-retry-controller.ts';
import { classifyFailoverSignal } from '../../vendor/openclaw/src/agents/failover/classify.ts';
import { wrapQuotaErrors } from '../../plugins/rein-router/quota.mjs';

const [rawText, normalize, fallbackConfigured] = [process.argv[2], process.argv[3] === 'router', process.argv[4] === 'fallback'];
const message = { role: 'assistant', content: [], stopReason: 'error', errorMessage: rawText, errorCode: '429',
  api: 'openai-completions', provider: 'rein-magpie', model: 'general', usage: { input: 0, output: 0 }, timestamp: 1 };
const stream = { async *[Symbol.asyncIterator]() { yield { type: 'error', reason: 'error', error: message }; },
  result: async () => message };
const terminal = normalize ? await wrapQuotaErrors(stream).result() : message;

const signal = buildAssistantFailoverSignal(terminal);
const classification = classifyFailoverSignal(signal);
const reason = classification?.kind === 'reason' ? classification.reason : null;
const agentDir = mkdtempSync(join(tmpdir(), 'quota-retry-native-'));
const abort = new AbortController();
const offered: number[] = [];
const controller = createEmbeddedRunFailoverRetryController({
  runInput: { runParams: { runId: 'quota-retry-native', config: {}, abortSignal: abort.signal } as never,
    globalLane: 'main', agentDir, fallbackConfigured, startedAtMs: Date.now() },
  preparedRuntime: { provider: 'rein-magpie', modelId: 'general', profileFailureStore: {} as never,
    getApiKeyInfo: () => null, advanceAttemptAuthProfile: async () => false,
    snapshot: () => ({ lastProfileId: undefined, pluginHarnessOwnsTransport: false, agentHarness: { id: 'owner' } }) } as never,
  getSessionId: () => 'session',
});
const started = Date.now();
let retried: boolean | 'interrupted';
try {
  retried = await controller.maybeRetryTransient({
    reason: reason ?? 'unknown', message: signal.message, retryAfterMs: signal.retryAfterMs,
    // The SDK default for retry.provider.maxRetryDelayMs.
    maxRetryDelayMs: 60_000, failoverEligible: true,
    onRetry: ({ delayMs }) => {
      offered.push(delayMs);
      // Record a long wait without serving it.
      if (delayMs > 5_000) abort.abort();
    },
  } as never);
} catch {
  retried = 'interrupted';
} finally {
  rmSync(agentDir, { recursive: true, force: true });
}
process.stdout.write(JSON.stringify({ reason, retried, offered, elapsedMs: Date.now() - started,
  errorMessage: terminal.errorMessage, userText: formatAssistantErrorText(terminal as never, { provider: 'rein-magpie' }) }));
