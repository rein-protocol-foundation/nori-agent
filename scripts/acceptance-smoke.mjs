import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { acceptanceRoot, verifyAcceptance } from './acceptance-dependency.mjs';

// Synthetic CLI acceptance only. Never authenticates or touches a live product.
verifyAcceptance();
const wrapper = resolve(acceptanceRoot, 'scripts/acceptance.mjs');
const invoke = args => spawnSync(process.execPath, [wrapper, ...args], { cwd: acceptanceRoot, encoding: 'utf8', timeout: 90_000 });
const started = invoke(['init', 'local-cli-smoke-' + Date.now()]);
assert.equal(started.status, 0, started.stderr);
const round = JSON.parse(started.stdout).roundDir;
const plan = [
  { id: 'cli-draft', title: 'An operator receives a structured CLI acceptance draft', category: 'Local reports', verifier: 'program', method: 'Request a CLI draft from the repository Acceptance entry point', expected: 'The draft names the CLI surface, a plan and no executed cases', requiredEvidence: ['text'] },
  { id: 'local-default', title: 'The local entry point refuses an upload request', category: 'Privacy', verifier: 'program', method: 'Request publishing through the local entry point with a synthetic token in its process environment', expected: 'The entry point refuses the command without invoking a publishing command', requiredEvidence: ['text'] }
];
const result = { title: 'Synthetic local Acceptance CLI rehearsal', scenario: 'coding', surfaces: ['cli'], createdAt: new Date().toISOString(), plan, cases: [], summary: { total: 2, passed: 0, failed: 0, blocked: 2, verdict: 'partial', conclusion: 'Awaiting synthetic CLI observations.' } };
const save = () => writeFileSync(join(round, 'result.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
save();
const draft = invoke(['schema', '--example']);
assert.equal(draft.status, 0, draft.stderr);
const payload = JSON.parse(draft.stdout);
assert.equal(payload.surface, 'cli');
assert.ok(payload.plan.length > 0);
assert.deepEqual(payload.cases, []);
writeFileSync(join(round, 'assets/cli-draft.json'), JSON.stringify({ synthetic: true, capturedAt: new Date().toISOString(), command: ['node', 'scripts/acceptance.mjs', 'schema', '--example'], exitCode: draft.status, output: payload }, null, 2), { mode: 0o600 });
result.cases.push({ id: 'cli-draft', name: plan[0].title, category: plan[0].category, surface: 'cli', status: 'pass', observation: 'The repository command returned a CLI plan with no claimed executed cases.', evidence: [{ path: 'assets/cli-draft.json', description: 'Actual draft command output, timestamp and exit code from the synthetic local rehearsal.' }] });
save();
const refused = spawnSync(process.execPath, [wrapper, 'publish', dirname(round)], { cwd: acceptanceRoot, encoding: 'utf8', env: { ...process.env, LOBEHUB_API_KEY: 'synthetic-not-a-credential' } });
assert.equal(refused.status, 1);
assert.match(refused.stderr, /Publishing\/login are not automatic commands/);
writeFileSync(join(round, 'assets/publish-refusal.txt'), JSON.stringify({ synthetic: true, capturedAt: new Date().toISOString(), command: ['node', 'scripts/acceptance.mjs', 'publish', '<private-acceptance-dir>'], exitCode: refused.status, stderr: refused.stderr }, null, 2), { mode: 0o600 });
result.cases.push({ id: 'local-default', name: plan[1].title, category: plan[1].category, surface: 'cli', status: 'pass', observation: 'The local entry point refused publishing while a synthetic authentication variable was present.', evidence: [{ path: 'assets/publish-refusal.txt', description: 'Actual rejected publishing request and exit code; the supplied token was synthetic and is omitted.' }] });
result.summary = { total: 2, passed: 2, failed: 0, blocked: 0, verdict: 'pass', conclusion: 'The synthetic operator received the CLI draft and the local entry point refused publishing. This proves local integration only; no live Nori or OCI acceptance was executed.' };
save();
writeFileSync(join(round, 'proposal.md'), 'Review the local CLI draft and the publishing refusal. These are synthetic operator outcomes, with no production account or service involved.\n', { mode: 0o600 });
writeFileSync(join(round, 'report.md'), 'Executed locally using the pinned CLI. Self-reviewed by the implementation owner; no independent checker was available for this bounded integration smoke. No browser or resource guard was started. No OCI or live Nori behavior was exercised.\n', { mode: 0o600 });
const rendered = invoke(['render', round, '--requirement', 'Operators can prepare and review acceptance evidence locally without automatic publishing.']);
assert.equal(rendered.status, 0, rendered.stdout + rendered.stderr);
const output = JSON.parse(rendered.stdout);
assert.equal(output.mode, 'local');
assert.equal(output.publicationStatus, 'complete');
assert.equal(output.cases, 2);
assert.equal(output.evidence, 2);
assert.deepEqual(output.missingEvidence, []);
assert.deepEqual(output.failedEvidence, []);
assert.ok(readFileSync(output.reportPath, 'utf8').includes('Synthetic local Acceptance CLI rehearsal'));
const feedback = invoke(['feedback', dirname(round)]);
assert.equal(feedback.status, 0, feedback.stdout + feedback.stderr);
const view = invoke(['view', dirname(round)]);
assert.equal(view.status, 0, view.stdout + view.stderr);
const bundle = JSON.parse(view.stdout);
const syntheticReview = join(dirname(round), 'synthetic-review-download.json');
writeFileSync(syntheticReview, JSON.stringify({ format: 1, acceptanceId: output.acceptanceId, events: [{
  id: randomUUID(), kind: 'checks', action: 'reject', roundIndex: 1,
  createdAt: new Date().toISOString(), comment: 'Synthetic feedback import rehearsal; no human decision is represented.',
  targets: [{ checkItemId: 'cli-draft', resultId: bundle.checks.find(check => check.id === 'cli-draft').timeline.at(-1).resultId }]
}] }, null, 2), { mode: 0o600 });
const imported = invoke(['feedback', dirname(round), '--reviews', syntheticReview]);
assert.equal(imported.status, 0, imported.stdout + imported.stderr);
const savedFeedback = JSON.parse(imported.stdout);
assert.ok(savedFeedback.entries.some(entry => entry.comment?.includes('Synthetic feedback')));
const persisted = invoke(['feedback', dirname(round)]);
assert.equal(persisted.status, 0, persisted.stdout + persisted.stderr);
assert.deepEqual(JSON.parse(persisted.stdout).entries, savedFeedback.entries);
const rerendered = invoke(['render', round]);
assert.equal(rerendered.status, 0, rerendered.stdout + rerendered.stderr);
const incompleteInit = invoke(['init', 'local-cli-incomplete-' + Date.now()]);
assert.equal(incompleteInit.status, 0, incompleteInit.stderr);
const incompleteRound = JSON.parse(incompleteInit.stdout).roundDir;
writeFileSync(join(incompleteRound, 'result.json'), JSON.stringify({ title: 'Synthetic incomplete draft', scenario: 'coding', surfaces: ['cli'], plan: [plan[0]], cases: [] }), { mode: 0o600 });
const incomplete = invoke(['render', incompleteRound, '--requirement', 'Retain an honest local report when a requested outcome has not been executed.']);
assert.equal(incomplete.status, 1, incomplete.stdout + incomplete.stderr);
const incompleteOutput = JSON.parse(incomplete.stdout);
assert.equal(incompleteOutput.mode, 'local');
assert.ok(incompleteOutput.reportUrl.startsWith('file:'));
assert.ok(incompleteOutput.unexecuted.length > 0 || incompleteOutput.missingEvidence.length > 0);
assert.ok(readFileSync(incompleteOutput.reportPath, 'utf8').includes('Synthetic incomplete draft'));
assert.ok(readFileSync(join(incompleteRound, 'nori-seal.json'), 'utf8').includes('result.json'));
console.log(JSON.stringify({ status: 'pass', scope: 'synthetic local CLI only', reportUrl: output.reportUrl, cases: output.cases, evidence: output.evidence, coverage: '2/2 text requirements rendered', feedback: 'synthetic reject imported and retained across fresh processes; no human acceptance claimed', restartRead: 'view and rerender passed in fresh processes', incompleteRender: 'nonzero exit retained actual local report, coverage diagnostics and immutable input seal', cloudPublication: 'not executed' }, null, 2));
