import { pathToFileURL } from 'node:url';
import { removed, schema, withHistory } from './openclaw-history.mjs';

const repository = 'rein-protocol-foundation/nori-agent';
const upstream = 'openclaw/openclaw';
const dependencies = [209776, 209813, 209882, 210147, 210182, 210257];
const paths = [
  'src/plugins/compat/plugin-sdk-subpath-records.ts', removed,
  'src/cron/service/failure-alerts.ts', schema,
  'extensions/slack', 'extensions/discord', 'extensions/feishu', 'extensions/acpx',
];
const keywords = ['BREAKING', 'deprecat', 'plugin-sdk', 'heartbeat', 'tool_call'];

function weekStart(now) {
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
  const date = new Date(local);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function summarize(items) {
  const lines = items.slice(0, 80);
  if (items.length > lines.length) lines.push(`… ${items.length - lines.length} more`);
  return lines.join('\n') || '(none)';
}

export function scanHistory(url, previous, now) {
  return withHistory(url, 'refs/heads/main', (git, head) => {
    if (previous) git('merge-base', '--is-ancestor', previous, head);
    const range = previous ? [`${previous}..${head}`] : ['--since=' + new Date(now - 7 * 86400000).toISOString(), head];
    const files = git('log', ...range, '--format=', '--name-status', '--no-renames', '--', ...paths);
    const changes = [...new Set(files.split('\n').filter(Boolean))].sort();
    const hits = [];
    // Match bodies too. Never quote untrusted commit messages in an issue.
    const log = git('log', ...range, '-z', '--format=%H%x00%B');
    const fields = log.split('\0');
    for (let i = 0; i + 1 < fields.length; i += 2) {
      const message = fields[i + 1].toLowerCase();
      const matches = keywords.filter(word => message.includes(word.toLowerCase()));
      if (matches.length) hits.push(`- [${fields[i].slice(0, 10)}](https://github.com/${upstream}/commit/${fields[i]}) ${matches.join(', ')}`);
    }
    const link = previous ? `compare/${previous}...${head}` : `commits/${head}`;
    return {
      head,
      summary: [
        `[Upstream main](https://github.com/${upstream}/${link}) · ${previous ? 'since last report' : 'last seven days'}`,
        `### Watched file changes (A added, M modified, D deleted, ${changes.length} distinct entries)`,
        summarize(changes.map(line => '- `' + line.replace('\t', ' ').replaceAll('`', '%60').slice(0, 240) + '`')),
        `### Keyword hits (${hits.length} commits)`, summarize(hits),
      ].join('\n'),
    };
  });
}

async function request(path, token, body) {
  const response = await fetch(`https://api.github.com/repos/${path}`, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify({ body }),
  });
  if (!response.ok) throw new Error(`GitHub ${path} returned ${response.status}`);
  return response.json();
}

export async function weeklyWatch(env, now, api = request, scan = scanHistory) {
  const issue = env.OPENCLAW_WATCH_ISSUE;
  if (env.GITHUB_REPOSITORY !== repository || env.GITHUB_EVENT_NAME !== 'schedule' ||
      env.GITHUB_REF !== 'refs/heads/main' || !env.GITHUB_TOKEN || !/^[1-9]\d*$/.test(issue)) {
    throw new Error('Expected an authorized scheduled run and a local tracking issue');
  }
  const target = `${repository}/issues/${issue}`;
  const ticket = await api(target, env.GITHUB_TOKEN);
  if (ticket.state !== 'open' || ticket.pull_request) throw new Error('Expected an open tracking issue');

  const week = weekStart(now);
  let latest;
  for (let page = 1; ; page++) {
    const comments = await api(`${target}/comments?per_page=100&page=${page}`, env.GITHUB_TOKEN);
    if (!Array.isArray(comments)) throw new Error('Invalid issue comments');
    for (const comment of comments) {
      if (comment.user?.login !== 'github-actions[bot]') continue;
      const match = comment.body.match(/^<!-- openclaw-watch (\d{4}-\d\d-\d\d) ([a-f0-9]{40}) -->/);
      if (!match) {
        if (comment.body.startsWith('<!-- openclaw-watch ')) throw new Error('Invalid watch checkpoint');
        continue;
      }
      if (match[1] >= week) return 'Already reported';
      if (!latest || match[1] > latest[1]) latest = match;
    }
    if (comments.length < 100) break;
  }

  const states = [];
  for (const id of dependencies) {
    // Public upstream reads never receive the local token.
    const item = await api(`${upstream}/issues/${id}`);
    if (!['open', 'closed'].includes(item.state)) throw new Error('Invalid upstream state');
    const kind = item.pull_request ? 'PR' : 'Issue';
    const state = item.pull_request?.merged_at ? 'merged' : item.state;
    states.push(`- ${kind} ${id} — ${state}`);
  }
  const { head, summary } = scan(`https://github.com/${upstream}.git`, latest?.[2], now);
  const body = [
    `<!-- openclaw-watch ${week} ${head} -->`,
    `## OpenClaw watch · week of ${week} (Los Angeles)`,
    '### Dependencies', ...states, summary,
  ].join('\n');
  await api(`${target}/comments`, env.GITHUB_TOKEN, body);
  return 'Reported';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = { ...process.env };
  delete process.env.GITHUB_TOKEN; // Keep the issue token out of Git subprocesses.
  console.log(await weeklyWatch(env, new Date()));
}
