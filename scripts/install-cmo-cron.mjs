import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CMO_ID, CMO_TOOLS, FIRECRAWL_TOOLS, SEARCH_TOOL, EDITORIAL_TOOL, PLUGIN_ID, SCHEDULES, readCronBindings, validatePluginConfig,
} from '../plugins/rein-cmo/runtime.mjs';

const reports = new Set(['planning', 'weekly_review', 'video']);
const reportGuidance = [
  'Use the CMO editorial tool.',
  'For Slack, write in natural first-person prose without fixed status headings.',
  'When no member action is needed, give the verified result and say no review is needed in one sentence.',
  'When a decision is needed, give the exact next step, the relevant copy once, the recorded topicReason and any suggested posting date and time with PST or PDT.',
  'Use only recorded details. Suggested times are recommendations for the owner.',
  'For routine updates use fewer than 120 Chinese characters outside copy and links. Keep planning and weekly decisions to three short bullets total.',
  'Leave alternatives, private notes, process logs, credits, tracking IDs and credentials in the record.',
  'Only the owner posts manually. Never access an X account, fetch X pages, use twitter-cli or contact partners.',
  'The host delivers reviewed cards. No approval command or duplicate copy. Only ask for a URL in the manual card thread.',
].join(' ');

export function scheduledCmoJobs(previous = {}, tools = CMO_TOOLS, destination) {
  const installed = new Set(Object.values(previous));
  return Object.entries(SCHEDULES).map(([job, { expression, task }]) => ({
    job,
    spec: {
      name: `CMO Nori · ${job.replaceAll('_', ' ')}`,
      declarationKey: `cmo-nori-${job}`,
      agentId: CMO_ID,
      ...(!['publishing', 'discovery'].includes(job) && installed.has(job) ? {} : { enabled: false }),
      schedule: { kind: 'cron', expr: expression, tz: 'America/Los_Angeles' },
      sessionTarget: 'isolated',
      wakeMode: 'now',
      payload: {
        kind: 'agentTurn',
        message: ['weekly_updates', 'video'].includes(job) ? task : ['originals', 'discovery'].includes(job)
          ? `Editorial job: ${job}. ${task} Use the CMO editorial tool. Only the owner posts manually. Never access X or contact anyone. Return NO_REPLY.`
          : `Editorial job: ${job}. ${task} ${reportGuidance}`,
        toolsAllow: job === 'video' ? tools.filter(name => name !== EDITORIAL_TOOL) :
          job === 'discovery' ? [EDITORIAL_TOOL, 'read', SEARCH_TOOL] :
          ['planning', 'originals', 'weekly_updates'].includes(job) ? [...tools] : [EDITORIAL_TOOL, 'read'],
        timeoutSeconds: ['originals', 'discovery'].includes(job) ? 480 : 300,
      },
      delivery: reports.has(job) && destination ? {
        mode: 'announce', channel: 'slack', accountId: destination.accountId, to: 'channel:' + destination.channelId,
      } : { mode: 'none' },
    },
  }));
}

export async function installCmoCron(config, addJob, channelId, { videoOnly = false } = {}) {
  const plugin = config.plugins?.entries?.[PLUGIN_ID];
  if (!plugin?.enabled || !config.agents?.entries?.[CMO_ID] || config.cron?.enabled === false) {
    throw new Error('Enable and validate the CMO profile and native cron first.');
  }
  const { cronBindingsPath, slackMemberChannels = [] } = validatePluginConfig(plugin.config);
  const matches = slackMemberChannels.filter(scope => scope.channelId === channelId);
  if ((channelId || videoOnly) && matches.length !== 1) throw new Error('Select one configured CMO Slack channel.');
  const previous = readCronBindings(cronBindingsPath);
  await mkdir(dirname(cronBindingsPath), { recursive: true, mode: 0o700 });
  // Video is opt-in. Installing it must never upsert, reschedule or disable X/email jobs.
  const jobs = Object.fromEntries(Object.entries(previous).filter(([, name]) => (name === 'video') !== videoOnly));
  for (const { job, spec } of scheduledCmoJobs(previous,
    config.agents.entries[CMO_ID].tools?.allow?.includes(SEARCH_TOOL) ? FIRECRAWL_TOOLS : CMO_TOOLS, matches[0])) {
    if ((job === 'video') !== videoOnly) continue;
    const result = await addJob(spec);
    const registered = result.job ?? result;
    if (typeof registered.id !== 'string' || !/^[\w-]{1,128}$/.test(registered.id) ||
        Object.hasOwn(jobs, registered.id) || registered.agentId !== CMO_ID ||
        (spec.enabled === false && registered.enabled !== false) ||
        registered.declarationKey !== spec.declarationKey || Object.entries(spec.delivery).some(([key, value]) => registered.delivery?.[key] !== value) ||
        registered.sessionTarget !== 'isolated' || registered.payload?.kind !== 'agentTurn') {
      throw new Error('Native cron did not return the expected isolated CMO job.');
    }
    jobs[registered.id] = job;
  }
  const candidate = `${cronBindingsPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(candidate, JSON.stringify(jobs, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(candidate, cronBindingsPath);
  } finally {
    await rm(candidate, { force: true });
  }
  return jobs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [configPath, cli, ...extra] = process.argv.slice(2);
  if (!configPath || !cli || extra.length) {
    console.error('Usage: node scripts/install-cmo-cron.mjs <active-openclaw.json> <openclaw-executable>');
    process.exitCode = 2;
  } else {
    try {
      const config = JSON.parse(await readFile(configPath, 'utf8'));
      const jobs = await installCmoCron(config, spec => {
        const result = spawnSync(cli, ['gateway', 'call', 'cron.add', '--params', JSON.stringify(spec), '--json'], {
          env: { ...process.env, OPENCLAW_CONFIG_PATH: configPath },
          encoding: 'utf8', timeout: 60000, maxBuffer: 2 * 1024 * 1024,
        });
        if (result.error || result.status !== 0) throw new Error('Native cron registration failed.');
        return JSON.parse(result.stdout);
      }, process.env.NORI_CMO_SLACK_CHANNEL, { videoOnly: process.env.NORI_CMO_VIDEO_ONLY === '1' });
      console.log(JSON.stringify(jobs, null, 2));
    } catch {
      console.error('Could not register CMO cron jobs. Check native gateway access and the active profile, then rerun to reconcile.');
      process.exitCode = 1;
    }
  }
}
