import { createHash } from 'node:crypto';

// Read only workflow transitions. GitHub REST events can omit a close reason,
// and two separate ClosedEvents can share the same second and final revision.
const githubQuery = `query TrackingTimeline($owner:String!, $name:String!, $number:Int!, $cursor:String) {
  repository(owner:$owner, name:$name) { issue(number:$number) {
    number url updatedAt state stateReason
    timelineItems(last:100, before:$cursor, itemTypes:[CLOSED_EVENT, REOPENED_EVENT]) {
      nodes { __typename ... on ClosedEvent { id createdAt stateReason } ... on ReopenedEvent { id createdAt } }
      pageInfo { hasPreviousPage startCursor }
    }
  } }
}`;
const linearQuery = `query TrackingIssueHistory($id:String!, $cursor:String) {
  issue(id:$id) {
    id updatedAt team { id } state { id } attachments(first:100) { nodes { url } }
    history(first:100, orderBy:createdAt, after:$cursor) {
      nodes { id createdAt fromStateId toStateId }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

const valid = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const mismatch = () => { throw Error('tracking_pair_mismatch'); };

export function statusReader(config, task, request) {
  const [owner, name] = config.github.repository.split('/');
  const url = `https://github.com/${config.github.repository}/issues/${task.githubIssue}`;
  async function github(cursor) {
    const result = await request('github', '/graphql', { query: githubQuery,
      variables: { owner, name, number: task.githubIssue, cursor } });
    if (result.errors?.length) throw Error('tracking_github_graphql_error');
    const issue = result.data?.repository?.issue;
    if (issue?.url !== url || issue.number !== task.githubIssue || !['OPEN', 'CLOSED'].includes(issue.state) ||
        !valid(issue.updatedAt)) mismatch();
    const timeline = issue.timelineItems;
    return {
      snapshot: { state: issue.state.toLowerCase(), reason: issue.state === 'OPEN' ? null : issue.stateReason?.toLowerCase() ?? null,
        revision: issue.updatedAt },
      nodes: Array.isArray(timeline?.nodes) ? [...timeline.nodes].reverse() : null,
      more: timeline?.pageInfo?.hasPreviousPage, cursor: timeline?.pageInfo?.startCursor,
    };
  }
  async function linear(cursor) {
    const { issue } = await request('linear', '', { query: linearQuery, variables: { id: task.linearIssue, cursor } });
    if (issue?.id !== task.linearIssue || issue.team?.id !== config.linear.teamId || !valid(issue.state?.id) ||
        !valid(issue.updatedAt) || !issue.attachments?.nodes?.some(item => item?.url === url)) mismatch();
    return {
      snapshot: { state: issue.state.id, revision: issue.updatedAt },
      nodes: issue.history?.nodes, more: issue.history?.pageInfo?.hasNextPage, cursor: issue.history?.pageInfo?.endCursor,
    };
  }
  return { github, linear };
}

function transition(provider, node) {
  if (provider === 'linear') {
    // Linear also records changes unrelated to workflow state.
    if (node.fromStateId === null && node.toStateId === null) return null;
    if (valid(node.fromStateId) && valid(node.toStateId)) return { from: node.fromStateId, state: node.toStateId };
  } else if (node.__typename === 'ReopenedEvent') return { state: 'open', reason: null };
  else if (node.__typename === 'ClosedEvent' && ['COMPLETED', 'NOT_PLANNED', 'DUPLICATE'].includes(node.stateReason))
    return { state: 'closed', reason: node.stateReason.toLowerCase() };
}

// Both readers return newest first. A null anchor means a verified empty
// connection. Missing anchors and exhausted bounds never prove continuity.
export async function sampleStatus(provider, read, before) {
  const baseline = before?.activity?.[provider];
  const revision = Date.parse(before?.[provider]?.revision);
  let cursor, snapshot;
  const seen = new Set();
  const activity = { head: null, complete: false, changes: [] };
  const result = () => ({ snapshot, activity });
  for (let page = 0; page < 3; page++) {
    const sample = await read(cursor);
    snapshot ??= sample.snapshot;
    if (snapshot.revision !== sample.snapshot.revision || snapshot.state !== sample.snapshot.state ||
        snapshot.reason !== sample.snapshot.reason) return result();
    const { nodes, more } = sample;
    if (!Array.isArray(nodes) || typeof more !== 'boolean' || (more && !nodes.length)) return result();
    for (const node of nodes) {
      if (!valid(node?.id) || seen.has(node.id) || !valid(node.createdAt) || !Number.isFinite(Date.parse(node.createdAt))) return result();
      seen.add(node.id);
      // A provider may amend a history row in place. Include its workflow
      // content in the anchor so the changed row cannot pass as unchanged.
      const change = transition(provider, node);
      const key = createHash('sha256').update(JSON.stringify([node.id, node.createdAt, change])).digest('hex');
      activity.head ??= key;
      if (!baseline || key === baseline.head) {
        activity.complete = true;
        return result();
      }
      // A row published late can predate even an empty baseline. Ignore
      // only strictly older rows on this provider's clock. Keep ties and
      // continue walking to the original anchor, even across older rows.
      if (Date.parse(node.createdAt) < revision) continue;
      if (change === undefined) activity.unknown = true;
      if (change) activity.changes.unshift({ ...change, at: node.createdAt, key });
    }
    if (!more) {
      activity.complete = !baseline || baseline.head === null;
      return result();
    }
    if (!valid(sample.cursor) || sample.cursor === cursor) return result();
    cursor = sample.cursor;
  }
  return result();
}
