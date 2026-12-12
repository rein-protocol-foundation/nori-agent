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
  text: fixture.tweetBody ?? fixture.body, isRetweet: false, media: [], urls: fixture.urls ?? [],
  createdAtISO: fixture.createdAt ?? new Date().toISOString().replace(/\\.\\d+Z$/, 'Z'),
  metrics: fixture.metrics ?? {}, inReplyToStatusId: fixture.parentId,
};
if (command === '--version') console.log('twitter, version 0.9.0');
else if (command === 'whoami') {
  const index = prior.filter(args => args[0] === 'whoami').length;
  if (fixture.whoamiWarning) fail('api_error', 'The account is temporarily locked. synthetic-private-provider-detail');
  else wrap({ user: { id: fixture.identities?.[index] ?? fixture.account, unrelated: 'synthetic-private-provider-detail' } });
} else if (command === 'post') {
  if (fixture.postMode === 'timeout') await new Promise(resolve => setTimeout(resolve, 20_000));
  else if (fixture.postMode === 'rate_limited') fail('api_error', 'Rate limit exceeded. synthetic-private-provider-detail');
  else wrap({ action: 'post', success: true, id: fixture.postId });
} else if (command === 'tweet') wrap([tweet]);
else if (command === 'search') wrap([tweet]);
else throw new Error('Unexpected command');
console.error('synthetic-private-provider-detail');
`, { mode: 0o700 });

  const run = (action, args, at) => runAction(db, action, args, ACTOR, at ? { now: () => new Date(at) } : undefined);
  function seed(edition = {}, at) {
    run('set_account', { accountId: ACCOUNT, reason: 'Synthetic account' }, at);
    run('approve_source', { sourceUrl: SOURCE, reason: 'Synthetic public source' }, at);
    if (edition.kind === 'trend_reply') {
      run('import_posts', { accountId: ACCOUNT, source: 'Synthetic search', envelope: {
        schema_version: '1', ok: true, data: [{ id: PARENT, author: { id: OTHER }, text: 'Synthetic lead' }],
      } }, at);
      run('review_lead', { accountId: ACCOUNT, postId: PARENT, projectUrl: SOURCE, projectEvidence: 'Synthetic fit' }, at);
    }
    const draft = run('create_draft', { kind: 'original', body: BODY, sourceUrl: SOURCE,
      audience: 'Developers', cta: 'Read the project notes', ...edition }, at);
    runAction(db, 'confirm_platform', { draftId: draft.id, expectedVersion: draft.version, platform: 'x' },
      { role: 'supervisor', id: 'fixture-owner', senderIsOwner: true }, at ? { now: () => new Date(at) } : {});
    return run('approve_draft', { draftId: draft.id, expectedVersion: draft.version, reason: 'Synthetic review' }, at);
  }
  function invoke(args, replies, { tty = true, timeoutMs } = {}) {
    const env = { ...process.env, TWITTER_AUTH_TOKEN: 'synthetic-cookie-do-not-pass',
      TWITTER_COOKIE_STRING: 'synthetic-cookie-do-not-pass', TWITTER_PROXY: 'synthetic-proxy-do-not-pass',
      TWITTER_ALLOW_UNSIGNED: '1', UNRELATED_SECRET: 'synthetic-secret-do-not-pass' };
    const entry = timeoutMs ? ['--input-type=module', '--eval',
      `import { main } from ${JSON.stringify(pathToFileURL(script).href)}; await main({timeoutMs: ${timeoutMs}});`, '--']
      : [script];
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

function publishPrompts(...extra) {
  return [['Type CHECK', 'CHECK'], [`Type PUBLISH 1 ${ACCOUNT}`, `PUBLISH 1 ${ACCOUNT}`], ...extra];
}

test('editor terminal refuses piped input before starting any twitter process', t => {
  const f = fixture(t);
  const draft = f.seed();
  const result = f.invoke(['publish', draft.id, '1'], [], { tty: false });
  assert.equal(result.status, 1);
  assert.match(result.output, /interactive_terminal_required/);
  assert.deepEqual(f.calls(), []);
});

test('the editor can cancel after reviewing the full text and version', t => {
  const f = fixture(t);
  const draft = f.seed();
  const result = f.invoke(['publish', draft.id, '1'], [
    ['Type CHECK', 'CHECK'], [`Type PUBLISH 1 ${ACCOUNT}`, 'cancel'],
  ]);
  assert.equal(result.status, 130);
  assert.match(result.output, /Version 1/);
  assert.match(result.output, /--synthetic draft\r?\nEvidence https:\/\/example.org\/project/);
  assert.deepEqual(f.calls(), [['whoami', '--json']]);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication, null);
});

test('a changed decimal identity after confirmation pauses without sending', t => {
  const f = fixture(t);
  const draft = f.seed();
  f.writeStub({ identities: [ACCOUNT, OTHER] });
  const result = f.invoke(['publish', draft.id, '1'], publishPrompts());
  assert.equal(result.status, 1);
  assert.match(result.output, /account_mismatch/);
  assert.equal(readStatus(f.db).paused, true);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication, null);
  assert.deepEqual(f.calls().map(([name]) => name), ['whoami', 'whoami']);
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

test('a rate-limited send is entered once, remains unresolved, and pauses new publication', t => {
  const f = fixture(t);
  const first = f.seed();
  const second = f.seed({ body: 'Second synthetic draft' });
  f.writeStub({ postMode: 'rate_limited' });
  const result = f.invoke(['publish', first.id, '1'], publishPrompts());
  assert.equal(result.status, 1);
  assert.match(result.output, /rate_limited/);
  assert.equal(readStatus(f.db).pauseReason, 'rate_limited');
  assert.equal(f.run('get_draft', { draftId: first.id }).publication.state, 'reconcile_pending');
  assert.match(f.invoke(['publish', second.id, '1'], []).output, /paused/);
  assert.equal(f.calls().filter(([name]) => name === 'post').length, 1);
  assert.equal(f.calls().filter(([name]) => name === 'tweet').length, 0);
});

test('a timed-out post is reconciled through a later explicit read with no second send', t => {
  const f = fixture(t);
  const draft = f.seed();
  f.writeStub({ postMode: 'timeout' });
  const result = f.invoke(['publish', draft.id, '1'], publishPrompts(), { timeoutMs: 1_200 });
  assert.match(result.output, /twitter_timeout/);
  const { publication } = f.run('get_draft', { draftId: draft.id });
  assert.equal(publication.state, 'reconcile_pending');
  assert.equal(publication.postId, null);
  assert.match(f.invoke(['publish', draft.id, '1'], []).output, /reconcile_pending/);
  const recovered = f.invoke(['readback', publication.id, `https://x.com/synthetic/status/${POST}`],
    [[`Type READ ${POST}`, `READ ${POST}`]]);
  assert.equal(recovered.status, 0, recovered.output);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication.postId, POST);
  assert.equal(f.calls().filter(([name]) => name === 'post').length, 1);
});

test('wrong-text readback stays pending and an exact t.co expansion verifies the original', t => {
  const f = fixture(t);
  const draft = f.seed();
  f.writeStub({ tweetBody: 'wrong body' });
  const result = f.invoke(['publish', draft.id, '1'], publishPrompts([`Type READ ${POST}`, `READ ${POST}`]));
  assert.equal(result.status, 1);
  assert.match(result.output, /receipt_mismatch/);
  const { publication } = f.run('get_draft', { draftId: draft.id });
  assert.equal(publication.state, 'reconcile_pending');
  assert.equal(publication.postId, POST);
  f.writeStub({ tweetId: OTHER });
  const wrongPost = f.invoke(['readback', publication.id], [[`Type READ ${POST}`, `READ ${POST}`]]);
  assert.equal(wrongPost.status, 1);
  assert.match(wrongPost.output, /receipt_mismatch/);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication.state, 'reconcile_pending');
  f.writeStub({ tweetBody: BODY.replace(SOURCE, 'https://t.co/Synthetic'), urls: [SOURCE] });
  const verified = f.invoke(['readback', publication.id], [[`Type READ ${POST}`, `READ ${POST}`]]);
  assert.equal(verified.status, 0, verified.output);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication.state, 'published');
  assert.deepEqual(f.calls().filter(([name]) => name === 'post'), [['post', '--json', '--', BODY]]);
  assert.deepEqual(f.calls().find(([name]) => name === 'tweet'), ['tweet', '--json', '--max', '1', '--', POST]);
});

test('editor can defer readback with the post ID saved and no second network read', t => {
  const f = fixture(t);
  const draft = f.seed();
  const first = f.invoke(['publish', draft.id, '1'], publishPrompts([`Type READ ${POST}`, 'cancel']));
  assert.equal(first.status, 0, first.output);
  assert.match(first.output, /Readback deferred/);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication.postId, POST);
  assert.deepEqual(f.calls().map(([name]) => name), ['whoami', 'whoami', 'post']);
});

test('manual reply verification binds the parent and never issues a write through twitter', t => {
  const f = fixture(t);
  const draft = f.seed({ kind: 'trend_reply', accountId: ACCOUNT, parentPostId: PARENT });
  const args = ['manual-receipt', draft.id, '1', `https://x.com/synthetic/status/${POST}`];
  f.writeStub({ parentId: '501' });
  const wrong = f.invoke(args, [[`Type READ ${POST}`, `READ ${POST}`]]);
  assert.equal(wrong.status, 1);
  assert.match(wrong.output, /receipt_mismatch/);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication, null);
  f.writeStub({ parentId: PARENT });
  const verified = f.invoke(args, [[`Type READ ${POST}`, `READ ${POST}`]]);
  assert.equal(verified.status, 0, verified.output);
  assert.equal(f.run('get_draft', { draftId: draft.id }).publication.verification, 'manual');
  assert.deepEqual(f.calls().map(([name]) => name), ['whoami', 'tweet', 'whoami', 'tweet']);
});

test('search imports a bounded explicit read and measure preserves ambiguous counts as unknown', async t => {
  const f = fixture(t);
  const at = new Date(Date.now() - 48 * 3_600_000);
  const draft = f.seed({}, at);
  const coordinator = createPublicationCoordinator(f.db, {
    identify: () => ACCOUNT, publishOriginal: () => ({ status: 'accepted', postId: POST }),
    readPost: () => ({ authorId: ACCOUNT, postId: POST, body: BODY, publishedAt: at.toISOString() }),
  }, { now: () => at });
  assert.equal((await coordinator.publish({ draftId: draft.id, expectedVersion: 1 }, ACTOR)).status, 'published');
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

test('the editor terminal cannot publish an updated edition with stale owner confirmation', t => {
  const f = fixture(t);
  const draft = f.seed();
  const edited = f.run('correct_draft', { draftId: draft.id, expectedVersion: 1, body: 'Edited edition', reason: 'Member correction' });
  assert.equal(edited.ownerConfirmationRequired, true);
  const result = f.invoke(['publish', draft.id, '2'], []);
  assert.match(result.output, /platform_confirmation_required/);
  assert.deepEqual(f.calls(), []);
});
