import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAssignmentIntake } from '../../plugins/rein-acp/assignment-intake.mjs';
import { createTaskLoop } from '../../plugins/rein-acp/task-loop.mjs';
import { validateAcpConfig } from '../../plugins/rein-acp/runtime.mjs';

const channel = { agentId: 'main', workspaceId: 'TSAMPLE1', accountId: 'default', channelId: 'CDEMO001', botTokenEnvVar: 'SLACK_BOT' };
const actor = 'UDEMO001', id = '1780000000.123456';
const uuid = i => 'aaaaaaaa-bbbb-4ccc-8ddd-00000000000' + i;
const policy = { channelId: channel.channelId, senders: [actor], publicSyncApproved: true, workspaceSlug: 'demo',
  publicTerms: 'add date column to weekly report export sample includes by Friday prepare a second group'.split(' '),
  teamId: uuid(1), teamKey: 'DEM', projectId: uuid(2), linearActorId: uuid(3), githubActorId: '12',
  repository: 'demo/public', repositoryId: '55', syncBotId: '34', githubTokenEnv: 'NORI_GITHUB_READ', linearTokenEnv: 'NORI_LINEAR_KEY' };
const raw = { enabled: true, taskLoop: true, channel, assignmentIntake: policy, cwd: '/tmp', harnessAgentId: 'codex' };
const draft = { action: 'register_assignment', goal: 'Add date column to weekly report export',
  criteria: 'Sample export includes date column', constraints: 'By Friday', nextStep: 'Prepare a sample' };
const message = 'Add a date column to the weekly report export and give me a sample by Friday';
const repo = 'https://api.github.com/repos/' + policy.repository;
const peerUrl = 'https://github.com/' + policy.repository + '/issues/42';
const pageInfo = { hasNextPage: false };
const team = { id: policy.teamId, key: policy.teamKey };
const project = { id: policy.projectId, teams: { nodes: [team] } };
export function fixture(t, teamKey = policy.teamKey) {
  const stateDir = mkdtempSync(join(tmpdir(), 'intake-'));
  t.after(() => rmSync(stateDir, { force: true, recursive: true }));
  return openIntake(stateDir, teamKey);
}

export function openIntake(stateDir, teamKey = policy.teamKey) {
  const settings = { ...raw, assignmentIntake: { ...policy, teamKey } };
  const scopedTeam = { ...team, key: teamKey };
  const host = { plugins: { entries: {
    'rein-acp': { enabled: true, config: structuredClone(settings) },
    'rein-router': { enabled: true, config: { enabled: true, decision: { allowPaidJev: true } } },
  } } };
  const f = { stateDir, host, requests: [], githubWrites: [], issues: [], posts: [], order: [], replies: [], member: true, trusted: true, reviews: 0 };
  f.setPublicTerms = terms => {
    settings.assignmentIntake.publicTerms = terms;
    host.plugins.entries['rein-acp'].config = structuredClone(settings);
  };
  f.setDecisionWindow = window => {
    settings.assignmentIntake.decisionWindow = window;
    host.plugins.entries['rein-acp'].config = structuredClone(settings);
    host.agents = { defaults: { decisionModel: window?.model } };
    host.plugins.entries.typesafe = { enabled: true };
  };
  const decisions = { async evaluate({ state, questions }, options) {
    if (f.onDecision) await f.onDecision(options, state);
    if (state.candidates) {
      f.comparison = state;
      return { status: 'ok', result: { answers: Object.fromEntries(Object.keys(questions).map((key, i) => {
        const choice = f.matches?.[i] ?? 'possible';
        return [key, { type: 'choice', choice, probabilities: { [choice]: f.confidence ?? 0.99 } }];
      })) } };
    }
    if (state.task) f.onReview?.();
    f.reviews++;
    return { status: 'ok', result: { answers: Object.fromEntries(Object.keys(questions).map(k =>
      [k, { type: 'boolean', probabilityTrue: state.message === (f.expectedMessage ?? message) && f.trusted &&
        (k !== 'publishable' || !f.vetoPublication) ? 0.99 : 0.01 }])) } };
  } };
  async function fetchImpl(url, options) {
    if (url.startsWith('https://slack.com/api/')) return f.slack(url.split('/').at(-1));
    f.requests.push({ url, method: options.method, body: options.body });
    if (url.startsWith('https://api.github.com/') && options.method !== 'GET') f.githubWrites.push(url);
    assert.equal(options.redirect, 'error');
    const { query, variables } = JSON.parse(options.body ?? '{}');
    const op = query?.split(' ')[1].split('(')[0] ?? url;
    f.order.push(op);
    const response = value => ({ ok: true, json: async () => query ? { data: value } : value });
    if (query) {
      assert.equal(url, 'https://api.linear.app/graphql');
      if (op === 'AssignmentScope') return response({ viewer: { id: f.wrongActor ? uuid(9) : policy.linearActorId }, team: scopedTeam, project });
      if (op === 'AssignmentCandidates') {
        const nodes = structuredClone(f.issues);
        await f.onLookup?.();
        return response({ project: { id: project.id, issues: { nodes, pageInfo: f.incomplete ? {} : pageInfo } } });
      }
      if (op === 'RegisterAssignment') {
        const issue = { ...variables.input, team, project, creator: { id: policy.linearActorId }, identifier: 'DEM-7', state: { type: 'started' }, archivedAt: null,
          url: 'https://linear.app/demo/issue/DEM-7/sample', createdAt: '2026-05-28T10:00:00.123Z',
          attachments: { nodes: [{ url: peerUrl }], pageInfo } };
        if (f.progress) Object.assign(issue, { updatedAt: issue.createdAt, comments: { nodes: [], pageInfo } });
        f.posts.push(variables.input);
        await f.onCreate?.();
        if (!f.noEffect) f.issues.push(issue);
        f.afterCreate?.();
        if (f.lost || f.noEffect) throw Error('dropped');
        return response({ issueCreate: { success: true, issue } });
      }
      if (op === 'AssignmentProgress') {
        const { issueId, id, body } = variables.input;
        const issue = f.issues.find(i => i.id === issueId);
        f.comments.push(variables.input);
        if (!f.dropComment) issue.comments.nodes.unshift({ id, body, user: { id: policy.linearActorId }, updatedAt: issue.updatedAt });
        f.onComment?.(issue);
        if (f.commentLost) throw Error('lost response');
        return response({ commentCreate: { success: true, comment: { id } } });
      }
      if (op === 'AssignmentIssue' || op === 'AssignmentExecution') {
        f.onRead?.();
        const issue = structuredClone(f.issues.find(i => i.id === variables.id));
        if (f.delay-- > 0) issue.attachments.nodes = [];
        return response({ issue });
      }
    }
    assert.equal(options.method, 'GET');
    if (url === repo) return response({ id: f.wrongRepo ? 57 : 55, full_name: policy.repository, archived: false, private: false, has_issues: true });
    if (url === 'https://api.github.com/user') return response({ id: 12 });
    if (f.mirrors) {
      if (url.startsWith(repo + '/issues?')) return response(f.mirrors);
      return response(f.mirrors.find(item => url === repo + '/issues/' + item.number));
    }
    const peer = { number: 42, title: f.issues.find(i => i.identifier === 'DEM-7').title, html_url: peerUrl, repository_url: repo,
      user: { type: 'Bot', id: f.wrongBot ? 99 : 34 }, created_at: '2026-05-28T10:00:01Z' };
    if (url === repo + '/issues/42') return response({ ...peer, ...f.detail });
    Object.assign(peer, f.listed);
    if (url.startsWith(repo + '/issues?')) return response(f.duplicate ? [peer, { ...peer, number: 43 }] : [peer]);
    throw Error('unexpected request');
  }
  f.useLinearApp = (authorId = '56') => {
    delete settings.assignmentIntake.syncBotId;
    settings.assignmentIntake.syncLinearAppAuthorId = authorId;
    host.plugins.entries['rein-acp'].config = structuredClone(settings);
    f.detail = f.listed = { user: { type: 'User', id: Number(authorId), login: 'synthetic' },
      performed_via_github_app: { id: 1658531, slug: 'linear-code' } };
  };
  f.setGrants = grants => {
    settings.assignmentIntake.executionGrants = grants;
    host.plugins.entries['rein-acp'].config = structuredClone(settings);
  };
  f.enableProgress = () => {
    f.progress = true;
    f.comments = [];
    settings.assignmentIntake = { ...settings.assignmentIntake, senders: [actor, 'UDEMO002'], progressComments: true };
    host.plugins.entries['rein-acp'].config = structuredClone(settings);
  };
  f.run = async ({ sender = actor, runId = 'run', dispatch = {}, args = draft, eventId = id, written = eventId, thread = eventId, delivery = thread } = {}) => {
    const config = validateAcpConfig(settings);
    const clock = () => f.now ?? Number(id) * 1000 + 5000;
    const intake = createAssignmentIntake({ config, stateDir, liveConfig: () => host, decisions, clock,
      transportForProfile: f.transportForProfile, env: { ...f.env, NORI_LINEAR_KEY: 'synthetic', NORI_GITHUB_READ: 'synthetic' }, fetchImpl });
    const runtime = createTaskLoop({ config, intake, clock, authorize: async () => f.member,
      notifyThread: async receipt => {
        await receipt.beforeSend();
        f.order.push('thread'); f.replies.push(receipt);
        if (f.noReceipt) throw Error('unconfirmed');
        return { messageId: 'sent' };
      } });
    const sessionKey = 'agent:main:slack:channel:cdemo001:thread:' + thread;
    const src = { runId, agentId: 'main', sessionKey, trigger: 'user', channel: 'slack',
      accountId: 'default', chatId: channel.channelId, senderId: sender };
    intake.dispatched({ sessionKey, isTailDispatch: f.tail, ctx: { WasMentioned: true, Provider: 'slack', Surface: 'slack', NativeChannelId: channel.channelId,
      ChatId: channel.channelId, GroupSpace: channel.workspaceId, ChatType: 'channel', InboundAccessAuthorized: true,
      SenderId: sender, AgentId: 'main', AccountId: 'default', MessageSid: eventId, MessageThreadId: thread, CommandBody: message, ...dispatch } });
    intake.written({ message: { role: 'user', __openclaw: { transport: { messageId: written } } } }, src);
    const prompt = (await runtime.beforePromptBuild({}, src)).prependContext;
    if (!Object.keys(dispatch).length && written === id && eventId === id) assert.match(prompt, /register_assignment/);
    if (args.action === 'resolve_assignment' && prompt?.includes('register_assignment')) assert.match(prompt, /resolve_assignment/);
    f.prompt = prompt;
    const admitted = await runtime.beforeAgentRun({}, src);
    if (admitted) return admitted;
    const tool = runtime.toolFactory.create({ agentId: 'main', sessionKey, requesterSenderId: sender, assertInvocationCurrent() {},
      deliveryContext: { channel: 'slack', accountId: 'default', to: 'channel:' + channel.channelId, threadId: delivery } });
    f.call = async params => {
      const gate = await runtime.beforeToolCall({ toolName: 'rein_task', params }, {
        runId, sessionKey, agentId: 'main', toolCallId: 'call', requester: { senderId: sender, channel: 'slack', accountId: 'default' } });
      if (gate?.block) return gate;
      return (await tool.execute('call', params, f.signal)).details;
    };
    return f.call(args);
  };
  f.lookup = (CommandBody, eventId = '1780000001.000001', thread = eventId, options = {}) =>
    f.run({ args: { action: 'resolve_assignment' }, dispatch: { CommandBody }, eventId, thread, ...options });
  return f;
}

export { actor, channel, draft, id, message, pageInfo, peerUrl, policy, project, raw, repo, team, uuid };
