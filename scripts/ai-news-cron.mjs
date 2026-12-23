// Build only the two payload patches. Applying them is a separate operator action.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function newsSchedule(runtimeDirectory, jobs) {
  const template = readFileSync(new URL('../templates/ai-news-job.md', import.meta.url), 'utf8').trim();
  const { daily, weekly } = jobs;
  if (daily === weekly || ![daily, weekly].every(id =>
    typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)))
    throw Error('Two distinct existing AI news jobs required');
  return {
    plugin: { enabled: true, config: { runtimeDirectory: resolve(runtimeDirectory), daily, weekly } },
    updates: ['daily', 'weekly'].map(edition => ({
      id: jobs[edition],
      patch: { payload: { kind: 'agentTurn', message: template.replaceAll('{{edition}}', edition),
        toolsAllow: ['rein_ai_news'] } },
    })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = process.argv[2];
  if (!directory || process.argv.length !== 3) throw Error('Expected the private ai-news runtime directory');
  console.log(JSON.stringify(newsSchedule(directory, JSON.parse(readFileSync(join(directory, 'jobs.json'), 'utf8'))), null, 2));
}
