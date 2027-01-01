// One bounded page is the entire proof. Never deduplicate repeated rows or
// follow attachment URLs, and never infer a pairing from a similar title.
export const pairFields = 'id team { id } attachments(first:100) { nodes { url } pageInfo { hasNextPage } }';

export function requireIssuePair(config, task, issue, { review = false } = {}) {
  const expected = `https://github.com/${config.github.repository}/issues/${task.githubIssue}`;
  const links = issue?.attachments;
  if (issue?.id !== task.linearIssue || issue.team?.id !== config.linear.teamId ||
      !Array.isArray(links?.nodes) || !links.nodes.some(node => node?.url === expected))
    throw Error('tracking_pair_mismatch');

  const unavailable = () => { throw Error(review ? 'tracking_review_history_unavailable' : 'tracking_pair_mismatch'); };
  if (links.pageInfo?.hasNextPage !== false || links.nodes.length > 100) unavailable();
  let found = false;
  for (const node of links.nodes) {
    if (typeof node?.url !== 'string') unavailable();
    if (node.url === expected) {
      if (found) unavailable();
      found = true;
      continue;
    }
    const url = URL.parse(node.url);
    if (!url) unavailable();
    if (!/^(?:www\.)?github\.com\.?$/i.test(url.hostname)) continue;
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { unavailable(); }
    const route = /^\/[^/]+\/[^/]+\/issues\/(.*)$/is.exec(path.replace(/\/+/g, '/'));
    // Status references can include the list and creation forms. Keep the
    // stricter review rule for any additional path under /issues/.
    if (route && (review || !/^(?:new(?:\/choose)?\/?)?$/i.test(route[1]))) unavailable();
  }
}
