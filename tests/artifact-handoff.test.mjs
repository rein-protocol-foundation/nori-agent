import test from 'node:test';
import assert from 'node:assert/strict';
import { developmentRequirements, slackFileTransport, deliverArtifacts } from '../plugins/rein-acp/artifact-handoff.mjs';

test('only declared development deliverables, no arbitrary paths or filename collisions', () => {
  for (const artifacts of [[], ['../x.jpg'], ['.env.local'], ['X.png', 'x.PNG'], ['bad\n.jpg'], ['a/b.jpg'], Array(9).fill('a.csv')])
    assert.throws(() => developmentRequirements({ artifacts }, true), /invalid_artifacts/);
  assert.throws(() => developmentRequirements({ artifacts: ['report.pdf'] }, false), /invalid_artifacts/);
  assert.equal(developmentRequirements({ artifacts: ['中文.jpg'] }, true).artifacts[0].status, 'pending');
});

test('Slack stages bytes without bot credentials, then shares the exact IDs in the parent thread', async () => {
  let upload = 'https://files.slack.com/upload/v1/synthetic';
  const api = async (method, args) => {
    if (method === 'auth.test') return { ok: true, team_id: 'T1', user_id: 'U1' };
    if (method === 'files.getUploadURLExternal') {
      assert.deepEqual(args, { filename: 'x.png', length: 3 });
      return { ok: true, file_id: 'F1', upload_url: upload };
    }
    assert.equal(method, 'files.completeUploadExternal');
    assert.deepEqual(args, { channel_id: 'C1', thread_ts: '1.01', files: '[{"id":"F1","title":"x.png"}]' });
    return { ok: true };
  };
  const transport = slackFileTransport(api, async (url, req) => {
    assert.equal(url.origin, 'https://files.slack.com');
    assert.equal(req.body.toString(), 'abc');
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.redirect, 'error');
    return new Response('');
  }, 'T1');
  const stage = () => transport.stageFile({ name: 'x.png', buffer: Buffer.from('abc') });
  const fileId = await stage();
  await transport.shareFiles({ files: [{ fileId, name: 'x.png' }], channelId: 'C1', thread: '1.01' });
  upload = 'https://files.slack.com.invalid/upload';
  await assert.rejects(stage(), /upload_origin_invalid/);
});

test('read failures and revoked authority cannot share an artifact', async () => {
  const state = { source: { chatId: 'C1' }, ...developmentRequirements({ artifacts: ['demo.pdf'] }, true) };
  const args = { state, attempt: { reviewFile: 'assigned.md' }, check: async () => { throw Error('revoked'); } };
  for (const buffer of [undefined, Buffer.alloc(0), Buffer.from('data'), Buffer.from('%PDF-1.0')]) {
    await assert.rejects(deliverArtifacts({ ...args, readFileWithinRoot: async () => {
      if (!buffer) throw Error('private path');
      return { buffer };
    } }), !buffer ? /unreadable/ : !buffer.length ? /size_invalid/ : buffer.length === 4 ? /type_mismatch/ : /revoked/);
    assert.equal(state.artifacts[0].status, 'pending');
  }
});

test('known Slack refusal can be retried without losing the original destination', async () => {
  const state = { source: { chatId: 'C1' }, ...developmentRequirements({ artifacts: ['report.txt'] }, true) };
  let uploads = 0;
  const args = { state, attempt: { runId: 'r', reviewFile: 'assigned.md' }, thread: '1.01',
    check: async () => {}, save: async () => {}, readFileWithinRoot: async () => ({ buffer: Buffer.from('report') }),
    transport: {
      stageFile: async () => 'F' + ++uploads,
      shareFiles: async () => uploads === 1 ? { rejected: 'ratelimited' } : undefined,
      lookup: async () => ({ ts: '1.02' }),
    } };
  await deliverArtifacts(args);
  assert.equal(state.artifacts[0].rejection, 'ratelimited');
  await deliverArtifacts(args);
  assert.equal(state.artifacts[0].rejection, undefined);
  assert.deepEqual(state.artifacts[0].receipt, { channelId: 'C1', thread: '1.01', fileId: 'F2', ts: '1.02' });
  await deliverArtifacts(args);
  assert.equal(uploads, 2);
});

test('Slack completion retries definite refusals but reconciles ambiguous outcomes without sharing twice', async () => {
  for (const [response, refusal] of [
    [{ ok: false, error: 'invalid_auth' }, 'invalid_auth'],
    [{ ok: false, error: 'file_type_not_allowed' }, 'file_type_not_allowed'],
    [Object.assign(Error('slack_unreachable'), { unsent: true }), 'slack_unreachable'],
    [{ ok: false, error: 'internal_error' }], [{ ok: false, error: 'fatal_error' }],
    [{ ok: false, error: 'request_timeout' }], [{ ok: false }], [Error('response lost')],
  ]) {
    let shares = 0, stages = 0, repaired = false;
    const { shareFiles } = slackFileTransport(async () => {
      shares++;
      if (repaired) return { ok: true };
      if (response instanceof Error) throw response;
      return response;
    });
    const state = { source: { chatId: 'C1' }, ...developmentRequirements({ artifacts: ['result.txt'] }, true) };
    const args = { state, attempt: { runId: 'r', reviewFile: 'assigned.md' }, thread: '1.01',
      check: async () => {}, save: async () => {}, readFileWithinRoot: async () => ({ buffer: Buffer.from('report') }),
      transport: { stageFile: async () => 'F' + ++stages, shareFiles, lookup: async () => repaired ? { ts: '1.02' } : {} } };
    await deliverArtifacts(args);
    assert.equal(state.artifacts[0].status, refusal ? 'pending' : 'unconfirmed');
    assert.equal(state.artifacts[0].rejection, refusal);
    repaired = true;
    await deliverArtifacts(args);
    assert.equal(shares, refusal ? 2 : 1);
    assert.equal(state.artifacts[0].receipt.fileId, refusal ? 'F2' : 'F1');
  }
});
