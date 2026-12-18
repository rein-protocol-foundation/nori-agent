#!/usr/bin/env node
// One supervised profile change on the editor desktop. Only the publication
// coordinator can send. Chrome confirmations come from the visible native UI.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { draftCopy } from '../plugins/rein-cmo/draft-copy.mjs';
import { expectedDraft, lastPublication, publicationEligibility, settings } from '../plugins/rein-cmo/editorial.mjs';
import { audit, digitalId, httpsUrl, requireValue, text, transaction, withStore } from '../plugins/rein-cmo/state.mjs';
import { createPublicationCoordinator } from '../plugins/rein-cmo/store.mjs';
import { createTwitterCli, receiptProof } from './lib/cmo-twitter-cli.mjs';

const actor = { role: 'operator', id: 'host:cmo-profile' };
const digest = data => createHash('sha256').update(data).digest('hex');

function profileFields(plan, bio) {
  const { handle, name, location, website, banner, sha256 } = plan;
  requireValue(typeof handle === 'string' && /^[A-Za-z0-9_]{1,15}$/.test(handle)
    && [...text(name, 'name')].length <= 50 && typeof location === 'string' && [...location].length <= 30
    && !/[\p{Cc}]/u.test(name + location + website) && !/\s/u.test(website), 'invalid_profile');
  httpsUrl(website, 'website');
  requireValue(isAbsolute(banner) && lstatSync(banner).isFile() && lstatSync(banner).size <= 5 * 1024 * 1024, 'invalid_banner');
  const png = readFileSync(banner);
  requireValue(digest(png) === sha256 && png.length >= 24 && png.toString('hex', 0, 8) === '89504e470d0a1a0a'
    && png.readUInt32BE(16) === 1500 && png.readUInt32BE(20) === 500, 'invalid_banner');
  return { handle, name, bio, location, website, banner, sha256, avatar: 'keep' };
}

function openChrome(url) {
  const dir = join(homedir(), '.config/google-chrome');
  requireValue(userInfo().username === 'nori-cmo-editor' && process.env.DISPLAY === ':71'
    && process.env.XAUTHORITY === '/run/nori-cmo-graphical/Xauthority'
    && readlinkSync(join(dir, 'SingletonLock')).startsWith(hostname() + '-'), 'editor_session_required');
  execFileSync('/usr/bin/google-chrome', ['--user-data-dir=' + dir, '--profile-directory=Default', url],
    { stdio: 'ignore', timeout: 10000 });
}

export async function profileStep(path, step, plan, { open = openChrome, twitter, now = () => new Date() } = {}) {
  const accountId = digitalId(plan.accountId, 'accountId');
  const request = { draftId: plan.post.draftId, expectedVersion: plan.post.expectedVersion, expectedAccountId: accountId };
  const fields = profileFields(plan, plan.bio.body);
  const key = digest(JSON.stringify([accountId, fields, plan.bio.draftId, plan.bio.expectedVersion, request, plan.post.body]));
  const ready = withStore(path, false, db => transaction(db, true, () => {
    const at = now().toISOString();
    const binding = settings(db);
    requireValue(binding.accountId === accountId && !binding.pauseReason, 'account_unavailable');
    const bio = expectedDraft(db, plan.bio);
    const post = expectedDraft(db, request);
    requireValue(bio.kind === 'bio' && bio.body === fields.bio && publicationEligibility(db, bio, at) === 'profile_copy'
      && post.kind === 'original' && post.body === plan.post.body && post.version === post.approvedVersion && !post.image,
    'edition_mismatch');
    draftCopy({ kind: 'bio', body: bio.body });
    draftCopy({ kind: 'original', body: post.body });
    requireValue(!db.prepare("SELECT 1 FROM publications WHERE state='reconcile_pending'").get(), 'publication_pending');
    const seen = action => db.prepare('SELECT 1 FROM audit WHERE actor=? AND action=? AND target=? AND version=? AND reason=?')
      .get(actor.id, action, post.id, post.version, key);
    const record = action => audit(db, action, actor.id, at, key, post.id, post.version);
    function checkObserved() {
      const observed = plan.observed;
      requireValue(observed?.handle === fields.handle && observed.name === fields.name
        && observed.location === fields.location && observed.bio === fields.bio
        && httpsUrl(observed.website, 'website') === httpsUrl(fields.website, 'website')
        && observed.bannerMatches === true && observed.avatarUnchanged === true, 'profile_mismatch');
    }
    if (step === 'pin' || step === 'verify') {
      const receipt = lastPublication(db, post.id);
      requireValue(receipt?.state === 'published' && receipt.version === post.version && receipt.accountId === accountId
        && seen('profile_saved'), 'verified_publication_required');
      const postId = digitalId(receipt.postId, 'postId');
      if (step === 'verify') {
        checkObserved();
        requireValue(seen('profile_pin_open') && plan.observed.pinId === postId,
          'pin_mismatch');
        record('profile_verified');
        return { status: 'verified', postId };
      }
      requireValue(!seen('profile_verified'), 'already_verified');
      record('profile_pin_open');
      return { status: 'pin_in_chrome', url: 'https://x.com/' + fields.handle + '/status/' + postId, postId };
    }
    requireValue(publicationEligibility(db, post, at) === 'ready_to_publish', 'post_unavailable');
    if (step === 'edit') {
      requireValue(!seen('profile_saved'), 'already_saved');
      record('profile_edit_open');
      return { status: 'edit_in_chrome', url: 'https://x.com/settings/profile', fields };
    }
    if (step === 'saved') {
      checkObserved();
      requireValue(seen('profile_edit_open'), 'profile_mismatch');
      record('profile_saved');
      return { status: 'saved' };
    }
    requireValue(step === 'publish' && seen('profile_saved'), 'profile_required');
    return null;
  }));
  if (ready) {
    if (ready.url) open(ready.url);
    return ready;
  }
  await twitter.checkVersion();
  return createPublicationCoordinator(path, {
    identify: () => twitter.identify(),
    send: intent => twitter.send(intent),
    readPost: async (id, draft) => receiptProof(await twitter.tweet(id), draft.body),
  }, { now }).publish(request, actor);
}

if (import.meta.main) {
  let twitter;
  try {
    const step = process.argv[2];
    const path = process.env.NORI_CMO_DB;
    requireValue(path && isAbsolute(path) && userInfo().username === 'nori-cmo-editor', 'editor_session_required');
    const plan = JSON.parse(readFileSync(0, 'utf8'));
    if (step === 'publish') {
      const executable = process.env.NORI_CMO_TWITTER_BIN;
      requireValue(executable && isAbsolute(executable), 'invalid_configuration');
      twitter = createTwitterCli({ executable, browserDir: join(homedir(), '.config/google-chrome'), profile: 'Default' });
    }
    console.log(JSON.stringify(await profileStep(path, step, plan, { twitter })));
  } catch (error) {
    console.error(error.code ?? 'profile_failed');
    process.exitCode = 1;
  } finally {
    twitter?.close();
  }
}
