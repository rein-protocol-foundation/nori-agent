#!/usr/bin/env node
import { statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { createPublicationCoordinator, readStatus, runAction } from '../plugins/rein-cmo/store.mjs';
import { CmoError, digitalId, requireValue, text } from '../plugins/rein-cmo/state.mjs';
import { extractPostId, receiptProof } from './lib/cmo-receipt.mjs';

const USAGE = `Usage: node scripts/cmo-editor-terminal.mjs [options] <command>
  whoami
  search <query> [--since YYYY-MM-DD]
  tweet <post-id-or-url>
  readback <publication-id> [public-url]
  measure <post-id> <24h|7d>

Options
  --db <absolute path>             NORI_CMO_DB
  --twitter <absolute executable>  NORI_CMO_TWITTER_BIN
  --browser-dir <absolute path>    NORI_CMO_EDITOR_CHROMIUM_DIR
  --profile <profile directory>    NORI_CMO_EDITOR_CHROME_PROFILE (default: Default)`;

const ACCOUNT_FAILURES = new Set(['account_warning', 'account_mismatch', 'authentication_failed']);
const PUBLIC_COUNTS = {
  publicViews: 'views', likes: 'likes', reposts: 'retweets', replies: 'replies', quotes: 'quotes', bookmarks: 'bookmarks',
};
const TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: '2-digit',
  hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
});

function print(value) {
  console.log(JSON.stringify(value, (key, item) => {
    if (typeof item === 'string' && key.endsWith('At') && Number.isFinite(Date.parse(item))) {
      return TIME.format(new Date(item));
    }
    return item;
  }, 2).replace(/[\u007f-\u009f\p{Cf}]/gu, char => `\\u{${char.codePointAt(0).toString(16)}}`));
}

function visible(value) {
  return value.replace(/[\p{Cc}\p{Cf}]/gu, char =>
    char === '\n' ? char : `\\u{${char.codePointAt(0).toString(16)}}`);
}

function publicCounts(post) {
  return Object.fromEntries(Object.entries(PUBLIC_COUNTS).map(([key, providerKey]) => {
    const value = post.metrics?.[providerKey];
    // Upstream v0.9.0 maps both an absent provider field and a real zero to 0.
    return [key, Number.isSafeInteger(value) && value > 0 ? value : null];
  }));
}

function showResult(result) {
  print(result);
  if (result.errorCode === 'rate_limited') {
    console.error('X reported a rate limit. Stop and review the X account before making another request.');
  } else if (ACCOUNT_FAILURES.has(result.errorCode)) {
    console.error('Check the dedicated browser session and X account notices before resuming.');
  }
  if (result.status === 'reconcile_pending') {
    console.error('Use readback to resolve the recorded publication. Review the account timeline if X returned no post ID.');
  }
  if (result.errorCode || !['published', 'reconcile_pending'].includes(result.status)) process.exitCode = 1;
}

export async function main({ timeoutMs, createTwitterCli } = {}) {
  requireValue(createTwitterCli, 'manual_publication_only');
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      db: { type: 'string' }, twitter: { type: 'string' }, 'browser-dir': { type: 'string' },
      profile: { type: 'string' }, since: { type: 'string' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) { console.log(USAGE); return; }
  const [command, ...args] = positionals;
  const arity = { whoami: [0], search: [1], tweet: [1], readback: [1, 2], measure: [2] };
  requireValue(Object.hasOwn(arity, command) && arity[command].includes(args.length)
    && (values.since == null || command === 'search'), 'invalid_command', USAGE);
  requireValue(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY, 'interactive_terminal_required',
    'Run this command in the dedicated editor terminal.');

  const db = values.db ?? process.env.NORI_CMO_DB;
  const executable = values.twitter ?? process.env.NORI_CMO_TWITTER_BIN;
  const browserDir = values['browser-dir'] ?? process.env.NORI_CMO_EDITOR_CHROMIUM_DIR;
  const profile = values.profile ?? process.env.NORI_CMO_EDITOR_CHROME_PROFILE ?? 'Default';
  requireValue([db, executable, browserDir].every(path => typeof path === 'string' && isAbsolute(path))
    && /^[-A-Za-z0-9_ ]+$/.test(profile) && profile.trim() === profile
    && typeof process.geteuid === 'function', 'invalid_editor_configuration', USAGE);
  requireValue(statSync(join(browserDir, profile), { throwIfNoEntry: false })?.isDirectory(),
    'browser_profile_missing', 'Open the configured browser profile and check the X session.');

  const actor = { role: 'operator', id: `host:uid:${process.geteuid()}` };
  const run = (action, input) => runAction(db, action, input, actor);
  const account = () => readStatus(db).accountId;
  const pauseForFailure = code => {
    if (code !== 'rate_limited' && !ACCOUNT_FAILURES.has(code)) return;
    const { accountId, paused } = readStatus(db);
    if (accountId && !paused) run('pause', { reason: code });
  };
  const configuredAccount = () => {
    const id = account();
    requireValue(id, 'connection_pending', 'Configure the Foundation X account ID in the operations database.');
    return id;
  };
  const signal = new AbortController();
  const twitter = createTwitterCli({ executable, browserDir, profile, signal: signal.signal, timeoutMs });
  const terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const cancel = () => signal.abort();
  terminal.on('SIGINT', cancel);
  terminal.on('close', cancel);
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  async function confirm(label, word) {
    let answer;
    try {
      answer = await terminal.question(`${label}\nType ${word} to proceed: `, { signal: signal.signal });
    } catch {
      throw new CmoError('cancelled');
    }
    requireValue(answer === word && !signal.signal.aborted, 'cancelled');
  }

  async function identify(expected) {
    const id = await twitter.identify();
    requireValue(!expected || id === expected, 'account_mismatch');
    return id;
  }
  async function checkedRead(postId, accountId) {
    await confirm(`Read X post ${postId} using configured account ${accountId}.`, `READ ${postId}`);
    await identify(accountId);
    return twitter.tweet(postId);
  }
  function forPublication(draft, accountId) {
    return createPublicationCoordinator(db, {
      identify: () => identify(accountId),
      readPost: async postId => receiptProof(await twitter.tweet(postId), draft.body, Boolean(draft.image)),
    }, { autoReadback: false });
  }

  try {
    await twitter.checkVersion();
    if (command === 'whoami') {
      const expected = account();
      await confirm(expected ? `Check the X session against account ${expected}.` : 'Check the X session.', 'CHECK');
      print({ accountId: await identify(expected) });
    } else if (command === 'search') {
      const id = configuredAccount();
      const query = text(args[0], 'query', 150);
      const since = values.since;
      requireValue(since == null || (/^\d{4}-\d\d-\d\d$/.test(since)
        && Number.isFinite(Date.parse(since)) && new Date(since).toISOString().startsWith(since)), 'invalid_since');
      const source = `twitter-cli Latest ${query}`;
      const scan = readStatus(db).scans.find(item => item.accountId === id && item.source === source);
      await confirm(`Read up to 10 X search results for “${visible(query)}”${since ? ` since ${since}` : ''} (account ${id}).`, 'READ');
      await identify(id);
      const envelope = await twitter.search(query, since);
      requireValue(account() === id, 'account_changed');
      print(run('record_search', { accountId: id, source, previousCursor: scan?.cursor, envelope }));
    } else if (command === 'tweet') {
      const postId = extractPostId(args[0]);
      const post = await checkedRead(postId, configuredAccount());
      print({ postId, authorId: post.author.id, body: post.text, parentPostId: post.inReplyToStatusId ?? null,
        quotedPostId: post.quotedTweet?.id ?? null, quotedBody: post.quotedTweet?.text ?? null,
        publishedAt: post.createdAtISO, ...publicCounts(post) });
    } else if (command === 'readback') {
      const publication = run('get_publication', { publicationId: args[0] });
      requireValue(publication.state === 'reconcile_pending', 'publication_not_pending');
      const postId = args[1] == null ? publication.postId : extractPostId(args[1], { urlRequired: true });
      requireValue(postId && (!publication.postId || postId === publication.postId), 'receipt_mismatch',
        'Supply the X URL for the pending publication or use the previously recorded post ID.');
      requireValue(configuredAccount() === publication.accountId, 'account_changed');
      const draft = run('get_draft', { draftId: publication.draftId });
      if (publication.postId) {
        await confirm(`Read back X post ${postId} (account ${publication.accountId}).`, `READ ${postId}`);
        await identify(publication.accountId);
        const observed = await forPublication(draft, publication.accountId).readback(publication.id, actor);
        pauseForFailure(observed.errorCode);
        showResult(observed);
      } else {
        const post = await checkedRead(postId, publication.accountId);
        print(run('reconcile_publication', { publicationId: publication.id, outcome: 'published',
          proof: receiptProof(post, draft.body, Boolean(draft.image)), reason: 'Editor located the post and verified it through twitter-cli' }));
      }
    } else if (command === 'measure') {
      const postId = digitalId(args[0], 'post ID');
      const window = args[1];
      requireValue(window === '24h' || window === '7d', 'invalid_metric_window');
      requireValue(run('due_metrics', {}).some(item => item.postId === postId && item.window === window), 'metric_not_due',
        'This measurement requires a verified post and an open measurement window.');
      const accountId = configuredAccount();
      const post = await checkedRead(postId, accountId);
      requireValue(post.author.id === accountId, 'receipt_mismatch');
      requireValue(account() === accountId, 'account_changed');
      print(run('record_metric', { postId, window, sampledAt: new Date().toISOString(), ...publicCounts(post),
        source: 'X public post counts via twitter-cli 0.9.0' }));
    }
  } catch (error) {
    pauseForFailure(error.code);
    throw error;
  } finally {
    terminal.close();
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    twitter.close();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    const code = error.code ?? 'editor_terminal_error';
    console.error(code);
    if (['invalid_command', 'invalid_editor_configuration', 'interactive_terminal_required', 'browser_profile_missing',
      'connection_pending', 'metric_not_due', 'receipt_mismatch'].includes(code) && error.message !== code) {
      console.error(error.message);
    }
    if (ACCOUNT_FAILURES.has(code)) console.error('Check the dedicated browser session and X account notices before resuming.');
    if (code === 'rate_limited') console.error('X reported a rate limit. Stop and review the X account before making another request.');
    process.exitCode = code === 'cancelled' ? 130 : 1;
  }
}
