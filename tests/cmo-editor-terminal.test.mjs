import { tick } from '../scripts/cmo-publisher.mjs';
import { createTwitterCli } from './cmo-cli-fixture.mjs';
import { receiptProof } from '../scripts/lib/cmo-receipt.mjs';
import { review } from './cmo-review-fixture.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createPublicationCoordinator, readStatus, runAction } from '../plugins/rein-cmo/store.mjs';

const script = fileURLToPath(new URL('../scripts/cmo-editor-terminal.mjs', import.meta.url));
const ACCOUNT = '900719925474012345';
const OTHER = '900719925474065432';
const POST = '900719925474099300';
const PARENT = '900719925474099301';
const SOURCE = 'https://example.org/project';
const BODY = `--synthetic draft\nEvidence ${SOURCE}`;
const ACTOR = { role: 'operator', id: 'synthetic:operator' };

// Exercise the real TTY checks and prompts. The subprocess executable is created locally below.
const PTY = String.raw`
import errno, json, os, pty, select, subprocess, sys, time

replies = json.load(sys.stdin)
master, slave = pty.openpty()
child = subprocess.Popen(sys.argv[1:], stdin=slave, stdout=slave, stderr=slave)
os.close(slave)
deadline = time.monotonic() + 8
captured = b''
prompt_buffer = b''

try:
    while time.monotonic() < deadline:
        readable, _, _ = select.select([master], [], [], 0.05)
        if not readable:
            if child.poll() is not None:
                break
            continue
        try:
            chunk = os.read(master, 4096)
        except OSError as error:
            if error.errno == errno.EIO:
                break
            raise
        if not chunk:
            break
        captured += chunk
        prompt_buffer += chunk
        if replies and replies[0][0].encode() in prompt_buffer:
            _, answer = replies.pop(0)
            os.write(master, (answer + '\n').encode())
            prompt_buffer = b''
    if child.poll() is None:
        child.wait(timeout=1)
finally:
    if child.poll() is None:
        child.kill()
        child.wait()
    os.close(master)
    sys.stdout.buffer.write(captured)
if replies:
    print('Editor did not ask for every expected input', file=sys.stderr)
    sys.exit(125)
sys.exit(child.returncode)
`;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cmo-editor-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = join(dir, 'state.sqlite');
  const twitter = join(dir, 'twitter');
  const log = join(dir, 'invocations.jsonl');
  const stub = join(dir, 'fixture.json');
  const browser = join(dir, 'browser');
  mkdirSync(join(browser, 'Default'), { recursive: true });
  const writeStub = data => writeFileSync(stub, JSON.stringify({ account: ACCOUNT, postId: POST, body: BODY, ...data }));
  writeStub({});
  writeFileSync(twitter, `#!${process.execPath}
import { appendFileSync, readFileSync } from 'node:fs';
const fixture = JSON.parse(readFileSync(${JSON.stringify(stub)}, 'utf8'));
const log = ${JSON.stringify(log)};
const call = process.argv.slice(2);
const [command] = call;
const prior = (() => {
  try { return readFileSync(log, 'utf8').trim().split('\\n').map(line => JSON.parse(line)); }
  catch { return []; }
})();
appendFileSync(log, JSON.stringify(call) + '\\n');
if (process.env.TWITTER_AUTH_TOKEN || process.env.TWITTER_COOKIE_STRING
  || process.env.TWITTER_PROXY || process.env.TWITTER_ALLOW_UNSIGNED || process.env.UNRELATED_SECRET
  || !readFileSync('config.yaml', 'utf8').includes('maxRetries: 0')) {
  throw new Error('Unfiltered environment or retry settings');
}
const wrap = data => console.log(JSON.stringify({ schema_version: '1', ok: true, data }));
const fail = (code, message) => {
  console.log(JSON.stringify({ schema_version: '1', ok: false, error: { code, message } }));
  process.exitCode = 1;
};
const tweet = {
  id: fixture.tweetId ?? fixture.postId, author: { id: fixture.authorId ?? fixture.account },
  text: fixture.tweetBody ?? fixture.body, isRetweet: false, media: fixture.media ?? [], urls: fixture.urls ?? [],
  createdAtISO: fixture.createdAt ?? new Date().toISOString().replace(/\\.\\d+Z$/, 'Z'),
  metrics: fixture.metrics ?? {}, inReplyToStatusId: fixture.parentId,
};
if (command === '--version') console.log('twitter, version 0.9.0');
else if (command === 'whoami') {
  const index = prior.filter(args => args[0] === 'whoami').length;
  if (fixture.expired) fail('not_authenticated', 'Expired');
  else if (fixture.whoamiWarning) fail('api_error', 'The account is temporarily locked. synthetic-private-provider-detail');
  else wrap({ user: { id: fixture.identities?.[index] ?? fixture.account, unrelated: 'synthetic-private-provider-detail' } });
} else if (command === 'post' || command === 'reply') {
  if (fixture.postMode === 'timeout') await new Promise(resolve => setTimeout(resolve, 20_000));
  else if (fixture.postMode === 'rate_limited') fail('api_error', 'Rate limit exceeded. synthetic-private-provider-detail');
  else {
    if (call.includes('--image') && readFileSync(call[call.indexOf('--image') + 1]).toString('hex') !== 'ffd8ff00ffd9') throw Error();
    wrap({ action: command, success: true, id: fixture.postId, replyTo: call.at(-2) });
  }
} else if (command === 'tweet') wrap([tweet]);
else if (command === 'search') wrap([tweet]);
else throw new Error('Unexpected command');
console.error('synthetic-private-provider-detail');
`, { mode: 0o700 });

  const run = (action, args, at) => runAction(db, action, args, ACTOR, at ? { now: () => new Date(at) } : undefined);
  function seed(edition = {}, at) {
    run('set_account', { accountId: ACCOUNT, reason: 'Synthetic account' }, at);
    if (edition.kind === 'trend_reply') {
      run('import_posts', { accountId: ACCOUNT, source: 'Synthetic search', envelope: {
        schema_version: '1', ok: true, data: [{ id: PARENT, author: { id: OTHER }, text: 'Synthetic lead' }],
      } }, at);
      run('review_lead', { accountId: ACCOUNT, postId: PARENT, projectUrl: SOURCE, projectEvidence: 'Synthetic fit' }, at);
    }
    let draft = run('create_draft', { kind: 'original', body: BODY, sourceUrl: SOURCE,
      audience: 'Developers', cta: 'Read the project notes', ...edition }, at);
    draft = review((action, args, actor) => runAction(db, action, args, actor ?? ACTOR,
      at ? { now: () => new Date(at) } : undefined), draft);
    if (draft.kind === 'trend_reply') return draft;
    return run('approve_draft', { draftId: draft.id, expectedVersion: draft.version, reason: 'Synthetic review' }, at);
  }
  function invoke(args, replies, { tty = true, timeoutMs } = {}) {
    const env = { ...process.env, TWITTER_AUTH_TOKEN: 'synthetic-cookie-do-not-pass',
      TWITTER_COOKIE_STRING: 'synthetic-cookie-do-not-pass', TWITTER_PROXY: 'synthetic-proxy-do-not-pass',
      TWITTER_ALLOW_UNSIGNED: '1', UNRELATED_SECRET: 'synthetic-secret-do-not-pass' };
    const entry = ['--input-type=module', '--eval',
      `import { main } from ${JSON.stringify(pathToFileURL(script).href)};
       import { createTwitterCli } from ${JSON.stringify(new URL('./cmo-cli-fixture.mjs', import.meta.url).href)};
       try { await main({createTwitterCli, timeoutMs: ${timeoutMs}}); }
       catch (error) { console.error(error.code, error.message); process.exitCode = 1; }`, '--'];
    const cmd = [process.execPath, ...entry, '--db', db, '--twitter', twitter, '--browser-dir', browser, ...args];
    const result = tty
      ? spawnSync('python3', ['-c', PTY, ...cmd], { env, input: JSON.stringify(replies), encoding: 'utf8', timeout: 11_000 })
      : spawnSync(cmd[0], cmd.slice(1), { env, input: 'CHECK\n', encoding: 'utf8', timeout: 11_000 });
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.notEqual(result.status, 125, output);
    assert.doesNotMatch(output, /synthetic-private-provider-detail|synthetic-cookie-do-not-pass|synthetic-secret-do-not-pass/);
    return { output, status: result.status };
  }
  return {
    db, invoke, run, seed, writeStub,
    async publish(mode = 'auto', timeoutMs) {
      const cli = createTwitterCli({ executable: twitter, browserDir: browser, profile: 'Default', timeoutMs });
      try { return await tick(db, cli, { mode }); } finally { cli.close(); }
    },
    calls: () => {
      try {
        return readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
          .filter(([name]) => name !== '--version');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return [];
      }
    },
  };
}

test('scan-only mode imports automatically and cannot publish approved copy', async t => {
  const f = fixture(t);
  f.seed();
  f.writeStub({ authorId: OTHER });
  assert.equal((await f.publish('scan')).inserted, 1);
  assert.equal((await f.publish('scan')).status, 'idle');
  assert.equal(readStatus(f.db).leads[0].authorId, OTHER);
  assert.deepEqual(f.calls().map(call => call[0]), ['whoami', 'search']);
});

test('pinned first send selects one exact edition, verifies t.co expansion and never replays', async t => {
  const f = fixture(t);
  f.seed();
  const draft = f.seed();
  f.writeStub({ tweetBody: BODY.replace(SOURCE, 'https://t.co/abc'), urls: [SOURCE] });
  const pin = draft.id + ':' + draft.version;
  assert.equal((await f.publish(draft.id + ':1')).status, 'imported');
  assert.equal((await f.publish(pin)).status, 'published');
  await f.publish(pin);
  assert.deepEqual(f.calls().filter(([name]) => name === 'post'), [['post', '--json', '--', BODY]]);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication.postId, POST);
});

test('reviewed reply goes to its parent and wrong readback never triggers a resend', async t => {
  const f = fixture(t);
  const draft = f.seed({ kind: 'trend_reply', accountId: ACCOUNT, parentPostId: PARENT });
  f.writeStub({ parentId: POST });
  const pending = await f.publish();
  assert.equal(pending.errorCode, 'receipt_mismatch');
  await f.publish();
  assert.deepEqual(f.calls().filter(([name]) => name === 'reply'), [['reply', '--json', '--', PARENT, BODY]]);
  f.writeStub({ parentId: PARENT });
  const result = f.invoke(['readback', pending.publicationId], [[`Type READ ${POST}`, `READ ${POST}`]]);
  assert.equal(result.status, 0, result.output);
  assert.equal(f.run('get_draft', { draftId: draft.id }).status, 'published');
});

test('the publisher stages only the versioned image and requires a photo in readback', async t => {
  const f = fixture(t);
  f.run('set_account', { accountId: ACCOUNT, reason: 'Synthetic account' });
  const worker = { id: 'cmo-run:art', role: 'cmo' };
  const draft = runAction(f.db, 'create_draft', { kind: 'original', body: BODY, imageBrief: { prompt: 'Crane' },
    audience: 'Builders', cta: 'Read', sourceUrl: SOURCE }, worker);
  const withArt = runAction(f.db, 'attach_reviewed_image', { draftId: draft.id, expectedVersion: 1 },
    { ...worker, reviewedImage: { buffer: Buffer.from('ffd8ff00ffd9', 'hex'), mimeType: 'image/jpeg' } });
  const final = review((action, args, actor) => runAction(f.db, action, args, actor), withArt);
  f.run('approve_draft', { draftId: draft.id, expectedVersion: final.version, reason: 'Owner' });
  f.writeStub({ tweetBody: BODY + ' https://t.co/art', media: [{ type: 'photo' }] });
  assert.equal((await f.publish()).status, 'published');
  assert.equal(f.calls().find(([cmd]) => cmd === 'post')[2], '--image');
  assert.throws(() => receiptProof({ media: [] }, BODY, true), { code: 'receipt_mismatch' });
});

test('an account warning pauses before any requested search', t => {
  const f = fixture(t);
  f.seed();
  f.writeStub({ whoamiWarning: true });
  const result = f.invoke(['search', 'agent safety'], [['Type READ', 'READ']]);
  assert.equal(result.status, 1);
  assert.match(result.output, /account_warning/);
  assert.equal(readStatus(f.db).pauseReason, 'account_warning');
  assert.deepEqual(f.calls().map(([name]) => name), ['whoami']);
});

test('timeouts stay pending, rate limits pause and identity mismatches never send', async t => {
  for (const mode of ['timeout', 'rate_limited', 'account_mismatch']) {
    const f = fixture(t);
    f.seed();
    f.writeStub({ postMode: mode, account: mode === 'account_mismatch' ? OTHER : ACCOUNT });
    const result = await f.publish('auto', 1200);
    assert.equal(result.errorCode, mode === 'timeout' ? 'twitter_timeout' : mode);
    assert.equal(readStatus(f.db).pauseReason, mode === 'timeout' ? null : mode);
    await f.publish();
    assert.equal(f.calls().filter(([name]) => name === 'post').length, mode === 'account_mismatch' ? 0 : 1);
  }
});

test('search imports a bounded explicit read and measure preserves ambiguous counts as unknown', async t => {
  const f = fixture(t);
  const at = new Date(Date.now() - 48 * 3_600_000);
  const draft = f.seed({}, at);
  const coordinator = createPublicationCoordinator(f.db, {
    identify: () => ACCOUNT, send: () => ({ status: 'accepted', postId: POST }),
    readPost: () => ({ authorId: ACCOUNT, postId: POST, body: BODY, publishedAt: at.toISOString() }),
  }, { now: () => at });
  assert.equal((await coordinator.publish({ draftId: draft.id, expectedVersion: draft.version }, ACTOR)).status, 'published');
  f.writeStub({ createdAt: at.toISOString(), metrics: { views: 43, likes: 0, replies: 2 } });
  const search = f.invoke(['search', '--since', '2026-01-01', 'agent safety'], [['Type READ', 'READ']]);
  assert.equal(search.status, 0, search.output);
  assert.equal(readStatus(f.db).leads[0].postId, POST);
  const scanTime = () => readStatus(f.db).scans.find(scan => scan.source === 'twitter-cli Latest agent safety').importedAt;
  const beforeRepeat = scanTime();
  const repeated = f.invoke(['search', '--since', '2026-01-01', 'agent safety'], [['Type READ', 'READ']]);
  assert.equal(repeated.status, 0, repeated.output);
  assert.ok(scanTime() > beforeRepeat);
  assert.deepEqual(f.calls().find(([name]) => name === 'search'),
    ['search', '--json', '--product', 'Latest', '--max', '10', '--since', '2026-01-01', '--', 'agent safety']);
  const observed = f.invoke(['measure', POST, '24h'], [[`Type READ ${POST}`, `READ ${POST}`]]);
  assert.equal(observed.status, 0, observed.output);
  const [sample] = readStatus(f.db).metrics;
  assert.equal(sample.publicViews, 43);
  assert.equal(sample.replies, 2);
  assert.equal(sample.impressions, null);
  assert.equal(sample.likes, null);
  assert.equal(sample.engagements, null);
  assert.match(observed.output, /P[DS]T/);
});

test('the publisher skips corrections pending fresh review', async t => {
  const f = fixture(t);
  const draft = f.seed();
  const edited = f.run('correct_draft', { draftId: draft.id, expectedVersion: draft.version, body: 'Edited edition', reason: 'Member correction' });
  assert.equal(edited.approvedVersion, null);
  await f.publish();
  assert.ok(!f.calls().some(([name]) => name === 'post'));
});

test('search pauses on auth failure and refuses imports after rebinding during a scan', async t => {
  const f = fixture(t);
  f.seed();
  f.writeStub({ expired: true });
  await assert.rejects(f.publish('scan'), { code: 'authentication_failed' });
  assert.equal(readStatus(f.db).pauseReason, 'authentication_failed');
  f.run('resume', { reason: 'fixture restored' });
  await assert.rejects(tick(f.db, {
    checkVersion() {}, identify: () => ACCOUNT,
    search() {
      f.run('set_account', { accountId: OTHER, reason: 'fixture changed' });
      return { schema_version: '1', ok: true, data: [] };
    },
  }), { code: 'account_changed' });
  assert.equal(readStatus(f.db).scans.length, 0);
});

test('a locked account stops both scan and auto ticks without another identity probe', async t => {
  const f = fixture(t);
  f.seed();
  f.writeStub({ whoamiWarning: true });
  await assert.rejects(f.publish('scan'), { code: 'account_warning' });
  assert.equal(readStatus(f.db).pauseReason, 'account_warning');
  assert.equal((await f.publish('auto')).status, 'paused');
  assert.equal((await f.publish('scan')).status, 'paused');
  assert.deepEqual(f.calls().map(([name]) => name), ['whoami']);
});

test('production editor and publisher stay offline even with a configured executable', t => {
  const f = fixture(t);
  for (const file of [script, join(script, '..', 'cmo-publisher.mjs')]) {
    const run = spawnSync(process.execPath, [file, 'whoami'], {
      env: { NORI_CMO_DB: f.db, NORI_CMO_TWITTER_BIN: '/missing', NORI_CMO_EDITOR_CHROMIUM_DIR: tmpdir() },
      timeout: 5000, encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /manual_publication_only|collection are disabled/);
  }
  assert.deepEqual(f.calls(), []);
});
