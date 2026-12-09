import assert from 'node:assert/strict';
import test from 'node:test';
import presentation from '../plugins/rein-reply-presentation/index.mjs';
import { answerBeforeCompletionCheck, COMPLETION_CHECK_TYPE, createCompletionCheckAnswers }
  from '../plugins/rein-reply-presentation/completion-check-answer.mjs';

const runId = 'fixture-run';
const ANSWER = ['Tonight\'s event is Fixture Demo Night, hosted by Example Salon.', '',
  '- Time: 6:00–8:30 PM', '- Place: Example AI Center, 100 Example St, Suite 500',
  '- Agenda: check-in at 6:00, welcome at 6:20, eight demos at 6:30, networking at 7:30', '',
  'Enjoy the evening!'].join('\n');
const STATUS = 'The event details are ready. Tell me if you need anything else.';
const user = text => ({ role: 'user', content: text });
const assistant = (text, stopReason = 'stop', run = runId) =>
  ({ role: 'assistant', content: [{ type: 'text', text }], stopReason, __openclaw: { runId: run } });
const call = name => ({ role: 'assistant', content: [{ type: 'toolCall', name, arguments: {} }], stopReason: 'toolUse',
  __openclaw: { runId } });
const result = name => ({ role: 'toolResult', toolName: name, content: [{ type: 'text', text: 'ok' }], __openclaw: { runId } });
const check = { role: 'custom', customType: COMPLETION_CHECK_TYPE, display: false,
  content: 'Continue unfinished work from the current results. If nothing can advance, don’t repeat the status.' };
const context = { role: 'custom', customType: 'openclaw.runtime-context', content: 'context' };

// The 2026-12-08 iMessage sequence: tool work, the answer, the native check, a status-only reply.
const incident = () => [user('Find tonight\'s event.'), context, call('web_search'), result('web_search'),
  call('web_fetch'), result('web_fetch'), assistant(ANSWER), check, assistant(STATUS)];
const finalize = messages => ({ runId, lastAssistantMessage: STATUS, messages });
const agentCtx = { runId, channel: 'photon', sessionKey: 'agent:main:photon:default:direct:+15550000000' };
const sendCtx = { channelId: 'photon', runId };
const final = text => ({ kind: 'final', channel: 'photon', runId, payload: { text } });

test('a status-only reply to the completion check is replaced by the earlier answer', () => {
  const hooks = createCompletionCheckAnswers({ channels: ['photon'] });
  assert.equal(hooks.beforeAgentFinalize(finalize(incident()), agentCtx), undefined, 'native finalization is unchanged');
  assert.deepEqual(hooks.replyPayloadSending(final(STATUS), sendCtx), { payload: { text: ANSWER } });
  // A further text chunk of the same status reply is withheld; the answer was already sent.
  assert.equal(hooks.replyPayloadSending(final('more status'), sendCtx).cancel, true);
});

test('the native final reply stands whenever the check advanced work or no check ran', () => {
  const cases = {
    'tool work after the check': [...incident().slice(0, -1), call('web_fetch'), result('web_fetch'), assistant('Added the RSVP link.')],
    'no completion check': incident().filter(message => message !== check),
    'a human message after the check': [...incident(), user('Thanks'), assistant('You are welcome.')],
    'silent earlier answer': incident().with(6, assistant('NO_REPLY')),
    'earlier answer from another run': incident().with(6, assistant(ANSWER, 'stop', 'older-run')),
    'earlier reply stopped for length': incident().with(6, assistant(ANSWER, 'length')),
    'check reply identical to the answer': incident().with(8, assistant(ANSWER)),
    'check reply not yet finished': incident().with(8, assistant(STATUS, 'toolUse')),
  };
  for (const [name, messages] of Object.entries(cases))
    assert.equal(answerBeforeCompletionCheck(finalize(messages)), undefined, name);
  assert.equal(answerBeforeCompletionCheck(finalize(incident())), ANSWER);
});

test('only a status-only reply is dropped; a correction or addition follows the earlier answer', () => {
  const after = text => answerBeforeCompletionCheck(finalize(incident().with(8, assistant(text))));
  for (const status of ['活动信息已经整理好了。如果还需要别的，随时跟我说；祝你今晚玩得开心！',
    'Everything is ready; the 6:00 start and the 100 Example St address are above.'])
    assert.equal(after(status), ANSWER, status);
  for (const extra of ['Correction: it starts at 7:00 PM, not 6:00.', '更正：活动在明天举行。',
    'The RSVP page is https://example.test/rsvp.', 'Actually it is on the fifth floor.'])
    assert.equal(after(extra), `${ANSWER}\n\n${extra}`, extra);
  // A reply that restates a complete (here corrected) answer is delivered unchanged.
  assert.equal(after(ANSWER.replace('6:00', '7:00') + ' Doors open early.'), undefined);
});

test('only configured channels, matching runs and text-only finals are changed', () => {
  const hooks = createCompletionCheckAnswers({ channels: ['photon'] });
  hooks.beforeAgentFinalize(finalize(incident()), { ...agentCtx, channel: 'slack' });
  assert.equal(hooks.replyPayloadSending(final(STATUS), sendCtx), undefined, 'slack turn was not recorded');

  hooks.beforeAgentFinalize(finalize(incident()), agentCtx);
  assert.equal(hooks.replyPayloadSending({ ...final(STATUS), channel: 'slack' }, { channelId: 'slack', runId }), undefined);
  assert.equal(hooks.replyPayloadSending({ ...final(STATUS), runId: 'other-run' }, { ...sendCtx, runId: 'other-run' }), undefined);
  assert.equal(hooks.replyPayloadSending({ ...final(STATUS), kind: 'tool' }, sendCtx), undefined);
  assert.equal(hooks.replyPayloadSending({ ...final(STATUS), payload: { text: STATUS, mediaUrl: 'https://example.test/a.png' } }, sendCtx), undefined);
  assert.deepEqual(hooks.replyPayloadSending(final(STATUS), sendCtx), { payload: { text: ANSWER } });

  const mismatched = createCompletionCheckAnswers({ channels: ['photon'] });
  mismatched.beforeAgentFinalize(finalize(incident()), { ...agentCtx, runId: 'other-run' });
  assert.equal(mismatched.replyPayloadSending(final(STATUS), sendCtx), undefined);
});

test('an answer already streamed as a block is not sent a second time', () => {
  const hooks = createCompletionCheckAnswers({ channels: ['photon'] });
  assert.equal(hooks.replyPayloadSending({ kind: 'block', channel: 'photon', runId, payload: { text: ANSWER } }, sendCtx), undefined);
  hooks.beforeAgentFinalize(finalize(incident()), agentCtx);
  assert.equal(hooks.replyPayloadSending(final(STATUS), sendCtx), undefined);
});

test('recorded answers expire', () => {
  let now = 0;
  const hooks = createCompletionCheckAnswers({ channels: ['photon'], clock: () => now, keepMs: 1000 });
  hooks.beforeAgentFinalize(finalize(incident()), agentCtx);
  now = 5000;
  hooks.beforeAgentFinalize({ runId: 'later', messages: [] }, { ...agentCtx, runId: 'later' });
  assert.equal(hooks.replyPayloadSending(final(STATUS), sendCtx), undefined);
});

test('the plugin registers the completion-check hooks only for configured channels', () => {
  const register = (pluginConfig, channels = {}) => {
    const hooks = [];
    presentation.register({ config: { channels }, pluginConfig, on: name => hooks.push(name) });
    return hooks;
  };
  assert.deepEqual(register(undefined), []);
  assert.deepEqual(register({ keepAnswerAfterCompletionCheck: { channels: [] } }, { slack: {} }), ['message_sending']);
  assert.deepEqual(register({ keepAnswerAfterCompletionCheck: { channels: ['photon'] } }),
    ['before_agent_finalize', 'reply_payload_sending']);
});
