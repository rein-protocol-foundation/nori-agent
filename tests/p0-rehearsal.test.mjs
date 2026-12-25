// Synthetic proposal recovery and preparation segments. The activity simulator accepts
// invented inputs only. No live adapter links it to a decision or settles an expense.
// Run: node --test tests/p0-rehearsal.test.mjs

import { execFileSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { createProposalStore, openProposalCore } from '../plugins/rein-operations/proposal-store.ts';
import { activityRehearsalTool } from '../plugins/rein-operations/activity-rehearsal.ts';
import { createProposalCore, createState } from '../plugins/rein-operations/proposals.ts';
import { createRound, castBallot, tallyProposal, tallyRound } from '../plugins/rein-operations/governance.ts';
import { resolveTrustedRequester } from '../plugins/rein-operations/request-context.ts';

// Synthetic identity links only. This bypasses the Slack and backend adapters.
const PLATFORM = 'rehearsal-chat';
const CHANNEL = 'rehearsal-ops-channel';

const T = {
  records: '2026-09-24T08:00:00Z',
  draft: '2026-09-24T09:00:00Z',
  confirm: '2026-09-24T09:30:00Z',
  submit: '2026-09-24T10:00:00Z',
  roundOpens: '2026-09-25T00:00:00Z',
  roundCloses: '2026-09-28T00:00:00Z',
};

const ZERO_BUDGET_FIELDS = {
  title: 'Campus paper discussion: interpretability',
  eventType: 'paper_discussion',
  purpose: 'Read and discuss one interpretability paper together',
  audience: 'Students and local members',
  format: 'in_person',
  location: { venue: 'University library room 204', venueConfirmed: true },
  schedule: { startAt: '2026-10-20T18:00:00Z', timeZone: 'America/Los_Angeles', durationMinutes: 90 },
  capacity: { expectedAttendance: 15, registration: 'open_chat' },
  program: { agenda: ['welcome', 'paper walkthrough', 'discussion'] },
  risks: { notes: 'No photography without participant consent' },
  fees: { charged: false },
  budget: {
    requestedAmountMinor: 0,
    reimbursementExpected: false,
    hiddenCostsConfirmed: true,
    contractualCommitments: false,
  },
};

const FUNDED_FIELDS = {
  title: 'Hands-on agent safety workshop',
  eventType: 'workshop',
  purpose: 'Practical workshop on evaluating small agent systems',
  audience: 'Contributors and local students',
  format: 'in_person',
  location: { venue: 'Community center room B', venueConfirmed: true },
  schedule: { startAt: '2026-11-07T17:00:00Z', timeZone: 'America/Los_Angeles', durationMinutes: 180 },
  capacity: { expectedAttendance: 25, registration: 'open_chat' },
  program: { agenda: ['setup', 'guided exercise', 'group review'] },
  risks: { notes: 'Two facilitators required; no participant photos without consent' },
  fees: { charged: false },
  budget: {
    requestedAmountMinor: 18000,
    currency: 'USD',
    items: [
      { label: 'venue', amountMinor: 8000 },
      { label: 'printed materials', amountMinor: 6000 },
      { label: 'refreshments', amountMinor: 4000 },
    ],
    assumptions: 'Community-center quote plus local print-shop pricing',
    reimbursementExpected: false,
    contractualCommitments: false,
    hiddenCostsConfirmed: true,
  },
};

// Stop after the commit, before returning its result to the caller. A fresh store
// must recover the assessment receipt even if the caller still holds revision one.
function recoverAssessment(directory, core, draft, account) {
  const path = join(directory, 'ledger.json');
  const state = core.snapshot();
  assert.equal(state.proposals[draft.proposalId].confirmedVersion, draft.version);
  createProposalStore({ path }).save(state, { expectedRevision: 0, at: T.confirm });
  const request = {
    actor: account.accountId, action: 'submit_for_assessment', at: T.submit,
    expectedRevision: 1, idempotencyKey: 'submit-' + draft.proposalId,
  };
  const worker = fileURLToPath(new URL('./fixtures/submit-assessment.mjs', import.meta.url));
  const input = JSON.stringify({ path, request, proposalId: draft.proposalId, account });
  execFileSync(process.execPath, [worker, input], { timeout: 10000 });

  const store = createProposalStore({ path });
  const before = store.snapshot();
  assert.equal(before.revision, 2);
  const retry = store.transact({ ...request, run: () => assert.fail('duplicate assessment') });
  assert.equal(retry.replayed, true);
  assert.equal(retry.revision, 2);
  assert.deepEqual(store.snapshot(), before);
  const saved = before.state.proposals[draft.proposalId];
  assert.deepEqual(saved.confirmations, state.proposals[draft.proposalId].confirmations);
  assert.deepEqual(saved.fields, draft.proposal.fields);
  assert.equal(saved.id, retry.result.proposal.id);
  assert.equal(saved.state, retry.result.proposal.state);
  assert.equal(before.state.audit.filter(entry =>
    entry.action === request.action && entry.subject === draft.proposalId).length, 1);
  return { proposals: openProposalCore(before.state), submitted: retry.result };
}

// Feed only synthetic identifiers and schedule into a separate preparation timeline.
// An allocation alone cannot approve provisioning for the funded workshop.
async function rehearsePreparation(proposal, at, approved) {
  const activity = proposal.id.toLowerCase();
  const { startAt, timeZone } = proposal.fields.schedule;
  const provision = { action: 'provision', at, outcome: 'ok' };
  const { details } = await activityRehearsalTool.execute(activity, {
    activity, lead: proposal.leadMemberId.toLowerCase(), startsAt: startAt, timeZone,
    quiet: { start: 22, end: 8 }, tasks: [{ id: 'venue', hoursBefore: 24 }],
    steps: [
      ...(approved ? [{ action: 'approve', at }] : []),
      { ...provision, outcome: 'timeout_after_create' }, provision, provision,
      { action: 'tick', at: startAt },
    ],
  });
  assert.equal(details.simulationOnly, true);
  assert.deepEqual(details.trace.map(step => step.result), approved
    ? ['approved', 'uncertain', 'recovered', 'already_linked', 'expired']
    : ['approval_required', 'approval_required', 'approval_required', 'approval_required']);
  assert.deepEqual(details.createKeys, approved ? ['activity:' + activity] : []);
  assert.equal(details.state.workspace, approved ? 'synthetic:activity:' + activity : null);
  assert.equal(details.state.finance, 'unchanged');
  assert.deepEqual(details.reminders, []);
}

test('a recovered zero-budget decision permits one simulated space after a timeout', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'rein-p0-zero-budget-'));
  try {
    // ---- proposals core: authoritative records and verified identity links
    let proposals = createProposalCore(createState());
    proposals.recordMember({
      memberId: 'M-101',
      displayName: 'Maya',
      roles: [{ role: 'contributor', status: 'active' }],
      recordedBy: 'registrar-1',
      at: T.records,
    });
    proposals.recordMember({
      memberId: 'M-102',
      displayName: 'Lin',
      roles: [],
      recordedBy: 'registrar-1',
      at: T.records,
    });
    proposals.linkIdentity({
      platform: PLATFORM,
      accountId: 'chat-maya',
      memberId: 'M-101',
      verifiedBy: 'registrar-1',
      verifiedAt: T.records,
    });
    proposals.linkIdentity({
      platform: PLATFORM,
      accountId: 'chat-lin',
      memberId: 'M-102',
      verifiedBy: 'registrar-1',
      verifiedAt: T.records,
    });

    // ---- request-context: the actor comes from the host-supplied channel, not a tool argument
    const context = { messageChannel: PLATFORM, requesterSenderId: 'chat-maya', nativeChannelId: CHANNEL };
    const scope = {
      platform: PLATFORM,
      allowedNativeChannelIds: [CHANNEL],
      proposalState: proposals.state,
      at: T.draft,
    };
    assert.throws(
      () => resolveTrustedRequester(context, { ...scope, allowedNativeChannelIds: [] }),
      error => error.code === 'platform_scope_not_configured',
      'an unconfigured platform scope must fail closed',
    );
    const maya = resolveTrustedRequester(context, scope);
    assert.equal(maya.accountId, 'chat-maya');
    assert.equal(maya.memberId, 'M-101');
    assert.equal(maya.contributorEligible, true);

    const lin = resolveTrustedRequester({ ...context, requesterSenderId: 'chat-lin' }, scope);
    assert.equal(lin.memberId, 'M-102');
    assert.equal(lin.contributorEligible, false);
    assert.equal(lin.contributorReason, 'no_active_contributor_role');

    // ---- proposals core: US02 — an unlinked member may draft, but cannot confirm as lead
    const unlinked = { platform: PLATFORM, accountId: 'chat-visitor' };
    const visitorDraft = proposals.createDraft({
      account: unlinked,
      fields: { title: 'Idea from an unlinked member' },
      at: T.draft,
    });
    assert.equal(visitorDraft.state, 'draft');
    const unlinkedConfirm = proposals.confirmLeadVersion({
      proposalId: visitorDraft.proposalId,
      account: unlinked,
      version: visitorDraft.version,
      at: T.draft,
      statement: 'I confirm this draft',
    });
    assert.equal(unlinkedConfirm.ok, false);
    assert.equal(unlinkedConfirm.reason, 'identity_not_linked');

    const mayaAccount = { platform: PLATFORM, accountId: 'chat-maya' };

    // ---- proposals core: US15 — a repeated chat message does not create a second proposal
    const first = proposals.createDraft({
      account: mayaAccount,
      fields: ZERO_BUDGET_FIELDS,
      at: T.draft,
      idempotencyKey: 'chat-message-1',
    });
    const beforeReplay = proposals.state.counters.proposal;
    const replay = proposals.createDraft({
      account: mayaAccount,
      fields: ZERO_BUDGET_FIELDS,
      at: T.draft,
      idempotencyKey: 'chat-message-1',
    });
    assert.equal(replay.proposalId, first.proposalId);
    assert.equal(proposals.state.counters.proposal, beforeReplay, 'the replay created nothing');

    // ---- proposals core: R07 — an unconfirmed version is never routed, policy or not
    const beforePolicy = proposals.submitForAssessment({
      proposalId: first.proposalId,
      account: mayaAccount,
      at: T.submit,
    });
    assert.equal(beforePolicy.ok, false);
    assert.equal(beforePolicy.reason, 'unconfirmed_version', 'an unconfirmed version is never routed');

    proposals.authorizeZeroBudgetPolicy({
      policyVersion: 'zbp-2026-09-24',
      authorizedBy: 'board-chair',
      effectiveAt: T.records,
      allowedEventTypes: ['paper_discussion'],
      requireVenueConfirmed: true,
      maxExpectedAttendance: 30,
    });

    const confirmed = proposals.confirmLeadVersion({
      proposalId: first.proposalId,
      account: mayaAccount,
      version: first.version,
      at: T.confirm,
      statement: 'I confirm this version as submitted',
    });
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.leadMemberId, 'M-101');

    const recovered = recoverAssessment(directory, proposals, first, mayaAccount);
    proposals = recovered.proposals;
    const { submitted } = recovered;
    assert.equal(submitted.status, 'fast_track_eligible');
    assert.equal(submitted.approved, true);
    assert.equal(submitted.proposal.state, 'approved');
    assert.equal(submitted.approvalBasis.kind, 'zero_budget_fast_track');
    assert.equal(submitted.approvalBasis.policyVersion, 'zbp-2026-09-24');
    assert.equal(submitted.approvalBasis.authorizedBy, 'board-chair');

    await rehearsePreparation(submitted.proposal, T.submit, submitted.approved);

    // ---- proposals core: R08 — a zero-budget claim that expects later money is not zero-budget
    const expectsReimbursement = proposals.createDraft({
      account: mayaAccount,
      fields: {
        ...ZERO_BUDGET_FIELDS,
        title: 'Campus paper discussion: alignment',
        schedule: { ...ZERO_BUDGET_FIELDS.schedule, startAt: '2026-10-22T18:00:00Z' },
        budget: { ...ZERO_BUDGET_FIELDS.budget, reimbursementExpected: true },
      },
      at: T.draft,
    });
    proposals.confirmLeadVersion({
      proposalId: expectsReimbursement.proposalId,
      account: mayaAccount,
      version: expectsReimbursement.version,
      at: T.confirm,
      statement: 'I confirm this version',
    });
    const reimbursementSubmit = proposals.submitForAssessment({
      proposalId: expectsReimbursement.proposalId,
      account: mayaAccount,
      at: T.submit,
    });
    assert.equal(reimbursementSubmit.status, 'needs_information');
    assert.ok(
      reimbursementSubmit.blockers.some(blocker => blocker.code === 'funding_request_requires_amount'),
      'an expected reimbursement without an amount cannot take the zero-budget path',
    );

    // ---- proposals core: US04 — an event type outside the authorized scope is not fast-tracked
    const outsideScope = proposals.createDraft({
      account: mayaAccount,
      fields: {
        ...ZERO_BUDGET_FIELDS,
        title: 'Free-form social meetup',
        eventType: 'meetup',
        schedule: { ...ZERO_BUDGET_FIELDS.schedule, startAt: '2026-10-24T18:00:00Z' },
      },
      at: T.draft,
    });
    proposals.confirmLeadVersion({
      proposalId: outsideScope.proposalId,
      account: mayaAccount,
      version: outsideScope.version,
      at: T.confirm,
      statement: 'I confirm this version',
    });
    const outsideScopeSubmit = proposals.submitForAssessment({
      proposalId: outsideScope.proposalId,
      account: mayaAccount,
      at: T.submit,
    });
    assert.equal(outsideScopeSubmit.status, 'needs_exception');
    assert.equal(outsideScopeSubmit.reason, 'event_type_outside_authorized_scope');
    assert.equal(outsideScopeSubmit.approved, false);

    assert.ok(
      proposals.state.audit.some(
        entry => entry.action === 'submit_for_assessment' && entry.subject === first.proposalId,
      ),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a recovered funded proposal reaches simulated allocation without authorizing a space', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'rein-p0-funded-'));
  try {
    // ---- proposals core: authoritative member records
    let proposals = createProposalCore(createState());
    const record = (memberId, role) =>
      proposals.recordMember({
        memberId,
        roles: role ? [{ role, status: 'active' }] : [],
        recordedBy: 'registrar-1',
        at: T.records,
      });
    record('M-201', 'contributor');
    record('M-299', null);
    record('B-1', 'board_member');
    record('B-2', 'board_member');
    record('B-3', 'board_member');
    proposals.linkIdentity({
      platform: PLATFORM,
      accountId: 'chat-chen',
      memberId: 'M-201',
      verifiedBy: 'registrar-1',
      verifiedAt: T.records,
    });
    const chenAccount = { platform: PLATFORM, accountId: 'chat-chen' };

    // ---- proposals core: US05 — currency and line items are preserved through submission
    const draft = proposals.createDraft({ account: chenAccount, fields: FUNDED_FIELDS, at: T.draft });
    proposals.confirmLeadVersion({
      proposalId: draft.proposalId,
      account: chenAccount,
      version: draft.version,
      at: T.confirm,
      statement: 'I confirm the budget as listed',
    });
    const recovered = recoverAssessment(directory, proposals, draft, chenAccount);
    proposals = recovered.proposals;
    const { submitted } = recovered;
    assert.equal(submitted.status, 'governance');
    assert.equal(submitted.queued, true);
    assert.equal(submitted.proposal.state, 'awaiting_governance');
    assert.equal(submitted.approved, false, 'the agent never approves funding on its own');
    const budget = submitted.proposal.fields.budget;
    assert.equal(budget.currency, 'USD');
    assert.equal(
      budget.items.reduce((total, item) => total + item.amountMinor, 0),
      budget.requestedAmountMinor,
    );

    // ---- governance engine: the roster comes from authoritative records plus explicit weights
    // These weights exercise the offline engine only. D04 uses equal votes in the actual poll.
    const REHEARSAL_WEIGHTS = { 'B-1': 2, 'B-2': 1, 'B-3': 1 };
    const boardMembers = Object.values(proposals.state.members).filter(
      member =>
        member.status === 'active' &&
        (member.roles ?? []).some(role => role.role === 'board_member' && role.status === 'active'),
    );
    assert.deepEqual(boardMembers.map(member => member.memberId).sort(), Object.keys(REHEARSAL_WEIGHTS).sort());
    const roster = boardMembers.map(member => ({
      memberId: member.memberId,
      weight: REHEARSAL_WEIGHTS[member.memberId],
    }));

    const roundInput = {
      roundId: 'GR-2026-10',
      rules: {
        rulesVersion: 'rehearsal-rules-1',
        participation: {
          minMemberFraction: { numerator: 1, denominator: 2 },
          minWeightFraction: { numerator: 1, denominator: 2 },
        },
        approval: { strictMajorityFraction: { numerator: 1, denominator: 2 }, requireNonAbstainingVote: true },
        tie: { outcome: 'not_passed' },
        voteReplacement: { allowed: true },
        allocation: {
          rule: 'explicit_ranking',
          ranking: [draft.proposalId],
          exhaustion: 'stop_at_first_unfundable',
        },
      },
      opensAt: T.roundOpens,
      closesAt: T.roundCloses,
      currency: 'USD',
      budgetAvailableMinor: 30000,
      roster,
      proposals: [
        {
          proposalId: draft.proposalId,
          version: `${draft.proposalId}@v${draft.version}`,
          leadMemberId: 'M-201',
          requestedAmountMinor: budget.requestedAmountMinor,
          recusedMemberIds: [],
        },
      ],
    };

    // ---- governance engine: counting rules are required inputs, never implicit defaults
    assert.throws(() => createRound({ ...roundInput, rules: undefined }), error => error.code === 'rules_required');
    assert.throws(
      () => createRound({ ...roundInput, rules: { rulesVersion: 'partial' } }),
      error => error.code === 'rules_required',
    );
    assert.throws(
      () => createRound({ ...roundInput, rules: { ...roundInput.rules, allocation: { rule: 'explicit_ranking' } } }),
      error => error.code === 'invalid_rules',
      'an explicit ranking must be complete before any round freezes',
    );

    let round = createRound(roundInput);
    assert.equal(round.snapshot.proposals[0].requestedAmountMinor, 18000);
    assert.deepEqual(round.snapshot.warnings, []);

    const cast = (memberId, choice, castAt, idempotencyKey) => {
      const receipt = castBallot(round, { proposalId: draft.proposalId, memberId, choice, castAt, idempotencyKey });
      round = receipt.state;
      return receipt;
    };

    // ---- governance engine: US06/AC06 — ineligible, early and late ballots never become valid
    assert.equal(cast('B-1', 'approve', '2026-09-24T23:59:00Z').reason, 'outside_voting_window');
    assert.equal(cast('M-299', 'approve', T.roundOpens).reason, 'ineligible_voter');
    assert.equal(cast('B-1', 'approve', '2026-09-25T08:00:00Z', 'ballot-b1').accepted, true);
    assert.equal(cast('B-1', 'approve', '2026-09-25T08:05:00Z', 'ballot-b1').duplicated, true);
    assert.equal(cast('B-1', 'reject', '2026-09-25T08:10:00Z', 'ballot-b1').reason, 'idempotency_key_conflict');
    assert.equal(cast('B-2', 'approve', '2026-09-25T09:00:00Z').accepted, true);
    const original = cast('B-3', 'reject', '2026-09-25T10:00:00Z');
    assert.equal(original.accepted, true);
    const replacement = cast('B-3', 'abstain', '2026-09-26T10:00:00Z');
    assert.equal(replacement.accepted, true);
    assert.equal(replacement.replacedSequence, original.ballot.sequence, 'a pre-deadline change replaces the ballot');
    assert.equal(cast('B-2', 'approve', T.roundCloses).reason, 'outside_voting_window');

    const tally = tallyProposal(round, draft.proposalId);
    assert.equal(tally.status, 'passed');
    assert.equal(tally.passed, true);
    assert.deepEqual(tally.counts, { approve: 2, reject: 0, abstain: 1 });
    assert.deepEqual(tally.weights, { approve: 3, reject: 0, abstain: 1 });
    assert.equal(tally.eligibleMemberCount, 3);
    assert.equal(tally.eligibleWeight, 4);
    assert.equal(tally.requiredParticipatingMembers, 2);
    assert.equal(tally.participatingMemberCount, 3);
    assert.deepEqual(tally.participation, { memberRequirementMet: true, weightRequirementMet: true, met: true });
    assert.deepEqual(tally.approvalShareOfNonAbstaining, { numerator: 1, denominator: 1 });
    assert.ok(tally.reasons.includes('support_threshold_met_funding_still_requires_allocation'));

    // One simulated round only. No shared reservation across concurrent decisions.
    const result = tallyRound(round);
    assert.equal(result.budget.status, 'fully_covered');
    assert.equal(result.budget.requestedByPassedMinor, 18000);
    assert.equal(result.budget.shortfallMinor, null);
    assert.deepEqual(result.allocations, [
      {
        proposalId: draft.proposalId,
        requestedAmountMinor: 18000,
        allocatedMinor: 18000,
        status: 'allocated',
        basis: 'no_competition',
      },
    ]);
    assert.deepEqual(result.awaitingFundingAllocation, []);

    await rehearsePreparation(submitted.proposal, T.roundCloses, submitted.approved);

    let openRound = createRound({ ...roundInput, roundId: 'GR-2026-11', budgetAvailableMinor: null });
    for (const ballot of round.ballots) {
      openRound = castBallot(openRound, {
        proposalId: ballot.proposalId,
        memberId: ballot.memberId,
        choice: ballot.choice,
        castAt: ballot.castAt,
        idempotencyKey: `open-${ballot.sequence}`,
      }).state;
    }
    const openResult = tallyRound(openRound);
    assert.equal(openResult.budget.status, 'available_funds_unknown');
    assert.equal(openResult.allocations[0].status, 'awaiting_funding_allocation');
    assert.equal(openResult.allocations[0].allocatedMinor, 0, 'unconfirmed funds are never committed');
    assert.ok(openResult.outstanding.includes('available_funds_unknown_pause_commitments'));

    assert.ok(
      proposals.state.audit.some(
        entry => entry.action === 'submit_for_assessment' && entry.subject === draft.proposalId,
      ),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
