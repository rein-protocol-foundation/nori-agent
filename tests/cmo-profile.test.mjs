import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runAction } from '../plugins/rein-cmo/store.mjs';
import { profileStep } from '../scripts/cmo-profile.mjs';
import { review } from './cmo-review-fixture.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'profile-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'store.sqlite');
  const now = () => new Date('2026-12-17T12:00:00Z');
  const act = (action, args, actor = { id: 'host:fixture', role: 'operator' }) => runAction(path, action, args, actor, { now });
  const accountId = '12345678';
  act('set_account', { accountId, reason: 'test' });
  function approve(kind, body) {
    let draft = act('create_draft', { kind, body, sourceUrl: 'https://example.org', audience: 'readers', cta: 'visit' },
      { role: 'cmo', id: 'cmo-nori' });
    if (kind === 'original') draft = review(act, draft);
    const ref = { draftId: draft.id, expectedVersion: draft.version, body };
    act('approve_draft', { ...ref, reason: 'approved' });
    return ref;
  }
  const banner = join(dir, 'header.png');
  const bytes = Buffer.from('89504e470d0a1a0a0000000d49484452000005dc000001f4', 'hex');
  writeFileSync(banner, bytes);
  const plan = { accountId, handle: 'fixture', name: 'Example', location: '',
    website: 'https://example.org', banner, sha256: createHash('sha256').update(bytes).digest('hex'),
    bio: approve('bio', 'Test bio'), post: approve('original', 'Welcome to https://example.org') };
  plan.observed = { name: plan.name, handle: plan.handle, location: '', bio: plan.bio.body,
    website: plan.website + '/', bannerMatches: true, avatarUnchanged: true };
  const calls = [];
  const twitter = {
    checkVersion() {},
    identify: () => accountId,
    send({ body }) { calls.push(body); return { status: 'accepted', postId: '123' }; },
    tweet(id) { return { id, author: { id: accountId }, media: [], text: plan.post.body, createdAtISO: now().toISOString() }; },
  };
  return { act, calls, plan, twitter, step: (name, extra) => profileStep(path, name, { ...plan, ...extra },
    { open: url => calls.push(url), twitter, now }) };
}

test('supervised profile opens only the editor and the verified original, with no queue scan or second send', async t => {
  const { step, calls, plan } = fixture(t);
  await assert.rejects(step('publish'), { code: 'profile_required' });
  assert.equal((await step('edit')).fields.avatar, 'keep');
  await assert.rejects(step('saved', { observed: { ...plan.observed, handle: 'other' } }), { code: 'profile_mismatch' });
  await step('saved');
  await assert.rejects(step('publish', { location: 'Elsewhere' }), { code: 'profile_required' });
  await assert.rejects(step('pin'), { code: 'verified_publication_required' });
  assert.equal((await step('publish')).status, 'published');
  await assert.rejects(step('publish'), { code: 'post_unavailable' });
  await step('pin');
  await assert.rejects(step('verify', { observed: { ...plan.observed, pinId: '12' } }), { code: 'pin_mismatch' });
  assert.equal((await step('verify', { observed: { ...plan.observed, pinId: '123' } })).status, 'verified');
  await assert.rejects(step('pin'), { code: 'already_verified' });
  assert.deepEqual(calls, ['https://x.com/settings/profile', plan.post.body, 'https://x.com/fixture/status/123']);
});

test('rejects drift, stale editions, oversized names, rebound accounts and pauses before opening Chrome', async t => {
  const { step, calls, plan, act } = fixture(t);
  for (const change of [{ name: 'a'.repeat(51) }, { location: 'a'.repeat(31) }, { handle: '../wrong' },
    { website: 'http://example.org' }, { accountId: '987' }, { sha256: 'changed' },
    { post: { ...plan.post, body: 'other' } }, { bio: { ...plan.bio, expectedVersion: 2 } }]) {
    await assert.rejects(step('edit', change));
  }
  act('pause', { reason: 'test' });
  await assert.rejects(step('edit'), { code: 'account_unavailable' });
  assert.deepEqual(calls, []);
});

test('uncertain transport blocks both pin and replay', async t => {
  const { step, twitter } = fixture(t);
  twitter.send = () => { throw new Error('uncertain'); };
  await step('edit');
  await step('saved');
  assert.equal((await step('publish')).status, 'reconcile_pending');
  for (const action of ['pin', 'publish']) await assert.rejects(step(action), { code: 'publication_pending' });
});
