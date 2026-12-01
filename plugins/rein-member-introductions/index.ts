import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { validateIntroductionConfig } from './reader.mjs';
import { createProfileRegistration } from './registration.mjs';
import { foundationBackendPluginEntry } from '@rein-protocol/foundation-backend/host-config';

let discordApi;
const loadDiscordApi = () => (discordApi ??= import('@openclaw/discord/api.js'));

export default definePluginEntry({
  id: 'rein-member-introductions', name: 'Nori member introductions',
  description: 'Opt-in current-member recall of public self-introduction evidence.',
  register(api) {
    const config = validateIntroductionConfig(api.pluginConfig);
    if (!config.enabled) return;
    api.registerTool(createProfileRegistration({ config,
      operations: foundationBackendPluginEntry(api.config),
      // The Discord plugin's own API resolves the bot token (config, env and SecretRefs) on every
      // OpenClaw release; the `plugin-sdk/discord` facade was removed upstream in 2026.10.1.
      tokenForContext: async ctx => (await loadDiscordApi()).resolveDiscordAccount({
        cfg: ctx.getRuntimeConfig?.() ?? ctx.runtimeConfig ?? api.config, accountId: config.accountId,
      }).token,
    }), { names: ['rein_my_introduction'], optional: true });
  },
});
