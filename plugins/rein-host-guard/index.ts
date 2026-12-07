import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { createHostGuard, cronSessionOf, guardRuleOf } from './guard.mjs';

// Operating guidance is native Slack channel configuration
// (templates/trusted-slack-operations.md); this plugin blocks accidental deletions and, when
// readProtection is configured, channel-session reads of runtime state, credentials and plugin source.
export default definePluginEntry({
  id: 'rein-host-guard',
  name: 'Nori host accident guard',
  register(api) {
    const guard = createHostGuard(api.pluginConfig);
    api.on('before_tool_call', (event, ctx) => {
      const result = guard(event, ctx);
      // A refusal inside a scheduled run is logged for the independent Cron monitor
      // (deploy/nori-cron-monitor.py), which alerts #nori-alerts. Only the job, tool and rule are
      // logged, never the refused arguments.
      const cron = result?.block ? cronSessionOf(ctx?.sessionKey) : undefined;
      if (cron) api.logger.warn(`rein_cron_blocked ${JSON.stringify({ source: 'host-guard', ...cron,
        tool: String(event?.toolName ?? '').slice(0, 64), rule: guardRuleOf(result.blockReason) })}`);
      return result;
    }, { priority: 1000 });
  },
});
