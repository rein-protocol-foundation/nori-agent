// One mutation only. GitHub is always read-only. Keep remote errors and issue bodies out of tool results.
const fields = `id identifier url title description createdAt creator { id } team { id key } project { id }
  attachments(first: 100) { nodes { url } pageInfo { hasNextPage } }`;
const requireEvidence = ok => { if (!ok) throw Error('assignment_evidence_unavailable'); };
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');
const body = draft => ['Goal: ' + draft.goal, 'Acceptance: ' + draft.criteria,
  ...(draft.constraints ? ['Constraints: ' + draft.constraints] : []), 'Next: ' + draft.nextStep].join('\n\n');
const titleGoal = title => title.replace(/ \[nori:[a-f0-9-]+\]$/, '');
export function assignmentProvider(policy, { env, fetchImpl, signal, check }) {
  const { repository, teamId, teamKey, projectId } = policy;
  const repo = 'https://api.github.com/repos/' + repository;
  async function request(url, query, variables) {
    check();
    const token = env[query ? policy.linearTokenEnv : policy.githubTokenEnv];
    requireEvidence(token?.trim());
    const response = await fetchImpl(url, {
      redirect: 'error', signal, method: query ? 'POST' : 'GET',
      headers: { Authorization: query ? token : 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(query ? { body: JSON.stringify({ query, variables }) } : {}),
    });
    requireEvidence(response.ok);
    const json = await response.json();
    check();
    if (!query) return json;
    requireEvidence(json.data && !json.errors?.length);
    return json.data;
  }
  const linear = (query, variables) => request('https://api.linear.app/graphql', query, variables);
  async function authorize() {
    const [github, actor, data] = await Promise.all([request(repo), request('https://api.github.com/user'),
      linear(`query AssignmentScope($team:String!, $project:String!) {
        viewer { id } team(id:$team) { id key } project(id:$project) { id teams { nodes { id } } }
      }`, { team: teamId, project: projectId })]);
    requireEvidence(github.full_name === repository && String(github.id) === policy.repositoryId &&
      github.private === false && github.has_issues === true && github.archived === false &&
      String(actor.id) === policy.githubActorId && data.viewer?.id === policy.linearActorId &&
      data.team?.id === teamId && data.team.key === teamKey && data.project?.id === projectId &&
      data.project.teams.nodes.some(team => team.id === teamId));
  }
  function scoped(issue) {
    requireEvidence(issue?.team?.id === teamId && issue.team.key === teamKey && issue.project?.id === projectId &&
      /^[a-f0-9-]{36}$/.test(issue.id) && issue.identifier.startsWith(teamKey + '-') &&
      /^[1-9]\d*$/.test(issue.identifier.slice(teamKey.length + 1)) &&
      issue.url.startsWith('https://linear.app/' + policy.workspaceSlug + '/issue/' + issue.identifier + '/') &&
      /^https:\/\/linear\.app\/[a-z0-9-]+\/issue\/[A-Z0-9_-]+\/[a-z0-9%-]*$/i.test(issue.url) &&
      Number.isFinite(Date.parse(issue.createdAt)));
    return issue;
  }
  // A partial scan never licenses creation. Title alone can veto, never authorize reuse.
  async function discover(draft, intent) {
    let after = null;
    const candidates = new Map();
    for (let page = 0; page < 5; page++) {
      const { project } = await linear(`query AssignmentCandidates($id:String!, $after:String, $key:String!) {
        project(id:$id) { id issues(first:100, after:$after, includeArchived:true, filter:{team:{key:{eq:$key}}}) {
          nodes { id title description team { id } } pageInfo { hasNextPage endCursor }
        } }
      }`, { id: projectId, after, key: teamKey });
      requireEvidence(project?.id === projectId && Array.isArray(project.issues.nodes));
      for (const item of project.issues.nodes) {
        if (item.team.id !== teamId) continue;
        if (item.id === (intent?.source ?? intent?.marker) || (intent && item.title.includes('[nori:' + intent.marker + ']')) ||
            normalize(titleGoal(item.title)) === normalize(draft.goal) ||
            normalize(item.description ?? '').includes(normalize('Goal: ' + draft.goal)) ||
            normalize(item.description ?? '').includes(normalize('Acceptance: ' + draft.criteria)))
          candidates.set(item.id, item);
      }
      const info = project.issues.pageInfo;
      if (info.hasNextPage === false) {
        if (!candidates.size) return null;
        if (candidates.size !== 1) return 'ambiguous';
        const [item] = candidates.values();
        if (intent?.source && item.id !== intent.source) return 'ambiguous';
        const { issue } = await linear(`query AssignmentIssue($id:String!) { issue(id:$id) { ${fields} } }`, { id: item.id });
        requireEvidence(scoped(issue).id === item.id);
        if (normalize(titleGoal(issue.title)) !== normalize(draft.goal) ||
            normalize(issue.description ?? '') !== normalize(body(draft)) ||
            (intent && !intent.source && (issue.id !== intent.marker || !issue.title.endsWith('[nori:' + intent.marker + ']') ||
              issue.creator?.id !== policy.linearActorId))) return 'ambiguous';
        return issue;
      }
      requireEvidence(info.hasNextPage === true && info.endCursor && info.endCursor !== after);
      after = info.endCursor;
    }
    throw Error('assignment_lookup_incomplete');
  }
  async function create(draft, marker) {
    const input = { id: marker, teamId, projectId, title: draft.goal + ' [nori:' + marker + ']', description: body(draft) };
    const { issueCreate } = await linear(`mutation RegisterAssignment($input:IssueCreateInput!) {
      issueCreate(input:$input) { success issue { ${fields} } }
    }`, { input });
    const issue = scoped(issueCreate.issue);
    requireEvidence(issueCreate.success === true && issue.id === marker && issue.title === input.title &&
      issue.creator?.id === policy.linearActorId && normalize(issue.description) === normalize(input.description));
    return issue;
  }
  async function mirror(issue) {
    requireEvidence(issue.attachments.pageInfo.hasNextPage === false);
    const prefix = 'https://github.com/' + repository + '/issues/';
    const links = issue.attachments.nodes.map(a => a.url).filter(url => url.startsWith(prefix));
    if (!links.length) return null;
    if (links.length !== 1 || !/^[1-9]\d*$/.test(links[0].slice(prefix.length))) return 'conflict';
    const number = Number(links[0].slice(prefix.length));
    requireEvidence(Number.isSafeInteger(number));
    const peer = await request(repo + '/issues/' + number);
    const valid = item => !item.pull_request && item.repository_url === repo && item.number === number &&
      item.html_url === links[0] && item.title === issue.title && item.user?.type === 'Bot' &&
      String(item.user.id) === policy.syncBotId && Date.parse(item.created_at) >= Math.floor(Date.parse(issue.createdAt) / 1000) * 1000;
    if (!valid(peer)) return 'conflict';
    // Detect even a second, unattached mirror. A truncated list cannot prove uniqueness.
    const since = new Date(Date.parse(issue.createdAt) - 60000).toISOString();
    const matches = new Set();
    for (let page = 1; page <= 5; page++) {
      const params = new URLSearchParams({ state: 'all', since, per_page: '100', page: String(page), sort: 'created', direction: 'asc' });
      const items = await request(repo + '/issues?' + params);
      requireEvidence(Array.isArray(items));
      for (const item of items) {
        if (item.pull_request) continue;
        const marker = /\[nori:[a-f0-9-]+\]$/.exec(issue.title)?.[0];
        if (item.title !== issue.title && !(marker && item.title?.includes(marker))) continue;
        if (!valid(item)) return 'conflict';
        matches.add(item.number);
      }
      if (items.length < 100) return matches.size === 1 ? number : null;
    }
    return null;
  }
  return { authorize, discover, create, mirror, repositoryId: policy.repositoryId };
}
