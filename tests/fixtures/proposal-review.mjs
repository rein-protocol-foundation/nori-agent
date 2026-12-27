// Synthetic operator window and proposer declarations. No installed credentials or workspace.
export const pilot = {
  enabled: true, workspaceId: 'T0123456ABC', voteType: 'event_budget',
  opensAt: '2026-09-24T10:00:00Z', closesAt: '2026-09-28T10:00:00Z', exceptionReviewer: 'owner',
};

export const eventRequest = (patch = {}) => ({
  voteType: pilot.voteType, title: 'Discussion', summary: 'Reading circle', requestedMinor: 0, currency: 'USD',
  eventMaterials: {
    purpose: 'Discuss learning resources', audience: 'Members', registration: 'RSVP',
    agenda: 'Compare notes', deliverables: 'Anonymous feedback', riskPlan: 'Moderated discussion',
    format: 'online', startAt: '2026-10-03T19:00:00Z', timeZone: 'America/Los_Angeles', durationMinutes: 45,
    expectedAttendance: 20, capacity: 20, routineExchange: true, participantFeeMinor: 0,
    reimbursementExpected: false, contractualCommitments: false, noHiddenCosts: true,
    sensitiveRisk: false, externalEndorsement: false, otherExceptions: false, ...patch,
  },
});
