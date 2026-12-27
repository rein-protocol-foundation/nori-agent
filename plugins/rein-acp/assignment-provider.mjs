// Writes are limited to registration and append-only progress comments. GitHub is always read-only. Keep remote errors and issue bodies out of tool results.
const fields = `id identifier url title description state { type } archivedAt createdAt creator { id } team { id key } project { id }
  attachments(first: 100) { nodes { url } pageInfo { hasNextPage } }`;
const requireEvidence = ok => { if (!ok) throw Error('assignment_evidence_unavailable'); };
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');
const body = draft => ['Goal: ' + draft.goal, 'Acceptance: ' + draft.criteria,
  ...(draft.constraints ? ['Constraints: ' + draft.constraints] : []), 'Next: ' + draft.nextStep].join('\n\n');
const titleGoal = title => title.replace(/ \[nori:[a-f0-9-]+\]$/, '');
// A GitHub App user access token attributes the issue to a User. Pin the public
// integration independently of the operator's read credential and mirror author.
const linearAppId = 1658531;
const linearAppSlug = 'linear-code';

export function mirrorPrincipal(policy) {
  const bot = Object.hasOwn(policy, 'syncBotId');
  if (bot === Object.hasOwn(policy, 'syncLinearAppAuthorId')) return null;
  const id = bot ? policy.syncBotId : policy.syncLinearAppAuthorId;
  if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return null;
  // Preserve existing Bot progress digests byte for byte.
  return bot ? id : `${linearAppSlug}:${linearAppId}:${id}`;
}

function verifiedAuthor(item, policy) {
  const { user, performed_via_github_app: app } = item;
  if (!Number.isSafeInteger(user?.id) || !mirrorPrincipal(policy)) return false;
  if (Object.hasOwn(policy, 'syncBotId')) return user.type === 'Bot' && String(user.id) === policy.syncBotId;
  return user.type === 'User' && String(user.id) === policy.syncLinearAppAuthorId &&
    app?.id === linearAppId && app.slug === linearAppSlug;
}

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
  // Complete the authorized inventory before making a uniqueness decision.
  async function inventory(withLinks = false) {
    let after = null;
    const items = new Map();
    // Keep nested attachment pages bounded while retaining the 500-issue ceiling.
    const size = withLinks ? 20 : 100;
    for (let page = 0; page < 500 / size; page++) {
      const { project } = await linear(`query AssignmentCandidates($id:String!, $after:String, $key:String!, $links:Boolean!, $size:Int!) {
        project(id:$id) { id issues(first:$size, after:$after, includeArchived:true, filter:{team:{key:{eq:$key}}}) {
          nodes { id identifier title description team { id } project { id }
            attachments(first:100) @include(if:$links) { nodes { url } pageInfo { hasNextPage } }
          } pageInfo { hasNextPage endCursor }
        } }
      }`, { id: projectId, after, key: teamKey, size, links: withLinks });
      requireEvidence(project?.id === projectId && Array.isArray(project.issues.nodes));
      for (const item of project.issues.nodes) {
        if (item.team.id !== teamId || item.project?.id !== projectId) continue;
        requireEvidence(!items.has(item.id) && (!withLinks || item.attachments.pageInfo.hasNextPage === false));
        items.set(item.id, item);
      }
      const info = project.issues.pageInfo;
      if (info.hasNextPage === false) return [...items.values()];
      requireEvidence(info.hasNextPage === true && info.endCursor && info.endCursor !== after);
      after = info.endCursor;
    }
    throw Error('assignment_lookup_incomplete');
  }
  async function read(item, progress = false) {
    const history = progress ? `updatedAt state { id } comments(first:100) { nodes { id updatedAt body user { id } } pageInfo { hasNextPage } }` : '';
    const { issue } = await linear(`query AssignmentIssue($id:String!) { issue(id:$id) { ${fields} ${history} } }`, { id: item.id });
    requireEvidence(scoped(issue).id === item.id && issue.identifier === item.identifier &&
      issue.title === item.title && issue.description === item.description &&
      ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate'].includes(issue.state?.type));
    if (progress) requireEvidence(Number.isFinite(Date.parse(issue.updatedAt)) &&
      issue.comments.pageInfo.hasNextPage === false && Array.isArray(issue.comments.nodes));
    return issue;
  }
  // Read only the approved pair. No project inventory, comment history or description.
  async function verifyExecutionPair({ issueId, identifier, githubIssue }) {
    const { issue } = await linear(`query AssignmentExecution($id:String!) { issue(id:$id) {
      id identifier url createdAt creator { id } team { id key } project { id }
      attachments(first:100) { nodes { url } pageInfo { hasNextPage } }
    } }`, { id: issueId });
    requireEvidence(scoped(issue).id === issueId && issue.identifier === identifier &&
      issue.creator?.id === policy.linearActorId && issue.attachments.pageInfo.hasNextPage === false);
    const prefix = 'https://github.com/' + repository + '/issues/';
    const links = issue.attachments.nodes.filter(a => a.url.startsWith(prefix));
    requireEvidence(links.length === 1 && links[0].url === prefix + githubIssue);
    const peer = await request(repo + '/issues/' + githubIssue);
    requireEvidence(!peer.pull_request && peer.repository_url === repo && peer.number === githubIssue &&
      peer.html_url === links[0].url && verifiedAuthor(peer, policy) &&
      Date.parse(peer.created_at) >= Math.floor(Date.parse(issue.createdAt) / 1000) * 1000);
  }
  async function append(input) {
    const { commentCreate } = await linear(`mutation AssignmentProgress($input:CommentCreateInput!) {
      commentCreate(input:$input) { success comment { id } }
    }`, { input });
    requireEvidence(commentCreate.success === true && commentCreate.comment?.id === input.id);
  }
  async function discover(draft, intent, items) {
    const candidates = (items ?? await inventory()).filter(item =>
      item.id === (intent?.source ?? intent?.marker) || (intent && item.title.includes('[nori:' + intent.marker + ']')) ||
      normalize(titleGoal(item.title)) === normalize(draft.goal) ||
      normalize(item.description ?? '').includes(normalize('Goal: ' + draft.goal)) ||
      normalize(item.description ?? '').includes(normalize('Acceptance: ' + draft.criteria)));
    if (!candidates.length) return null;
    if (candidates.length !== 1 || (intent?.source && candidates[0].id !== intent.source)) return 'ambiguous';
    const issue = await read(candidates[0]);
    if (normalize(titleGoal(issue.title)) !== normalize(draft.goal) ||
        normalize(issue.description ?? '') !== normalize(body(draft)) ||
        (intent && !intent.source && (issue.id !== intent.marker || !issue.title.endsWith('[nori:' + intent.marker + ']') ||
          issue.creator?.id !== policy.linearActorId))) return 'ambiguous';
    return issue;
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
      item.html_url === links[0] && item.title === issue.title && verifiedAuthor(item, policy) &&
      Date.parse(item.created_at) >= Math.floor(Date.parse(issue.createdAt) / 1000) * 1000;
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
  return { authorize, verifyExecutionPair, append, inventory, read, discover, create, mirror, repositoryId: policy.repositoryId };
}
