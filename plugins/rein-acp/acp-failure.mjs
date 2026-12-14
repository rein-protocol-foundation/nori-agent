// Classifies why a development Codex (ACP) run did not finish, from its own report and the native
// result, so the parent knows whether to re-dispatch or escalate.
//
// 2026-12-12: a development Codex run stopped before editing because gh was unauthenticated, DNS
// failed inside its sandbox and $HOME/dev-checkouts was unwritable. Its native run still ended
// "succeeded" (a clean harness exit), and the parent redid the repository work in its own shared
// session. An environment cause needs an administrator fix, never a blind retry or a takeover;
// a task-level cause (unclear requirements, conflicts, failing tests) needs a corrected dispatch.

const ENVIRONMENT = [
  ['github_auth', /gh auth login|not logged in(?:to| to)? (?:any )?github|no authenticated (?:session|account)|\bunauthenticated\b|requires? authentication|authentication (?:required|failed)|bad credentials|HTTP 401|could not read username|permission denied \(publickey\)|GH_TOKEN (?:is )?(?:missing|unset|not set)/i,
    'Re-sync the development Codex GitHub login: run deploy/acp/apply-development-codex-full-access --sync-gh on OCI. It copies the gateway user\'s gh login into the worker HOME (/var/lib/nori-codex-development/home/.config/gh), sets git_protocol https and runs gh auth setup-git as the worker.'],
  ['network', /could not resolve host|(?:failed|failing|no) DNS (?:resolution|lookup)|DNS (?:resolution|lookup)s? (?:failed|failure|error|unavailable)|DNS (?:failed|failure|error)|temporary failure in name resolution|name resolution (?:failed|failure|error)|\bENOTFOUND\b|\bEAI_AGAIN\b|getaddrinfo|network is unreachable|\bENETUNREACH\b|network access (?:is )?(?:disabled|denied|blocked|restricted)|sandbox (?:blocks|blocked|denies|denied) network/i,
    'Give the development Codex full access: its launcher must start codex-acp with INITIAL_AGENT_MODE=agent-full-access and config.toml must use sandbox_mode="danger-full-access" with approval_policy="never" (the adapter default "agent" mode turns sandbox network off whatever config.toml says).'],
  ['filesystem', /permission denied|\bEACCES\b|\bEROFS\b|read-only file system|not writable|(?:lacks?|without|no) write access|cannot create (?:it|the|directory)|could not create (?:it|the|directory)|(?:dev-checkouts|checkout (?:parent|directory)|working directory|\$HOME)[^.\n]{0,80}\b(?:absent|missing|does not exist|unwritable)/i,
    'Give the development Codex a writable HOME: run deploy/acp/apply-development-codex-full-access --apply, which creates /var/lib/nori-codex-development/home owned by the worker and installs the launcher that uses it; checkouts go to $HOME/dev-checkouts.'],
];
const TASK = /\btests? (?:failed|failing|fail)\b|\bfailing tests?\b|merge conflict|\bconflicts?\b|unclear|ambiguous|underspecified|missing (?:requirement|information|detail)|which (?:one|file|repository) (?:is|to)|lint (?:error|failed)|type ?check (?:error|failed)|build failed|exit(?:ed)? (?:code )?[1-9]/i;
const STOPPED = /\bblocked\b|\bcould not\b|\bcannot\b|\bunable to\b|\bnot run\b|\bfailed\b|\bno (?:pr|pull request)\b|\bstopped\b|无法|失败|阻塞|没有/i;
const DELIVERED = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;

const text = value => typeof value === 'string' ? value : value == null ? '' : (() => { try { return JSON.stringify(value); } catch { return ''; } })();

/**
 * Classify an ACP attempt's outcome from its native status, terminal outcome and the child's
 * report. Returns undefined when nothing indicates the run fell short.
 * environment: the run was stopped by its environment; the parent reports the exact administrator
 *   fix and does not retry or take over the work.
 * task: the run fell short for a task-level reason; the parent corrects the assignment and re-dispatches.
 */
export function classifyAcpOutcome({ status, terminalOutcome, report, error, artifactsDelivered } = {}) {
  const body = [report, error].map(text).join('\n');
  const failedNatively = ['failed', 'timed_out', 'lost'].includes(status) || terminalOutcome === 'blocked';
  // A failed copy to a suggested gateway path is incidental once every declared file has a receipt.
  // Do not mask checkout, authentication or network failures elsewhere in the report.
  const diagnosis = artifactsDelivered ? body.split('\n').filter(line =>
    !/(?:gateway (?:copy|staging)|copy.{0,50}to .{0,20}\/home\/ubuntu)/i.test(line) ||
    /github|checkout|git push|DNS/i.test(line)).join('\n') : body;
  const unresolved = /\bCONFLICTING\b|merge conflicts? (?:with|against)|checks? (?:failed|failing)|failing tests?/i.test(diagnosis);
  const stopped = failedNatively || STOPPED.test(diagnosis) || unresolved;
  // A run that opened a pull request and does not call itself blocked finished its deliverable.
  if (!stopped || (!unresolved && DELIVERED.test(body) && !/\bblocked\b|阻塞/i.test(body) && !failedNatively)) return undefined;
  const environment = ENVIRONMENT.filter(([, pattern]) => pattern.test(diagnosis));
  if (environment.length) return {
    category: 'environment', signals: environment.map(([signal]) => signal),
    administratorFix: environment.map(([, , fix]) => fix),
    next: 'Report the cause and the exact administrator fix in the original thread with review outcome=blocked. Do not retry, and do not do the repository work in this session.',
  };
  if (failedNatively || unresolved || TASK.test(diagnosis)) return {
    category: 'task', signals: [failedNatively ? `native_${terminalOutcome === 'blocked' ? 'blocked' : status}` : 'task_report'],
    next: 'Report the cause in the original thread, then review outcome=continue with the corrected gaps and delegate one corrected assignment.',
  };
  return undefined;
}
