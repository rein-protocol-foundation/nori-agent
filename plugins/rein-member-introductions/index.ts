import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { resolveDiscordAccount } from 'openclaw/plugin-sdk/discord';
import { validateIntroductionConfig } from './reader.mjs';
import { createProfileRegistration } from './registration.mjs';

export default definePluginEntry({
  id: 'rein-member-introductions', name: 'Nori member introductions',
  description: 'Opt-in current-member recall of public self-introduction evidence.',
  register(api) {
    const config = validateIntroductionConfig(api.pluginConfig);
    if (!config.enabled) return;
    api.registerTool(createProfileRegistration({ config,
      operations: api.config.plugins?.entries?.['rein-operations'],
      tokenForContext: ctx => resolveDiscordAccount({
        cfg: ctx.getRuntimeConfig?.() ?? ctx.runtimeConfig ?? api.config, accountId: config.accountId,
      }).token,
    }), { names: ['rein_my_introduction'], optional: true });
  },
});
