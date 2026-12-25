// Commit the synthetic submission and exit without acknowledging it to the caller.
import { createProposalStore } from '../../plugins/rein-operations/proposal-store.ts';

const { path, request, proposalId, account } = JSON.parse(process.argv[2]);
createProposalStore({ path }).transact({
  ...request,
  run: core => core.submitForAssessment({
    proposalId, account, at: request.at, idempotencyKey: request.idempotencyKey,
  }),
});
