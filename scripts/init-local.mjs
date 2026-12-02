import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { root, environment, requireSource } from './runtime-env.mjs';
import { registerReplyPresentationPlugin } from './configure-reply-presentation.mjs';
requireSource();
const env = environment();
mkdirSync(env.OPENCLAW_STATE_DIR, { recursive: true, mode: 0o700 });
if (existsSync(env.OPENCLAW_CONFIG_PATH)) {
  console.log('Existing local OpenClaw config preserved.');
} else {
  const config = {
    gateway: { mode: 'local', bind: 'loopback', port: 18791, auth: { mode: 'token', token: randomBytes(32).toString('hex') } },
    // OpenClaw 2026.11 retired agents.defaults.heartbeat; automation delivery defaults to the owner.
    agents: { defaults: { workspace: resolve(root, 'workspace') } },
    // Weekly Skill Workshop curator turns are off for Nori (owner decision 2026-11-30 PST, #295).
    // 2026.11 moved skills.workshop to the skill-workshop plugin entry; enabled:false (beyond what
    // Doctor writes) keeps it off even if a later doctor --fix adds it to plugins.allow.
    plugins: { allow: ['rein-operations'], load: { paths: [resolve(root, 'plugins/rein-operations')] },
      entries: { 'rein-operations': { enabled: true }, 'skill-workshop': { enabled: false, config: { autonomous: { mode: 'off' } } } } },
    meta: { migrations: { skillWorkshopPlugin: true } },
  };
  registerReplyPresentationPlugin(config);
  writeFileSync(env.OPENCLAW_CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Created isolated local config; channels and models remain unconfigured.');
}
