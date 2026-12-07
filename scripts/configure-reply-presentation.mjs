import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pluginId = 'rein-reply-presentation';
const supportedChannels = ['slack', 'discord', 'feishu'];
const bundledPlugin = fileURLToPath(new URL(`../plugins/${pluginId}`, import.meta.url));

function usesImplicitSlackProgress(channel) {
  // Slack overlays account streaming keys on the root. An account with progress options and
  // no mode already relies on native progress, so a new root mode must keep its options active.
  return [channel, ...Object.values(channel.accounts ?? {})].some(({ streaming }) =>
    streaming?.mode === undefined && streaming?.progress !== undefined);
}

export function registerReplyPresentationPlugin(config) {
  const plugins = config.plugins ??= {};
  if (plugins.enabled === false || plugins.deny?.includes(pluginId) ||
      plugins.entries?.[pluginId]?.enabled === false) return;

  const entries = plugins.entries ??= {};
  const entry = entries[pluginId] ??= {};
  entry.enabled ??= true;
  if (plugins.allow?.length && !plugins.allow.includes(pluginId)) plugins.allow.push(pluginId);

  const load = plugins.load ??= {};
  const paths = load.paths ??= [];
  if (paths.some(path => basename(path) === pluginId)) return;
  // Use the same release directory as the other Rein plugins on an installed profile.
  const sibling = paths.find(path => ['rein-operations', 'rein-router'].includes(basename(path)));
  paths.push(sibling ? join(dirname(sibling), pluginId) : bundledPlugin);
}

/** Return a candidate with native presentation defaults for the selected configured channels. */
export function configureReplyPresentation(original, { channels = supportedChannels, upgradeLarkRendering = false } = {}) {
  const config = structuredClone(original);
  const selected = supportedChannels.filter(id =>
    channels.includes(id) && config.channels?.[id] && config.channels[id].enabled !== false);
  if (!selected.length) return config;

  registerReplyPresentationPlugin(config);
  for (const id of selected) {
    const channel = config.channels[id];
    // Flat keys and scalar streaming are legacy overrides. Leave them to OpenClaw Doctor.
    if ((channel.streaming === undefined || typeof channel.streaming === 'object') &&
        channel.streamMode === undefined && channel.nativeStreaming === undefined) {
      const streaming = channel.streaming ??= {};
      // Older Nori Lark provisioning explicitly used raw/off. Change that known pair only
      // when preparing a candidate with the operator's explicit upgrade switch.
      if (id === 'feishu' && upgradeLarkRendering && channel.renderMode === 'raw' && streaming.mode === 'off') {
        channel.renderMode = 'card';
        streaming.mode = 'partial';
      }
      streaming.mode ??= id === 'discord' || (id === 'slack' && usesImplicitSlackProgress(channel))
        ? 'progress' : 'partial';
      if (id === 'slack' && streaming.mode === 'partial') {
        streaming.nativeTransport ??= true;
      }
    }
    if (id === 'feishu') {
      channel.renderMode ??= 'card';
      channel.typingIndicator ??= true;
    } else {
      const markdown = channel.markdown ??= {};
      markdown.tables ??= 'bullets';
    }
    // Slack's reaction also works for turns without a native reply-stream thread.
    if (id === 'slack') channel.typingReaction ??= 'hourglass_flowing_sand';
    // Use native mention acknowledgement and preserve the narrower default reaction scope.
    if (id === 'discord' && config.messages?.ackReactionScope === undefined) {
      channel.ackReactionScope ??= 'group-mentions';
    }
  }

  const messages = config.messages ??= {};
  const usage = messages.responseUsage;
  // A scalar or a map with a default already expresses an intentional global preference.
  if (typeof usage !== 'string' && usage?.default === undefined) {
    const perChannel = messages.responseUsage ??= {};
    // `full` enables OpenClaw's footer with context-window occupancy when available.
    for (const id of selected) perChannel[id] ??= 'full';
  }
  return config;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output, flag, ...extra] = process.argv.slice(2);
  if (input === '--check-registration' && output && !flag) {
    try {
      const { plugins = {} } = JSON.parse(await readFile(output, 'utf8'));
      const registered = plugins.enabled !== false && !plugins.deny?.includes(pluginId) &&
        plugins.entries?.[pluginId]?.enabled !== false && (!plugins.allow?.length || plugins.allow.includes(pluginId)) &&
        plugins.load?.paths?.some(path => basename(path) === pluginId);
      console.log(registered ? 'Reply presentation registered in profile.' : 'Reply presentation missing or disabled in profile.');
      if (!registered) process.exitCode = 1;
    } catch {
      console.error('Could not inspect reply presentation registration.');
      process.exitCode = 1;
    }
  } else if (!input || !output || extra.length || (flag !== undefined && flag !== '--upgrade-lark-rendering')) {
    console.error('Usage: node scripts/configure-reply-presentation.mjs <openclaw.json> <new-output.json> [--upgrade-lark-rendering]');
    process.exitCode = 2;
  } else {
    try {
      const config = configureReplyPresentation(JSON.parse(await readFile(input, 'utf8')), {
        upgradeLarkRendering: flag === '--upgrade-lark-rendering',
      });
      await writeFile(output, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    } catch (error) {
      // Configs can contain credentials, so never echo JSON parsing errors or excerpts.
      console.error(error.code === 'EEXIST' ? 'Reply presentation output already exists.' :
        'Could not prepare the reply presentation candidate. Provide a readable JSON config and a new output path.');
      process.exitCode = 1;
    }
  }
}
