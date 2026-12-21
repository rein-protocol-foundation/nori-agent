import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { indexedReplies } from './reply-discovery.mjs';

const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' });

// Remove randomized SDK boundary IDs only in the offline, blinded copy.
// Keep the trust markers intact in every tool response and review input.
const plain = value => value.replace(/^\s*<<<EXTERNAL_UNTRUSTED_CONTENT id="[^"]+">>>\nSource: [^\n]+\n---\n/, '')
  .replace(/\n<<<END_EXTERNAL_UNTRUSTED_CONTENT id="[^"]+">>>\s*$/, '');

function measure(name, { result, ms, costUSD, error }, now) {
  const provider = name === 'firecrawl' ? 'Firecrawl' : 'Querit';
  if (error) return { provider, ms, error };
  try {
    // Never admit the comparison provider's URLs into the actual draft allowlist.
    const hits = indexedReplies(result, { posts: new Map() }, now).results;
    const seen = new Set();
    const samples = [];
    for (const hit of hits) {
      const [, author, , id] = new URL(hit.url).pathname.split('/');
      if (seen.has(id)) continue;
      seen.add(id);
      samples.push({ id, author, title: plain(hit.title), description: plain(hit.description) });
    }
    return { provider, ms, costUSD, cached: result.cached === true, returned: result.results.length,
      eligible: samples.length, samples };
  } catch {
    return { provider, ms, error: 'invalid_response' };
  }
}

export async function savePair({ bindings, primary, now, count, index }, outcomes) {
  const directory = join(dirname(bindings), 'search-trial');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || (stat.mode & 0o077) || stat.uid !== process.getuid()) throw new Error('Unsafe trial directory');
  const pair = ['firecrawl', 'querit'].map(name => measure(name, outcomes[name], now));
  const record = { schema: 1, day: localDate.format(now), now, primary, count, index, pair };
  const path = join(directory, 'pair-' + randomUUID());
  await writeFile(path + '.tmp', JSON.stringify(record), { mode: 0o600, flag: 'wx' });
  await rename(path + '.tmp', path + '.json');
}
