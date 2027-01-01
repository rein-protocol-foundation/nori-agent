import { sampleStatus, statusReader } from './task-status-history.mjs';

// Narrow, status-only adapter. Linear's native GitHub integration owns mirroring.
export function createTrackingClient(config, options) {
  return client(config, options, false);
}

// Only the operator review command requests comment history or appends to Linear.
export function createReviewClient(config, options) {
  if (config.actor.mode !== 'nori') throw Error('tracking_review_account_required');
  return client(config, options, true);
}

function client(config, { fetchImpl = fetch, env = process.env, checkAuthority: checkConfig = () => {} } = {}, review) {
  function checkAuthority() {
    checkConfig();
    if (config.actor.mode === 'delegated') {
      if (config.actor.revoked) throw Error('tracking_delegation_revoked');
      if (Date.parse(config.actor.expiresAt) <= Date.now()) throw Error('tracking_delegation_expired');
    }
  }
  const credential = provider => {
    const value = env[config[provider].tokenEnv];
    if (!value?.trim()) throw Error(`tracking_${provider}_credential_missing`);
    return value;
  };
  async function request(provider, path, body, method) {
    checkAuthority();
    const token = credential(provider);
    const url = provider === 'linear' ? 'https://api.linear.app/graphql' : `https://api.github.com${path}`;
    let response;
    try {
      response = await fetchImpl(url, {
        method: method ?? (body ? 'POST' : 'GET'), redirect: 'error',
        signal: AbortSignal.timeout(config.timeoutMs),
        headers: { 'Content-Type': 'application/json',
          Authorization: provider === 'linear' && config.linear.auth === 'api-key' ? token : `Bearer ${token}`,
          ...(provider === 'github' ? { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { throw Error(`tracking_${provider}_transport_unavailable`); }
    if (!response.ok) throw Error(`tracking_${provider}_http_${response.status}`);
    let data;
    try { data = await response.json(); } catch { throw Error(`tracking_${provider}_invalid_json`); }
    checkAuthority();
    if (provider === 'linear') {
      if (data.errors?.length || !data.data) throw Error('tracking_linear_graphql_error');
      return data.data;
    }
    return data;
  }
  const graphql = (query, variables = {}) => request('linear', '', { query, variables });
  const issuePath = task => `/repos/${config.github.repository}/issues/${task.githubIssue}`;
  async function authorize() {
    const [github, linear] = await Promise.all([
      request('github', '/user'), graphql('query TrackingActor { viewer { id } }'),
    ]);
    if (String(github.id) !== config.github.actorId || linear.viewer?.id !== config.linear.actorId)
      throw Error('tracking_actor_mismatch');
  }
  async function read(task, { allowUnavailable = false, withHistory = false, baseline } = {}) {
    // An outage on one side must not hide a refusal or pair mismatch on the other.
    const unavailable = Symbol('unavailable');
    function classify(error) {
      if (allowUnavailable && /^tracking_(github|linear)_(transport_unavailable|http_(429|5\d\d))$/.test(error.message))
        return unavailable;
      throw error;
    }
    if (withHistory && !review) {
      const readers = statusReader(config, task, request);
      const [github, linear] = await Promise.all(['github', 'linear'].map(provider =>
        sampleStatus(provider, readers[provider], baseline).catch(classify)));
      if (github === unavailable || linear === unavailable) return null;
      return { github: github.snapshot, linear: linear.snapshot,
        activity: { github: github.activity, linear: linear.activity } };
    }
    const history = review ? 'archivedAt trashed comments(first:100) { nodes { id body user { id } } pageInfo { hasNextPage } }' : '';
    const [github, linear] = await Promise.all([
      request('github', issuePath(task)).catch(classify),
      graphql(`query TrackingIssue($id: String!) { issue(id: $id) {
        id updatedAt team { id } state { id type } ${history}
        attachments(first:100) { nodes { url } ${review ? 'pageInfo { hasNextPage }' : ''} }
      } }`, { id: task.linearIssue }).catch(classify),
    ]);
    if (github !== unavailable && (github?.pull_request || github?.number !== task.githubIssue || !['open', 'closed'].includes(github.state) ||
        github.repository_url !== `https://api.github.com/repos/${config.github.repository}` ||
        !github.updated_at)) throw Error('tracking_pair_mismatch');
    const issue = linear?.issue;
    if (linear !== unavailable && (!issue?.attachments?.nodes?.some(attachment =>
          attachment.url === `https://github.com/${config.github.repository}/issues/${task.githubIssue}`) ||
        !issue?.id || issue.id !== task.linearIssue || issue.team?.id !== config.linear.teamId || !issue.state?.id ||
        !issue.updatedAt)) throw Error('tracking_pair_mismatch');
    if (github === unavailable || linear === unavailable) return null;
    if (review && (issue.archivedAt !== null || (issue.trashed !== null && issue.trashed !== false) ||
        issue.attachments.pageInfo?.hasNextPage !== false ||
        issue.attachments.nodes.filter(a => /^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\//i.test(a.url)).length !== 1 ||
        issue.comments?.pageInfo?.hasNextPage !== false || !Array.isArray(issue.comments.nodes)))
      throw Error('tracking_review_history_unavailable');
    return {
      ...(review ? { comments: issue.comments.nodes, stateType: issue.state.type } : {}),
      github: { state: github.state, reason: github.state === 'closed' ? github.state_reason : null, revision: github.updated_at },
      linear: { state: issue.state.id, revision: issue.updatedAt },
    };
  }
  async function write(task, source, target) {
    // Verify the actual account again immediately before an external mutation.
    if (config.actor.mode === 'delegated' && !config.actor.writeSources?.includes(source))
      throw Error('tracking_delegation_source_denied');
    await authorize();
    checkAuthority();
    if (source === 'github') {
      await request('github', issuePath(task), { state: target.github.state,
        state_reason: target.github.state === 'open' ? 'reopened' : target.github.reason }, 'PATCH');
    } else {
      const result = await graphql('mutation TrackingStatus($id: String!, $state: String!) { issueUpdate(id: $id, input: { stateId: $state }) { success } }',
        { id: task.linearIssue, state: target.linear.state });
      if (result.issueUpdate?.success !== true) throw Error('tracking_linear_update_unconfirmed');
    }
  }
  async function append(task, id, body) {
    const { commentCreate } = await graphql(`mutation TaskReview($input: CommentCreateInput!) {
      commentCreate(input: $input) { success comment { id } }
    }`, { input: { id, issueId: task.linearIssue, body } });
    if (!commentCreate?.success || commentCreate.comment?.id !== id) throw Error('tracking_review_unconfirmed');
  }
  return review ? { authorize, read, append } : { authorize, read, write, checkAuthority };
}
