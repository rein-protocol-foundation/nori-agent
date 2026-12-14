import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { renderImage, stageImages } from '../plugins/rein-cmo/images.mjs';
import { withStore } from '../plugins/rein-cmo/state.mjs';
import { runAction } from '../plugins/rein-cmo/store.mjs';

const image = { mimeType: 'image/jpeg', buffer: Buffer.from('ffd8ff00ffd9', 'hex') };
const brief = { prompt: 'A paper crane', references: ['https://example.invalid/ref.png'] };
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'cmo-image-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, 'private');
}

test('generation uses only the native provider, privately reviews pixels and refuses rejection', async t => {
  const store = fixture(t);
  writeFileSync(store, JSON.stringify({ providers: [{ id: 'google', key: 'synthetic' }] }), { mode: 0o600 });
  let verdict = 'REJECT';
  const deps = {
    generateImage: async req => {
      assert.equal(req.modelOverride, 'google/gemini-3.1-flash-image');
      assert.equal(req.autoProviderFallback, false);
      assert.deepEqual(req.inputImages, []);
      return { images: [image] };
    },
    fetch: async (url, options) => {
      assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com');
      assert.equal(options.redirect, 'error');
      assert.equal(JSON.parse(options.body).contents[0].parts.at(-1).inlineData.data, image.buffer.toString('base64'));
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: verdict }] } }] });
    },
  };
  await assert.rejects(renderImage(store, brief, undefined, deps), { code: 'image_review_failed' });
  verdict = 'PASS';
  assert.deepEqual(await renderImage(store, brief, undefined, deps), image);
});

test('reviewed image survives reopening, is versioned, and cannot be attached across workers or sent as text only', async t => {
  const db = fixture(t);
  const worker = { role: 'cmo', id: 'cmo-run:fixture' };
  const run = (action, args, actor = { role: 'operator', id: 'operator' }) => runAction(db, action, args, actor);
  run('set_account', { accountId: '1234', reason: 'fixture' });
  run('start_run', { runId: 'fixture', job: 'delegation', deliverable: 'x_draft', draftCount: 1 });
  const { id } = run('create_draft', { kind: 'original', body: 'Original', sourceUrl: 'https://example.invalid/',
    audience: 'developers', cta: 'read', imageBrief: brief }, worker);
  const ref = { draftId: id, expectedVersion: 1 };
  const attach = actor => run('attach_reviewed_image', ref, { ...actor, reviewedImage: image });
  assert.throws(() => attach({ ...worker, id: 'cmo-run:other' }), { code: 'stale_image' });
  assert.equal(attach(worker).version, 2);
  assert.throws(() => attach(worker), { code: 'version_conflict' });
  const { drafts } = run('delegation_result', { runId: 'fixture' });
  assert.equal(drafts[0].image.sha256.length, 64);
  const media = { async saveMediaBuffer(buffer, mime, folder, limit, filename) {
    assert.deepEqual(buffer, image.buffer);
    assert.equal(mime, image.mimeType);
    assert.equal(folder, 'outbound');
    return { path: filename };
  } };
  assert.deepEqual(await stageImages(db, drafts, media), ['draft-1.jpg']);
  const edition = { draftId: id, expectedVersion: 2, reason: 'reviewed' };
  assert.equal(run('approve_draft', edition).status, 'manual_publish');
  const changed = run('correct_draft', { ...edition, body: 'Changed' });
  assert.equal(changed.approvedVersion, null);
  assert.deepEqual(changed.image, drafts[0].image);
  const cleared = run('correct_draft', { ...edition, expectedVersion: 3, body: 'Plain', imageBrief: null });
  assert.equal(cleared.image, undefined);
  assert.equal(run('draft_history', ref).versions[2].image.sha256, changed.image.sha256);
  assert.deepEqual(await stageImages(db, run('delegation_result', { runId: 'fixture' }).drafts, media), []);
  withStore(db, false, connection => connection.exec("UPDATE draft_images SET bytes=x'ff' WHERE version=2"));
  await assert.rejects(stageImages(db, drafts, media), { code: 'draft_image_mismatch' });
});
