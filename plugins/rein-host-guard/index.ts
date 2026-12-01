import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { createHostGuard } from './guard.mjs';

// Operating guidance is native Slack channel configuration
// (templates/trusted-slack-operations.md); this plugin blocks accidental deletions and, when
// readProtection is configured, channel-session reads of runtime state, credentials and plugin source.
export default definePluginEntry({
  id: 'rein-host-guard',
  name: 'Nori host accident guard',
  register(api) {
    api.on('before_tool_call', createHostGuard(api.pluginConfig), { priority: 1000 });
  },
});
