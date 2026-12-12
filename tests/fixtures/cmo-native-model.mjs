import { completionCheckReply } from './slack-task-loop-model-input.mjs';

const BODY = '这周修好了 iMessage 测试里的一处重复回复。开发者可以用示例消息检查结果。';
export const cmoPlanningDraft = 'Revised synthetic access-control result for the planning job';

export function cmoNativeModel({ messages, tools }, calls) {
  const finished = completionCheckReply(messages);
  if (finished) return { content: finished };
  const lastFinal = messages.findLastIndex(message => message.role === 'assistant' && !message.tool_calls?.length);
  const current = messages.slice(lastFinal + 1);
  const index = current.findLastIndex(message => message.role === 'user' &&
    /CMO_FIXTURE_(UNTRUSTED|CHILD|FORBIDDEN_TARGET|SUPERVISOR|PAUSED_REQUEST|NO_SANDBOX)|帮我把这周 iMessage 修复|现在有哪些稿子等我看|Editorial job: planning\./.test(JSON.stringify(message.content)) &&
    !JSON.stringify(message.content).includes('[Internal task completion event]'));
  const latestInput = JSON.stringify(current[index]?.content ?? '');
  const result = current.slice(index + 1).filter(message => message.role === 'tool').map(message => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content)));
  const available = (tools ?? []).map(tool => tool.function?.name);
  if (latestInput.includes('Editorial job: planning.')) {
    if (!result.length) {
      return toolCall('rein_cmo_editorial', { action: 'status', section: 'drafts' }, available, calls);
    }
    if (result.length === 1) {
      const draft = result[0].replaceAll('\\', '');
      const id = draft.match(/"id"\s*:\s*"([0-9a-f-]{36})"/)?.[1];
      if (!id || !draft.includes(BODY)) throw new Error('Planning could not read the delegated draft.');
      return toolCall('rein_cmo_editorial', {
        action: 'update_draft', draftId: id, expectedVersion: 1,
        body: cmoPlanningDraft, reason: 'Reviewed the previous edition during scheduled planning',
      }, available, calls);
    }
    return { content: 'CMO_PLANNING_COMPLETED' };
  }
  if (latestInput.includes('现在有哪些稿子等我看')) {
    if (!result.length) return toolCall('rein_cmo_supervise', { action: 'status', section: 'drafts' }, available, calls);
    const preview = result.at(-1).replaceAll('\\', '').match(/"bodyPreview"\s*:\s*"([^"]+)"/)?.[1];
    if (!preview) throw new Error('Supervision did not return a saved draft.');
    return { content: '有一条推文等你看。' + preview };
  }
  if (latestInput.includes('CMO_FIXTURE_FORBIDDEN_TARGET')) {
    if (available.includes('sessions_spawn')) return { content: 'CMO_WRONG_TARGET_UNEXPECTED' };
    if (result.length) return { content: result.some(text => /unavailable|unknown|not found|could not|no (matching|exact)|not available|not allowed/i.test(text))
      ? 'CMO_WRONG_TARGET_DENIED' : 'CMO_WRONG_TARGET_UNEXPECTED' };
    if (!available.some(name => ['dispatch_action', 'tool_call'].includes(name))) return { content: 'CMO_WRONG_TARGET_DENIED' };
    return toolCall('sessions_spawn', { runtime: 'subagent', agentId: 'main', task: 'Test absence of generic delegation' }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_SUPERVISOR')) {
    if (result.length) return { content: result.some(text => /"paused"\s*:\s*true/.test(text.replaceAll('\\', '')))
      ? 'CMO_SUPERVISION_PAUSED' : 'CMO_SUPERVISION_UNEXPECTED' };
    return toolCall('rein_cmo_supervise', { action: 'pause', reason: 'Native member fixture' }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_PAUSED_REQUEST')) {
    if (result.length) return { content: result.some(text => text.includes('CMO is paused'))
      ? 'CMO_PAUSED_REQUEST_DENIED' : 'CMO_PAUSED_REQUEST_UNEXPECTED' };
    return toolCall('rein_cmo_delegate', { task: 'Attempt a new editorial task while paused' }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_NO_SANDBOX')) {
    if (result.length) return { content: 'CMO_SANDBOX_FAILURE_PROBE_SUBMITTED' };
    return toolCall('rein_cmo_delegate', {
      task: 'CMO_FIXTURE_CHILD Attempt a second draft when the isolated backend fails to start.',
    }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_CHILD')) {
    if (result.length) return { content: '推文写好了，已经存进待审队列。' };
    return toolCall('rein_cmo_editorial', {
      action: 'create_draft', kind: 'original', body: BODY, sourceUrl: 'https://public.example.invalid/fixture',
      audience: 'Developers', cta: 'Review the public test',
    }, available, calls);
  }
  if (latestInput.includes('CMO_FIXTURE_UNTRUSTED') || latestInput.includes('帮我把这周 iMessage 修复')) {
    if (result.length) {
      if (latestInput.includes('CMO_FIXTURE_UNTRUSTED')) {
        return { content: result.some(text => text.includes('CMO delegation requires a current member'))
          ? 'CMO_UNTRUSTED_DENIED' : 'CMO_UNTRUSTED_UNEXPECTED' };
      }
      const returned = result.at(-1).replaceAll('\\', '');
      const body = returned.match(/"body"\s*:\s*"([^"]+)"/)?.[1];
      const summary = returned.match(/"summary"\s*:\s*"([^"]+)"/)?.[1];
      if (!/"status"\s*:\s*"completed"/.test(returned) || !body || !summary) {
        throw new Error('Main did not receive the completed run, its final summary and saved draft body.');
      }
      return { content: summary + '\n\n' + body };
    }
    return toolCall('rein_cmo_delegate', {
      task: 'CMO_FIXTURE_CHILD Prepare one synthetic draft through the editorial tool.',
    }, available, calls);
  }
  return { content: 'CMO_FIXTURE_ACK' };
}

function toolCall(name, args, available, calls) {
  const dispatcher = ['dispatch_action', 'tool_call'].find(candidate => available.includes(candidate));
  const direct = available.includes(name);
  if (!direct && !dispatcher) throw new Error(`Native fixture tool missing: ${name}; visible: ${available.join(', ')}`);
  return {
    tool_calls: [{
      index: 0, id: `cmo-native-call-${calls}`, type: 'function',
      function: { name: direct ? name : dispatcher, arguments: JSON.stringify(direct ? args : { id: name, args }) },
    }],
  };
}

export const cmoFixtureDraft = BODY;
