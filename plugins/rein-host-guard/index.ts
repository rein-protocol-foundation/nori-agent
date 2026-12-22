import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { createCredentialSafety } from '@rein-protocol/slack-trust/credential-safety';
import { createDevelopmentAccess } from './development-access.mjs';
import { createHostGuard, unwrapDispatch, cronSessionOf, guardRuleOf } from './guard.mjs';

// Operating guidance is native Slack channel configuration
// (templates/trusted-slack-operations.md); this plugin blocks accidental deletions and, when
// readProtection is configured, channel-session reads of runtime state, credentials and plugin source.
export default definePluginEntry({
  id: 'rein-host-guard',
  name: 'Nori host accident guard',
  register(api) {
    const guard = createDevelopmentAccess(api.pluginConfig, api.config);
    const safety = createCredentialSafety({ warn: (line: string) => api.logger.warn(line) });
    const attachmentGuard = createHostGuard(api.pluginConfig);
    api.on('tool_result_persist', safety.persist, { priority: -1000 });
    api.on('before_message_write', safety.persist, { priority: -1000 });
    api.on('reply_payload_sending', (event, ctx) => {
      const { mediaUrl, mediaUrls } = event.payload;
      if ((mediaUrl || mediaUrls?.length) && attachmentGuard({ toolName: 'message',
        params: { media: [mediaUrl, ...(mediaUrls ?? [])] } }, ctx)?.block) {
        api.logger.warn('rein_credential_event outbound');
        return { cancel: true, reason: 'Protected attachment withheld' };
      }
      return safety.reply(event);
    }, { priority: -1000 });
    api.on('message_sending', safety.sending, { priority: 1000 });
    api.on('message_sent', safety.sent);
    api.on('before_tool_call', async (event, ctx) => {
      const inner = unwrapDispatch(event);
      if (['message', 'sessions_send'].includes(inner.toolName) && safety.detected(inner.params, 'outbound'))
        return { block: true, blockReason: 'Credential withheld. Send a sanitized summary without secret values.' };
      const result = await guard(event, ctx);
      if (result?.block && inner.toolName === 'message' && guardRuleOf(result.blockReason) === 'credential')
        api.logger.warn('rein_credential_event outbound');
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
