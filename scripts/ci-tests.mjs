import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// These suites import the pinned SDK (sometimes through a plugin), read upstream
// sources, or use its SQLite extension. Editing one always selects the full test run.
const sdkTests = new Set([
  'activity-rehearsal', 'agent-profiles', 'bailian-subscription-probe', 'chat-notices', 'community-gateway-config',
  'community-state-migration', 'discord-router-selection', 'flow-store-sqlite', 'lark-development',
  'magpie-gateway-env', 'magpie-key', 'managed-magpie', 'native-reply-markdown', 'plugin',
  'poll-reply-guard', 'proposal-collect-reply-guard', 'rein-acp-flow-store-selection',
  'router-console-lifecycle', 'router-console', 'router-development', 'router-internal-turns',
  'router-split', 'router-tool-call-guard', 'run-stop', 'sa-ops-cron-ingress', 'scoped-router',
  'slack-participation', 'slack-participation-review', 'slack-report-delivery', 'slack-text-window', 'slack-trust', 'subscription-config',
  'subscription-policy', 'subscription-provenance', 'subscription-router',
  'subscription-routing-evaluation', 'task-continuation', 'task-continuation-sqlite',
  'task-summary-retention', 'trusted-slack-guidance', 'vote-reply-guard',
]);

export function requiresSdk(path) {
  const name = /^tests\/(.+)\.test\.mjs$/.exec(path)?.[1];
  return Boolean(name && (name.endsWith('-native') || sdkTests.has(name)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tests = readdirSync('tests').filter(name => name.endsWith('.test.mjs'))
    .map(name => 'tests/' + name).filter(path => !requiresSdk(path));
  if (!tests.length) throw new Error('No standalone tests found');
  execFileSync(process.execPath, ['--test', ...tests], { stdio: 'inherit' });
}
