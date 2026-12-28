import assert from 'node:assert/strict';
import { completionCheckReply } from './slack-task-loop-model-input.mjs';

const BODY = '以前在 iMessage 里，Nori 明明已经答完，最后一条状态提示却会把整段回答盖掉。这周修好了。用 iMessage 接 Nori 的开发者，可以再试一次之前遇到问题的请求，看看最后留下的是不是完整回答。';
export const cmoFixtureSource = 'https://public.example.invalid/fixture';
export const unspecifiedDraft = 'Synthetic X draft from a brief that named no destination.';
export const cmoPlanningDraft = 'Revised synthetic access-control result for the planning job';

// Exercise the same contract at the tool boundary and in the delivered thread.
// A status-only answer, or a summary missing the recovered copy, cannot pass.
export function assertCorrectedDraft(text) {
  const [work, summary] = text.split('处理经过 · ');
  assert.match(work, /^\[还没审完\]/);
  assert.equal(work.split(BODY).length - 1, 1, 'Expected one complete draft before the summary.');
  assert.ok(work.includes(cmoFixtureSource), 'Expected the project source with the draft.');
  assert.match(summary, /1 篇已保存的稿件/);
  assert.match(summary, /首次未存稿.*补试了一次/);
  assert.doesNotMatch(text, /"runId"|"currentVersion"|发起人|编辑说明|其他候选/);
}

export function cmoNativeModel({ messages, tools }, calls) {
  const finished = completionCheckReply(messages);
  if (finished) return { content: finished };
  const lastFinal = messages.findLastIndex(message => message.role === 'assistant' && !message.tool_calls?.length);
  const current = messages.slice(lastFinal + 1);
  const index = current.findLastIndex(message => message.role === 'user' &&
    /CMO_FIXTURE_(UNTRUSTED|CHILD|FORBIDDEN_TARGET|SUPERVISOR|PAUSED_REQUEST|NO_SANDBOX|PLATFORM)|请把本周修复写成一条动态，再写一份个人简介|FIXTURE_STAGE_UNSPECIFIED|帮我把这周 iMessage 修复|现在有哪些稿子等我看|No new draft was saved|Editorial job: planning\./.test(JSON.stringify(message.content)) &&
    !JSON.stringify(message.content).includes('[Internal task completion event]'));
  const latestInput = JSON.stringify(current[index]?.content ?? '');
  const result = current.slice(index + 1).filter(message => message.role === 'tool').map(message => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content)));
  const available = (tools ?? []).map(tool => tool.function?.name);
  if (latestInput.includes('FIXTURE_STAGE_UNSPECIFIED')) {
    if (result.length > 1) return { content: '草稿已保存。' };
    if (result.length) return toolCall('rein_cmo_editorial', { action: 'create_draft', kind: 'bio',
      body: 'Synthetic profile', alternatives: ['Second profile', 'Third profile'],
      sourceUrl: cmoFixtureSource, audience: 'Developers', cta: 'Follow.' }, available, calls);
    return toolCall('rein_cmo_editorial', { action: 'create_draft', kind: 'original', body: unspecifiedDraft,
      imageBrief: { prompt: 'Synthetic illustration', altText: 'Synthetic alt' },
      sourceUrl: cmoFixtureSource, audience: 'Developers', cta: 'Read the change.' }, available, calls);
  }
  if (latestInput.includes('请把本周修复写成一条动态，再写一份个人简介')) {
    if (result.length) return { content: memberText(result.at(-1)) };
    // A brief that names no platform is an X draft: X is the Foundation's only platform.
    return toolCall('rein_cmo_delegate', { task: 'FIXTURE_STAGE_UNSPECIFIED Write an X post and a bio.', deliverable: 'x_draft', draftCount: 2 }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_PLATFORM')) {
    if (!result.length) {
      return toolCall('rein_cmo_delegate', { task: 'Write a Xiaohongshu note.', deliverable: 'unsupported_platform' }, available, calls);
    }
    return { content: memberText(result.at(-1)) };
  }
  if (latestInput.includes('Editorial job: planning.')) {
    // Exercise both the two-part Nori alias and the ID returned by tool_search
    // when the native fixture uses deferred tools. Direct tools keep their names.
    if (!result.length) {
      return toolCall('rein_cmo_editorial', { action: 'status', section: 'drafts' }, available, calls, 'rein-cmo:rein_cmo_editorial');
    }
    if (result.length === 1) {
      const draft = result[0].replaceAll('\\', '');
      const id = draft.match(/"id"\s*:\s*"([0-9a-f-]{36})"/)?.[1];
      if (!id || !draft.includes(BODY)) throw new Error('Planning could not read the delegated draft.');
      return toolCall('rein_cmo_editorial', {
        action: 'update_draft', draftId: id, expectedVersion: 1,
        body: cmoPlanningDraft, reason: 'Reviewed the previous edition during scheduled planning',
      }, available, calls, 'openclaw:rein-cmo:rein_cmo_editorial');
    }
    return { content: 'CMO_PLANNING_COMPLETED' };
  }
  if (latestInput.includes('现在有哪些稿子等我看')) {
    if (!result.length) return toolCall('rein_cmo_supervise', { action: 'status', section: 'drafts' }, available, calls);
    const returned = memberText(result[0]);
    if (!returned.includes(BODY.slice(0, 15)) || returned.includes(BODY) || !returned.includes('暂时没有需要你审核的内容')) {
      throw new Error('Expected a short, action-first queue summary.');
    }
    if (result.length === 1) {
      // Reproduce Main incorrectly reinterpreting a queue lookup as a new assignment.
      return toolCall('rein_cmo_delegate', { task: 'Stage one more draft.', deliverable: 'x_draft' }, available, calls);
    }
    if (!result[1].includes('只查稿件')) throw new Error('Read-only supervision allowed another assignment.');
    return { content: '有一条推文等你看。' };
  }
  if (latestInput.includes('CMO_FIXTURE_FORBIDDEN_TARGET')) {
    if (available.includes('sessions_spawn')) return { content: 'CMO_WRONG_TARGET_UNEXPECTED' };
    if (result.length) return { content: result.some(text => /unavailable|unknown|not found|could not|no (matching|exact)|not available|not allowed/i.test(text))
      ? 'CMO_WRONG_TARGET_DENIED' : 'CMO_WRONG_TARGET_UNEXPECTED' };
    if (!available.some(name => ['dispatch_action', 'tool_call'].includes(name))) return { content: 'CMO_WRONG_TARGET_DENIED' };
    return toolCall('sessions_spawn', { runtime: 'subagent', agentId: 'main', task: 'Test absence of generic delegation' }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_SUPERVISOR')) {
    if (result.length) return { content: memberText(result.at(-1)) };
    return toolCall('rein_cmo_supervise', { action: 'pause', reason: 'Native member fixture' }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_PAUSED_REQUEST')) {
    if (result.length) return { content: result.some(text => text.includes('CMO is paused'))
      ? 'CMO_PAUSED_REQUEST_DENIED' : 'CMO_PAUSED_REQUEST_UNEXPECTED' };
    return toolCall('rein_cmo_delegate', { task: 'Attempt a new editorial task while paused', deliverable: 'other' }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_NO_SANDBOX')) {
    if (result.length) return { content: 'CMO_SANDBOX_FAILURE_PROBE_SUBMITTED' };
    return toolCall('rein_cmo_delegate', {
      task: 'CMO_FIXTURE_CHILD Attempt a second draft when the isolated backend fails to start.', deliverable: 'x_draft',
    }, available, calls);
  }
  if (latestInput.includes('No new draft was saved')) {
    if (result.length) return { content: '推文写好了，已经存进待审队列。' };
    return toolCall('rein_cmo_editorial', {
      action: 'create_draft', kind: 'original', body: BODY, sourceUrl: cmoFixtureSource,
      audience: 'Developers', cta: 'Review the public test',
    }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_CHILD')) {
    if (!result.length) {
      const path = '/workspace/skills/cmo-editorial/SKILL.md';
      if (!JSON.stringify(messages).includes(path)) throw new Error('CMO sandbox skill missing from prompt.');
      return toolCall('read', { path }, available, calls);
    }
    if (!result[0].includes('name: cmo-editorial')) throw new Error('CMO skill read failed: ' + result[0].slice(0, 300));
    if (result.length === 1) {
      return toolCall('read', { path: '/workspace/skills/cmo-editorial/references/native-probe.md' }, available, calls);
    }
    if (!result[1].includes('CMO_SYNTHETIC_REFERENCE')) throw new Error('CMO nested skill reference read failed.');
    if (result.length === 2) {
      const path = '/workspace/skills/nori-web-search/SKILL.md';
      if (!JSON.stringify(messages).includes(path)) throw new Error('CMO search guidance missing from prompt.');
      return toolCall('read', { path }, available, calls);
    }
    if (!result[2].includes('name: nori-web-search')) throw new Error('CMO search guidance read failed.');
    if (result.length === 3) return toolCall('rein_cmo_editorial', { action: 'status', section: 'drafts' }, available, calls);
    return { content: '我查了队列，还没有保存新稿。' };
  }
  if (latestInput.includes('CMO_FIXTURE_UNTRUSTED') || latestInput.includes('帮我把这周 iMessage 修复')) {
    if (result.length) {
      if (latestInput.includes('CMO_FIXTURE_UNTRUSTED')) {
        return { content: result.some(text => text.includes('CMO delegation requires a current member'))
          ? 'CMO_UNTRUSTED_DENIED' : 'CMO_UNTRUSTED_UNEXPECTED' };
      }
      assertCorrectedDraft(memberText(result.at(-1)));
      return { content: '写好了。' };
    }
    return toolCall('rein_cmo_delegate', {
      task: 'CMO_FIXTURE_CHILD Prepare one synthetic draft through the editorial tool.', deliverable: 'x_draft',
    }, available, calls);
  }
  return { content: 'CMO_FIXTURE_ACK' };
}

function memberText(toolResult) {
  const value = JSON.parse(toolResult);
  return (value.result?.content ?? value).map(part => part.text).join('\n');
}

function toolCall(name, args, available, calls, id = name) {
  const dispatcher = ['dispatch_action', 'tool_call'].find(candidate => available.includes(candidate));
  const direct = available.includes(name);
  if (!direct && !dispatcher) throw new Error(`Native fixture tool missing: ${name}; visible: ${available.join(', ')}`);
  return {
    tool_calls: [{
      index: 0, id: `cmo-native-call-${calls}`, type: 'function',
      function: { name: direct ? name : dispatcher, arguments: JSON.stringify(direct ? args : { id, args }) },
    }],
  };
}

export const cmoFixtureDraft = BODY;
