import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import plan from './fixtures/events-pilot.json' with { type: 'json' };
import { fileURLToPath } from 'node:url';
import { checkEventsPilot } from '../scripts/check-events-pilot.mjs';
import { tallyVote } from '../plugins/rein-operations/vote-tally.ts';

function check(changes, expected) {
  const result = checkEventsPilot({ ...plan, ...changes });
  assert.equal(result.backendVerified, false);
  assert.equal(result.mayOpen, false);
  assert.equal(result.planConsistent, !expected, result.violations.join(','));
  if (expected) assert.ok(result.violations.includes(expected), expected);
}

test('calendar cadence follows Los Angeles through both clock changes and needs an explicit anchor', () => {
  check({});
  check({ anchor: '2026-10-28T17:00:00Z', opensAt: '2026-11-11T18:00:00Z',
    closesAt: '2026-11-11T18:45:00Z', proposalCutoff: '2026-11-10T18:00:00Z' });
  check({ anchor: undefined }, 'anchor');
  check({ anchor: '2026-03-11T17:00:00Z' }, 'cadence');
  check({ anchor: '2026-04-01T17:00:00Z' }, 'cadence');
  for (const opensAt of ['2026-03-18T18:00:00Z', '2026-03-18T17:00:01Z', '2026-03-19T17:00:00Z',
    '2026-02-31T18:00:00Z', '2026-03-18T17:00:00']) check({ opensAt }, 'opensAt');
  check({ closesAt: '2026-03-18T17:45:01Z' }, 'closesAt');
  check({ proposalCutoff: '2026-03-17T16:59:59Z' }, 'proposalCutoff');
});

test('both freezes precede opening and every proposed candidate predates the cutoff', () => {
  check({ directorsFrozenAt: plan.opensAt }, 'directorsFrozenAt');
  check({ candidatesFrozenAt: plan.closesAt }, 'candidatesFrozenAt');
  check({ candidatesFrozenAt: '2026-03-17T15:00:00Z' }, 'candidate_submission');
  check({ candidateSubmissionTimes: [plan.proposalCutoff] }, 'cutoff_boundary_unresolved');
  check({ candidateSubmissionTimes: [...plan.candidateSubmissionTimes, '2026-03-17T17:00:01Z'] },
    'candidate_submission');
});

test('a single candidate is valid and the frozen director count caps the pool at ten', () => {
  const times = n => Array(n).fill(plan.candidateSubmissionTimes[0]);
  check({ directorCount: 1, candidateLimit: 1, candidateSubmissionTimes: times(1) });
  check({ directorCount: 14, candidateLimit: 10, candidateSubmissionTimes: times(10) });
  check({ directorCount: 14, candidateLimit: 10, candidateSubmissionTimes: times(11) }, 'candidate_count');
  check({ candidateLimit: 10 }, 'candidateLimit');
  check({ candidateSubmissionTimes: times(4) }, 'candidate_count');
  check({ candidateSubmissionTimes: [] }, 'candidate_count');
  for (const directorCount of [null, 0, -1, 2.5, '3']) check({ directorCount }, 'directorCount');
});

test('no fallback for other rounds, missing rules, weaker privacy, or claimed authority', () => {
  for (const key of Object.keys(plan)) {
    const input = { ...plan };
    delete input[key];
    assert.equal(checkEventsPilot(input).planConsistent, false, key);
  }
  for (const scope of ['events', 'active', 'other']) check({ scope }, 'scope');
  for (const [key, value] of Object.entries({
    maxApprovalsPerVoter: 2, abstentionAllowed: false, tie: 'chair', allAbstain: 'winner',
    ballots: 'board', receipts: 'channel', beforeClose: 'counts', afterClose: 'all', others: 'all',
  })) check({ [key]: value }, key);
  check({ backendVerified: true }, 'unexpected_field');
});

test('existing approval tally agrees with the pilot for synthetic members and candidates', () => {
  const ballot = (memberId, ...approvedProposalIds) => ({ memberId, approvedProposalIds });
  const tally = (...ballots) => tallyVote({
    eligibleMemberIds: ['a', 'b', 'c'], candidateProposalIds: ['x', 'y'],
    maxApprovalsPerVoter: plan.maxApprovalsPerVoter, ballots,
  });
  const tie = tally(ballot('a', 'x'), ballot('b', 'y'));
  assert.equal(tie.outcome, 'tie');
  assert.equal(tie.winner, null);
  const abstain = tally(ballot('a'), ballot('b'), ballot('c'));
  assert.equal(abstain.winner, null);
  assert.equal(abstain.participation.abstained, 3);
  const result = tally(ballot('new', 'x'), ballot('b', 'x', 'y'), ballot('a', 'y'), ballot('a', 'x'));
  assert.equal(result.winner, 'y');
  assert.deepEqual(result.rejectedBallots.map(b => b.reason),
    ['ineligible_member', 'too_many_approvals', 'duplicate_ballot']);
});

test('CLI returns only diagnostics, even for malformed or sensitive input', () => {
  const path = fileURLToPath(new URL('../scripts/check-events-pilot.mjs', import.meta.url));
  for (const [input, status] of [[JSON.stringify(plan), 0], ['{secret', 1],
    [JSON.stringify({ ...plan, ballots: ['secret'] }), 1]]) {
    const run = spawnSync(process.execPath, [path], { input, encoding: 'utf8', timeout: 5000 });
    assert.equal(run.status, status, run.stderr);
    assert.doesNotMatch(run.stdout + run.stderr, /secret/);
    assert.equal(JSON.parse(run.stdout).mayOpen, false);
  }
});
