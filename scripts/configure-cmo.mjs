import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CMO_ID, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL, validatePluginConfig,
} from '../plugins/rein-cmo/runtime.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const distinct = (left, right) => {
  if (!left || !right) return true;
  const a = relative(resolve(left), resolve(right));
  const b = relative(resolve(right), resolve(left));
  return a.startsWith('../') && b.startsWith('../');
};

function appendUnique(values, value) {
  return values?.includes(value) ? [...values] : [...(values ?? []), value];
}

export function configureCmo(original, {
  workspace, agentDir, dbPath, cronBindingsPath, delegates, supervisors = [], model,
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

  // Preserve an implicit default if adding the first configured named agent.
  const main = entries.main ??= {};
  const mainSubagents = main.subagents ??= {};
  mainSubagents.allowAgents = appendUnique(mainSubagents.allowAgents ?? agentConfig.defaults?.subagents?.allowAgents, CMO_ID);

  for (const id of new Set(supervisors.map(entry => entry.agentId))) {
    if (!Object.hasOwn(entries, id) || id === CMO_ID) throw new Error('A configured supervisor agent is required.');
    const tools = entries[id].tools ??= {};
    const key = Array.isArray(tools.allow) ? 'allow' : 'alsoAllow';
    tools[key] = appendUnique(tools[key], SUPERVISOR_TOOL);
  }
  // Restrict the named agent independently of the host's ordinary agent and channel tool policies.
  entries[CMO_ID] = {
    name: 'CMO Nori',
    description: 'Editorial operations for Rein Protocol Foundation’s X account.',
    workspace, agentDir,
    model: { primary: model, fallbacks: [] },
    runtime: { type: 'embedded' },
    skills: ['cmo-editorial'],
    subagents: { allowAgents: [] },
    tools: {
      allow: [EDITORIAL_TOOL],
      elevated: { enabled: false },
      codeMode: { enabled: false },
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
    config: validatePluginConfig({ dbPath, cronBindingsPath, delegates, supervisors }),
  };
  return config;
}

export async function seedCmoWorkspace(workspace) {
  const targetSkills = join(workspace, 'skills', 'cmo-editorial');
  await mkdir(targetSkills, { recursive: true, mode: 0o700 });
  const files = [
    [join(repository, 'workspace', CMO_ID, 'AGENTS.md'), join(workspace, 'AGENTS.md')],
    [join(repository, 'workspace', 'skills', 'cmo-editorial', 'SKILL.md'), join(targetSkills, 'SKILL.md')],
  ];
  for (const [source, target] of files) {
    // Existing workspace policies stay intact on candidate regeneration.
    try {
      await copyFile(source, target, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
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
      console.error(error.code === 'EEXIST' ? 'Choose a new output path.' :
        'Could not prepare CMO configuration. Check the settings and directory permissions.');
      process.exitCode = 1;
    }
  }
}
