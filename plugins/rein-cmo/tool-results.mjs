const PAGE_SIZE = 5;
const clip = (value, limit = 360) => typeof value === 'string' && value.length > limit
  ? value.slice(0, limit - 1) + '…'
  : value;

function pick(row, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]));
}

function draftSummary(row) {
  return {
    ...pick(row, ['id', 'kind', 'version', 'approvedVersion', 'status', 'accountId', 'parentPostId',
      'scheduledAt', 'topicReason', 'expiresAt', 'publishedUrl', 'platform', 'image', 'aiReview', 'manualCard']),
    ...(row.publication?.verification ? { publication: { verification: row.publication.verification } } : {}),
    sourceUrl: clip(row.sourceUrl),
    audience: clip(row.audience),
    cta: clip(row.cta),
    bodyPreview: clip(row.body),
  };
}

function leadSummary(row, detailed = false) {
  const size = detailed ? 1600 : 300;
  return {
    ...pick(row, ['accountId', 'postId', 'authorId', 'createdAt', 'importedAt', 'quoteId',
      'quoteAuthorId', 'needsContext', 'sensitive', 'status']),
    url: clip(row.url), projectUrl: clip(row.projectUrl), projectEvidence: clip(row.projectEvidence),
    skipReason: clip(row.skipReason), body: clip(row.body, size), quoteBody: clip(row.quoteBody, size),
  };
}

function weeklySummary(row) {
  return {
    ...pick(row, ['week', 'attempts', 'ownerReported', 'verified', 'verifiedAttemptRate', 'updatedAt']),
    experiment: clip(row.experiment), hypothesis: clip(row.hypothesis), successMeasure: clip(row.successMeasure),
  };
}

const sections = {
  drafts: draftSummary,
  leads: row => leadSummary(row),
  scans: row => ({ ...pick(row, ['accountId', 'importedAt']), source: clip(row.source), hasCursor: Boolean(row.cursor) }),
  runs: row => pick(row, ['runId', 'job', 'outcome', 'startedAt', 'finishedAt', 'durationMs', 'errorCode', 'usage', 'returnState']),
  metrics: row => ({ ...row, source: clip(row.source) }),
  weekly: weeklySummary,
  dueMetrics: row => ({ ...pick(row, ['postId', 'publishedAt', 'window']), url: clip(row.url) }),
};

function page(rows, project, offset) {
  return {
    rows: rows.slice(offset, offset + PAGE_SIZE).map(project),
    nextOffset: offset + PAGE_SIZE < rows.length ? offset + PAGE_SIZE : null,
    recentCount: rows.length,
  };
}

export function projectToolResult(action, result, args) {
  switch (action) {
    case 'status': {
      const overall = {
        ...pick(result, ['connection', 'sessionCheck', 'lastScanAt', 'paused', 'accountId', 'lastSuccessAt']),
        pauseReason: clip(result.pauseReason),
      };
      if (result.growth && (!args.section || ['account', 'metrics', 'weekly'].includes(args.section))) {
        overall.growth = result.growth;
      }
      if (args.section === 'account') return overall;
      if (args.section === 'leads' && args.postId) {
        const lead = result.leads.find(row => row.postId === args.postId && row.accountId === args.accountId);
        return { ...overall, lead: lead ? leadSummary(lead, true) : null };
      }
      if (args.section) return { ...overall, ...page(result[args.section] ?? [], sections[args.section], args.offset ?? 0) };
      return {
        ...overall,
        recentCounts: Object.fromEntries(Object.keys(sections).map(key => [key, result[key]?.length ?? 0])),
        recentDrafts: result.drafts.slice(0, 2).map(draftSummary),
        recentLeads: result.leads.slice(0, 2).map(row => leadSummary(row)),
        latestRun: result.runs[0] ? sections.runs(result.runs[0]) : null,
      };
    }
    case 'draft_history': {
      const selected = args.expectedVersion === undefined ? result.versions[0] :
        result.versions.find(row => row.version === args.expectedVersion);
      return { ...pick(result, ['id', 'kind', 'accountId', 'parentPostId']), version: selected ?? null };
    }
    case 'review_lead': return leadSummary(result, true);
    case 'create_draft':
    case 'update_draft':
    case 'correct_draft': return draftSummary(result);
    case 'weekly_review': return weeklySummary(result);
    default: return result;
  }
}
