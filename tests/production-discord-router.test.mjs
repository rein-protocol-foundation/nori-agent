import test from 'node:test';
import assert from 'node:assert/strict';
import { withProductionDiscordRouter } from '../scripts/production-discord-router.mjs';
const source = {
  plugins: { entries: {
    'rein-router': { enabled: true, config: { enabled: true, gateway: { managed: { mode: 'console' } },
      channels: ['slack', 'discord'], adminSenders: [{ senderId: 'FIXTURE' }],
      developmentChannels: [{ agentId: 'development' }], fallbackRoutes: [] } },
    typesafe: { enabled: true, config: { apiKey: { source: 'env', id: 'JEV_API_KEY' } } },
  } },
  models: { providers: { 'rein-magpie': { apiKey: { source: 'env', id: 'REIN_MAGPIE_GATEWAY_KEY' } } } },
  agents: { defaults: { decisionModel: 'typesafe/jev-latest' } },
};
test('production defaults to router and preserves Discord permissions and data configuration', () => {
  const target = { channels: { discord: { dmPolicy: 'disabled', guilds: { fixture: { tools: { allow: ['rein_status'] } } } } },
    tools: { sessions: { visibility: 'tree' } }, agents: { defaults: { workspace: '/fixture/workspace' } },
    plugins: { allow: ['discord'], entries: { existing: { enabled: true } } },
    secrets: { providers: { private: { source: 'exec' } } } };
  const before = structuredClone(target);
  const next = withProductionDiscordRouter(source, target, '/fixture');
  assert.deepEqual(target, before);
  assert.deepEqual(next.channels, target.channels);
  assert.deepEqual(next.tools, target.tools);
  assert.deepEqual(next.secrets, target.secrets);
  assert.equal(next.agents.defaults.workspace, '/fixture/workspace');
  assert.equal(next.agents.defaults.model.primary, 'rein-magpie/auto');
  assert.deepEqual(next.plugins.entries['rein-router'].config.developmentChannels, []);
  assert.deepEqual(next.plugins.entries['rein-router'].config.adminSenders, []);
  assert.deepEqual(next.plugins.entries['rein-router'].config.channels, ['discord']);
  assert.deepEqual(withProductionDiscordRouter(source, next, '/fixture'), next);
});
test('unconfigured or disabled source fails visibly instead of silently bypassing routing', () => {
  assert.throws(() => withProductionDiscordRouter({}, {}, '/fixture'), /source_unavailable/);
  const disabled = structuredClone(source); disabled.plugins.entries['rein-router'].enabled = false;
  assert.throws(() => withProductionDiscordRouter(disabled, {}, '/fixture'), /source_unavailable/);
});
