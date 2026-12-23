import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CMO_ID, CMO_TOOLS, FIRECRAWL_TOOLS, DELEGATE_TOOL, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL, validatePluginConfig,
} from '../plugins/rein-cmo/runtime.mjs';

const missingSearchConfig = 'Sandboxed CMO with Querit requires enabled Firecrawl and plugins.entries.firecrawl.config.webSearch.apiKey.';
const repository = fileURLToPath(new URL('../', import.meta.url));
const distinct = (left, right) => {
  if (!left || !right) return true;
  const a = relative(resolve(left), resolve(right));
  const b = relative(resolve(right), resolve(left));
  return a.startsWith('../') && b.startsWith('../');
};

// Skills CMO Nori loads from its own workspace. Brand and format guidance live in
// skills so the workspace AGENTS.md stays short.
export const CMO_SKILLS = [
  'cmo-weekly-updates', 'cmo-editorial', 'cmo-account-safety', 'cmo-positioning', 'cmo-brand-voice', 'cmo-x-playbook',
  'cmo-trend-jacking', 'cmo-visuals', 'cmo-humanizer', 'cmo-growth-plan', 'nori-clear-writing', 'nori-web-search',
];

function appendUnique(values, value) {
  return values?.includes(value) ? [...values] : [...(values ?? []), value];
}

const previousSlackCmoGuidance = 'For CMO Nori editorial requests in this channel, call rein_cmo_delegate with the specific task. An accepted receipt confirms submission. Use rein_cmo_supervise to inspect results, correct a draft by version, or pause editorial work.';

const priorMemberGuidance = 'Delegate social media writing, planning and analysis to rein_cmo_delegate. Use rein_cmo_supervise for the queue, progress, corrections and pauses. Reply here with the verified outcome and requested copy. Keep tracking IDs internal unless asked.';

const slackCmoGuidance = 'Delegate social media writing, planning and analysis to rein_cmo_delegate. For a queue or progress question use rein_cmo_supervise, report what it found and finish. If the queue is empty, say so. A new draft requires a writing request. For a combined inspection and writing request, delegate once and let CMO inspect the queue. Use supervision for requested corrections and pauses. Reply in this thread with the verified result and requested copy.';

function addScopedSlackTools(config, scope, marketing) {
  const slack = (config.channels ??= {}).slack ??= {};
  const account = scope.accountId === 'default' && !slack.accounts?.default ? slack :
    slack.accounts?.[scope.accountId];
  if (!account) throw new Error('A configured Slack account is required for CMO member access.');
  const channels = account.channels ??= structuredClone(slack.channels ?? {});
  const exact = [`team:${scope.workspaceId}:channel:${scope.channelId}`, scope.channelId, `channel:${scope.channelId}`]
    .flatMap(key => [key, key.toLowerCase()]).find(key => Object.hasOwn(channels, key));
  const rule = channels[exact ?? scope.channelId] ??= structuredClone(channels['*'] ?? {});
  if (rule.enabled === false) throw new Error('CMO may not activate a disabled Slack channel.');
  for (const previous of [previousSlackCmoGuidance, priorMemberGuidance]) {
    if (rule.systemPrompt?.includes(previous)) rule.systemPrompt = rule.systemPrompt.replace(previous, slackCmoGuidance);
  }
  if (!rule.systemPrompt?.includes(slackCmoGuidance)) {
    rule.systemPrompt = [rule.systemPrompt, slackCmoGuidance].filter(Boolean).join('\n\n');
  }
  for (const policy of [rule.tools, ...Object.values(rule.toolsBySender ?? {})]) {
    if (policy?.allow?.length) {
      policy.allow = [...new Set([...policy.allow, DELEGATE_TOOL, SUPERVISOR_TOOL, ...(marketing ? ['automations'] : [])])];
    }
  }
}

export function configureCmo(original, {
  workspace, agentDir, dbPath, cronBindingsPath, delegates, supervisors = [], replyDiscoveryEnabled, discoverySearch, manualPostChannelId, slackMemberChannels, model, sandbox, returnTimeoutMinutes, reviewModel, reviewProviderStore, imageProviderStore, codexImageSocket,
  pluginPath = join(repository, 'plugins', PLUGIN_ID),
}) {
  if (![workspace, agentDir, pluginPath].every(path => typeof path === 'string' && isAbsolute(path)) ||
      typeof model !== 'string' || !/^[^/\s]+\/\S+$/.test(model)) {
    throw new Error('CMO requires absolute directories and a qualified embedded model.');
  }
  const config = structuredClone(original);
  const agentConfig = config.agents ??= {};
  if (agentConfig.list !== undefined) throw new Error('Migrate legacy agents.list through native OpenClaw first.');
  const entries = agentConfig.entries ??= {};
  const prior = entries[CMO_ID];
  const ownsPrior = config.plugins?.entries?.[PLUGIN_ID]?.config?.dbPath;
  if (prior && (!ownsPrior || prior.workspace !== workspace || prior.agentDir !== agentDir ||
      !prior.tools?.allow?.includes(EDITORIAL_TOOL))) {
    throw new Error('The named CMO agent conflicts with an existing agent configuration.');
  }
  const otherWorkspaces = [
    agentConfig.defaults?.workspace, ...Object.entries(entries).filter(([id]) => id !== CMO_ID).flatMap(([, entry]) => [
      entry.workspace, entry.agentDir,
    ]),
  ].filter(Boolean);
  if (!distinct(workspace, agentDir) || otherWorkspaces.some(path => !distinct(path, workspace) || !distinct(path, agentDir)) ||
      !distinct(workspace, dbPath) || !distinct(workspace, cronBindingsPath)) {
    throw new Error('The CMO workspace and agent directory must be separate from existing agent workspaces and state files.');
  }
  if ((config.bindings ?? []).some(binding => binding.agentId === CMO_ID) ||
      Object.entries(entries).some(([id, entry]) => id !== CMO_ID && id.toLowerCase() === CMO_ID && entry)) {
    throw new Error('Remove direct CMO channel bindings or conflicting agent IDs before provisioning.');
  }

  const cmoConfig = validatePluginConfig({
    dbPath, cronBindingsPath, delegates, supervisors,
    ...(discoverySearch === undefined ? {} : { discoverySearch }),
    ...(replyDiscoveryEnabled === undefined ? {} : { replyDiscoveryEnabled }),
    ...(manualPostChannelId === undefined ? {} : { manualPostChannelId }),
    ...(codexImageSocket === undefined ? {} : { codexImageSocket }),
    ...(reviewModel === undefined ? {} : { reviewModel }),
    ...(reviewProviderStore === undefined ? {} : { reviewProviderStore }),
    ...(imageProviderStore === undefined ? {} : { imageProviderStore }),
    ...(returnTimeoutMinutes === undefined ? {} : { returnTimeoutMinutes }), ...(slackMemberChannels ? { slackMemberChannels } : {}),
  });
  for (const scope of cmoConfig.slackMemberChannels ?? []) addScopedSlackTools(config, scope, scope.channelId === manualPostChannelId);
  const memberAgents = (cmoConfig.slackMemberChannels ?? []).map(scope => scope.agentId);
  // Preserve an implicit default if adding the first configured named agent.
  const main = entries.main ??= {};
  if (cmoConfig.delegates.length) {
    const subagents = main.subagents ??= {};
    subagents.allowAgents = appendUnique(subagents.allowAgents ?? agentConfig.defaults?.subagents?.allowAgents, CMO_ID);
  }

  for (const id of new Set([...supervisors.map(entry => entry.agentId), ...memberAgents])) {
    if (!Object.hasOwn(entries, id) || id === CMO_ID) throw new Error('A configured supervisor agent is required.');
    const tools = entries[id].tools ??= {};
    const key = Array.isArray(tools.allow) ? 'allow' : 'alsoAllow';
    tools[key] = appendUnique(tools[key], SUPERVISOR_TOOL);
    if (memberAgents.includes(id)) tools[key] = appendUnique(tools[key], DELEGATE_TOOL);
  }
  const cmoSandbox = memberAgents.length ? {
    backend: 'docker',
    ...(sandbox ?? prior?.sandbox),
    mode: 'all', scope: 'session', workspaceAccess: 'ro',
  } : sandbox ?? prior?.sandbox;
  // The native tool pins the global provider. Querit is external and therefore
  // ineligible in a sandbox. Keep Main's choice and use the SDK's per-call selector.
  const search = config.tools?.web?.search;
  const useFirecrawl = cmoSandbox?.mode === 'all' && search?.enabled !== false && search?.provider === 'querit';
  if (discoverySearch && !useFirecrawl) throw new Error('Discovery search routing requires the sandboxed CMO search tool.');
  const firecrawl = config.plugins?.entries?.firecrawl;
  if (useFirecrawl && (!firecrawl?.enabled || !firecrawl.config?.webSearch?.apiKey ||
      config.plugins.deny?.includes('firecrawl') || (config.plugins.allow?.length && !config.plugins.allow.includes('firecrawl')))) {
    throw new Error(missingSearchConfig);
  }
  const tools = useFirecrawl ? FIRECRAWL_TOOLS : CMO_TOOLS;
  // Restrict the named agent independently of the host's ordinary agent and channel tool policies.
  entries[CMO_ID] = {
    name: 'CMO Nori',
    description: 'Editorial operations for Rein Protocol Foundation’s X account.',
    workspace, agentDir,
    model: { primary: model, fallbacks: [] },
    runtime: { type: 'embedded' },
    skills: imageProviderStore || codexImageSocket ? [...CMO_SKILLS, 'creative-project'] : [...CMO_SKILLS],
    ...(cmoSandbox ? { sandbox: cmoSandbox } : {}),
    subagents: { allowAgents: [] },
    tools: {
      allow: [...tools],
      fs: { workspaceOnly: true },
      elevated: { enabled: false },
      codeMode: { enabled: false },
      sandbox: { tools: { allow: [...tools] } },
      agentToAgent: { send: [] },
    },
  };

  const plugins = config.plugins ??= {};
  if (plugins.enabled === false || plugins.deny?.includes(PLUGIN_ID)) throw new Error('CMO is denied by host plugin settings.');
  if (plugins.allow?.length) plugins.allow = appendUnique(plugins.allow, PLUGIN_ID);
  const load = plugins.load ??= {};
  if (load.paths?.some(path => basename(path) === PLUGIN_ID && path !== pluginPath)) {
    throw new Error('The existing CMO plugin path conflicts with this release.');
  }
  load.paths = appendUnique(load.paths, pluginPath);
  const pluginEntries = plugins.entries ??= {};
  pluginEntries[PLUGIN_ID] = {
    ...pluginEntries[PLUGIN_ID],
    enabled: true,
    hooks: { ...pluginEntries[PLUGIN_ID]?.hooks, allowConversationAccess: true },
    config: cmoConfig,
  };
  return config;
}

async function ensureDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  if (!(await lstat(path)).isDirectory()) throw new Error('CMO workspace directories must not be links.');
}

async function seedFile(source, target) {
  if (!(await lstat(source)).isFile()) throw new Error('Expected a regular CMO workspace file.');
  try {
    await copyFile(source, target, constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== 'EEXIST' || !(await lstat(target)).isFile()) throw error;
  }
}

async function seedSkill(source, target) {
  if (!(await lstat(source)).isDirectory()) throw new Error('Expected a CMO skill directory.');
  await ensureDirectory(target);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const seed = entry.isDirectory() ? seedSkill : seedFile;
    await seed(join(source, entry.name), join(target, entry.name));
  }
}

export async function seedCmoWorkspace(workspace, templates = join(repository, 'workspace')) {
  await ensureDirectory(workspace);
  for (const name of ['AGENTS.md', 'SOUL.md']) {
    await seedFile(join(templates, CMO_ID, name), join(workspace, name));
  }
  await ensureDirectory(join(workspace, 'skills'));
  for (const skill of CMO_SKILLS) {
    const source = join(templates, 'skills', skill);
    if (!(await lstat(join(source, 'SKILL.md'))).isFile()) throw new Error('Missing CMO skill instructions.');
    await seedSkill(source, join(workspace, 'skills', skill));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output, settingsPath, ...extra] = process.argv.slice(2);
  if (!input || !output || !settingsPath || extra.length) {
    console.error('Usage: node scripts/configure-cmo.mjs <openclaw.json> <new-output.json> <settings.json>');
    process.exitCode = 2;
  } else {
    try {
      const original = JSON.parse(await readFile(input, 'utf8'));
      const settings = JSON.parse(await readFile(settingsPath, 'utf8'));
      const config = configureCmo(original, settings);
      await seedCmoWorkspace(settings.workspace);
      await writeFile(output, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    } catch (error) {
      console.error(error.message === missingSearchConfig ? missingSearchConfig : error.code === 'EEXIST' ? 'Choose a new output path.' :
        'Could not prepare CMO configuration. Check the settings and directory permissions.');
      process.exitCode = 1;
    }
  }
}
