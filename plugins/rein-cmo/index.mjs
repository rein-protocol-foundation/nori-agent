import {
  CMO_ID, SEARCH_TOOL, DELEGATE_TOOL, EDITORIAL_TOOL, PLUGIN_ID, SUPERVISOR_TOOL, createEditorialRuntime, validatePluginConfig,
} from './runtime.mjs';
import { manualPosts } from './manual-post.mjs';
import { delegateEnvelope, delegateText, supervisionText } from './member-results.mjs';
import { renderCodexImage, renderImage } from './images.mjs';
import { REPLY_REVIEW_MODEL, reviewerId, reviewReply } from './reply-review.mjs';
import { privateWork, workSchema, workDescription } from './private-work.mjs';
import { cmoSearch, firecrawl } from './search.mjs';
import { communityKeys, communityLimit } from './weekly-updates.mjs';
import { CmoError } from './state.mjs';
import { runAction } from './store.mjs';
import { DEVELOPMENT_AUTH_TIMEOUT_MS } from '@rein-protocol/slack-trust/slack-development';
import { projectToolResult } from './tool-results.mjs';
import { unsupportedPlatformText } from './platform-intent.mjs';

const string = { type: 'string', minLength: 1 };
const version = { type: 'integer', minimum: 1 };
const draftFields = {
  title: { ...string, description: 'Required for an article only. Single line, up to 100 characters.' },
  posts: { type: 'array', minItems: 2, items: string, description: 'Ordered thread posts only, each up to 280 weighted characters. Omit body.' },
  body: { ...string, description: 'Required except for threads. 280 weighted characters per post, 160 characters per bio or 25,000 characters per article.' },
  topicReason: { type: ['string', 'null'], maxLength: 240, description: 'One member-facing sentence on why the topic matters. Keep evidence in notes.' },
  notes: { type: ['string', 'null'], description: 'Ranking, evidence and editorial context.' },
  alternatives: { type: ['array', 'null'], maxItems: 10, items: string, description: 'Other versions in ranked order, excluding the top pick.' },
  imageBrief: { type: ['object', 'null'], additionalProperties: false, required: ['prompt'],
    properties: { generate: { type: 'boolean', description: 'Generate a reviewed illustration on save. Set false for a brief only.' }, prompt: string, size: string, altText: string, overlayText: string,
      references: { type: 'array', maxItems: 10, items: string } } },
  sourceUrl: { ...string, description: 'Required except for manual_reply from pasted parent text. Omit a missing X URL for that preview. For pasted text include author and parent text in notes. In Discovery use the exact search result URL and put only the Chinese recommendation in notes.' },
  audience: { ...string, description: 'Required for create_draft. Who should read the post or reply?' },
  cta: { ...string, description: 'Required for create_draft. Describe the intended response or takeaway.' },
  expiresAt: string, scheduledAt: string, sensitive: { type: 'boolean' },
};
const correction = {
  properties: { ...draftFields, draftId: string, expectedVersion: version, reason: string },
  required: ['draftId', 'expectedVersion', 'reason'],
};
const status = {
  properties: {
    section: { type: 'string', description: 'weekly means X experiments only. Never use these sections for newsletter delivery.', enum: ['drafts', 'leads', 'scans', 'runs', 'metrics', 'weekly', 'dueMetrics'] },
    offset: { type: 'integer', minimum: 0, maximum: 200 },
    postId: string,
    accountId: string,
  },
  required: [],
};
const draftHistory = { properties: { draftId: string, expectedVersion: version }, required: ['draftId'] };
const editorialActions = {
  marketing_standards: { properties: {}, required: [] },
  save_marketing_standards: {
    properties: {
      revision: { type: 'integer', minimum: 0 },
      naming: { type: 'string', maxLength: 600 }, voice: { type: 'string', maxLength: 600 },
      style: { type: 'string', maxLength: 600 },
      avoid: { type: 'array', maxItems: 24, items: { type: 'string', maxLength: 60 } },
    },
    required: ['revision'],
  },
  needs_input: { properties: { question: { type: 'string', minLength: 1, maxLength: 800 } }, required: ['question'] },
  status,
  draft_history: draftHistory,
  review_lead: {
    properties: { accountId: string, postId: string, projectUrl: string, projectEvidence: string, skipReason: string },
    required: ['accountId', 'postId'],
  },
  create_draft: {
    properties: { ...draftFields, kind: { type: 'string', enum: ['original', 'trend_reply', 'manual_reply', 'bio', 'article', 'thread'] }, accountId: string, parentPostId: string },
    required: ['kind', 'audience', 'cta'],
  },
  update_draft: correction,
  save_weekly_update: {
    properties: {
      community: { type: 'object', additionalProperties: false, required: communityKeys,
        properties: Object.fromEntries(communityKeys.map(key => [key, { type: 'string', maxLength: communityLimit }])) },
      emailBody: { type: 'string', maxLength: 1600, description: 'One concise, connected English subscriber update. Evidence goes in items only.' },
      gaps: { type: 'string', maxLength: 500 },
      items: { type: 'array', maxItems: 5, items: {
        type: 'object', additionalProperties: false, required: ['date', 'title', 'summary', 'sourceUrl', 'excerpt'],
        properties: { date: string, title: string, summary: string, sourceUrl: string, excerpt: string },
      } },
    },
    required: ['items', 'gaps'],
  },
  weekly_review: {
    properties: { week: string, experiment: string, hypothesis: string, successMeasure: string,
      evidence: { type: 'array', maxItems: 20, items: string }, previousOutcome: string },
    required: ['week', 'experiment', 'hypothesis', 'successMeasure'],
  },
};
const memberStatus = {
  ...status,
  properties: { ...status.properties,
    view: { type: 'string', enum: ['copy', 'details'], description: 'Only for section=drafts. For #N use offset=N-1. Return one full draft or include editorial details on request.' },
    section: { type: 'string', enum: [...status.properties.section.enum, 'account'] } },
};
const supervisionActions = {
  status: memberStatus,
  prepare_correction: { properties: { offset: status.properties.offset }, required: [] },
  draft_history: { properties: { ...draftHistory.properties, originalBody: string }, required: [] },
  correct_draft: { properties: { ...correction.properties, originalBody: string }, required: ['reason'] },
  pause: { properties: { reason: string }, required: ['reason'] },
};

function toolRegistration({ name, label, description, select }) {
  // A member identifies a draft by its displayed wording. Keep the optimistic version
  // check on the host even when Main never sees the internal draft identifiers.
  const observed = new Map();
  return {
    contextVersion: 2,
    create(ctx) {
      // Native tool assembly precedes per-run admission. Scope eligibility only selects the catalog.
      const capability = select(ctx);
      if (!capability) return null;
      const { actions, authorize, onAction } = capability;
      const properties = Object.assign({}, ...Object.values(actions).map(action => action.properties));
      return {
        name, label, description: capability.description ?? description,
        parameters: {
          type: 'object', additionalProperties: false, required: ['action', ...(capability.required ?? [])],
          properties: { ...properties, action: { type: 'string', enum: Object.keys(actions) } },
        },
        async execute(_toolCallId, params, signal) {
          ctx.assertInvocationCurrent();
          const { action, ...args } = params ?? {};
          if (!Object.hasOwn(actions, action)) throw new Error('Invalid CMO editorial action.');
          if (action === 'work') {
            if (!capability.work || Object.keys(args).length !== 1 || !args.work) throw Error('Supply only a private work request.');
            const result = await capability.work(ctx, args.work, signal);
            onAction(ctx, action, result);
            return result;
          }
          const { properties, required } = actions[action];
          const missing = required.filter(key => !Object.hasOwn(args, key));
          if ((['correct_draft', 'update_draft'].includes(action) && !['body', 'title', 'posts'].some(key => Object.hasOwn(args, key))) ||
              Object.keys(args).some(key => !Object.hasOwn(properties, key)) ||
              missing.length) {
            if (action === 'save_weekly_update') throw new Error('Provide action, items and gaps. Use an empty string for no gaps. Omit week and unsupported fields.');
            if (action === 'create_draft' && missing.length) throw new Error('Missing create_draft fields: ' + missing.join(', ') + '.');
            throw new Error('Invalid fields for the CMO editorial action.');
          }
          ctx.assertInvocationCurrent();
          if ((action === 'status' || action === 'prepare_correction') && (
            (args.section !== undefined && !properties.section?.enum.includes(args.section)) ||
            (args.view !== undefined && (args.section !== 'drafts' || !properties.view?.enum.includes(args.view))) ||
            (args.offset !== undefined && (!Number.isInteger(args.offset) || args.offset < 0 || args.offset > 200)) ||
            ((args.postId !== undefined || args.accountId !== undefined) &&
              (args.section !== 'leads' || typeof args.postId !== 'string' || typeof args.accountId !== 'string'))
          )) throw new Error('Invalid CMO status view.');
          const caller = await authorize(ctx, action);
          if (!caller) throw new Error('CMO editorial authority is no longer available.');
          ctx.assertInvocationCurrent();
          if (caller.video) throw new Error('Video planning cannot access the editorial queue.');
          const member = name === SUPERVISOR_TOOL;
          // A verification probe can only replay this run's committed receipt. Never query the social queue.
          if (caller.job === 'weekly_updates' && caller.weeklyReceipt && action === 'status' &&
              args.section === 'weekly' && Object.keys(args).length === 1) {
            return { content: [{ type: 'text', text: JSON.stringify(caller.weeklyReceipt) }], details: { ...caller.weeklyReceipt } };
          }
          if ((caller.job === 'weekly_updates') !== (action === 'save_weekly_update')) {
            throw new Error('Weekly email drafting requires its own scheduled run.');
          }
          if (['originals', 'discovery'].includes(caller.job)) {
            if (action === 'status') {
              if (args.section && args.section !== 'drafts') throw new Error('Scheduled writers may only inspect drafts.');
              args.section = 'drafts';
            } else if (!['create_draft', 'update_draft', 'draft_history'].includes(action)) {
              throw new Error('Scheduled writers may only inspect or write drafts.');
            }
          }
          const scope = JSON.stringify([caller.dbPath, caller.actor.id, ctx.sessionKey, ctx.sessionId, ctx.runId]);
          if (member && ['draft_history', 'correct_draft'].includes(action)) {
            if (args.originalBody !== undefined) {
              if (args.draftId || (action === 'correct_draft' && args.expectedVersion !== undefined)) throw new Error('Choose one way to identify the draft.');
              const matches = (observed.get(scope) ?? []).filter(row => row.body === args.originalBody);
              if (matches.length !== 1) throw new Error('请先查看稿件，选出正文唯一匹配的一篇。');
              args.draftId = matches[0].id;
              if (action === 'correct_draft') args.expectedVersion = matches[0].version;
              delete args.originalBody;
            }
            if (!args.draftId || (action === 'correct_draft' && !args.expectedVersion)) {
              throw new Error('请使用刚查看的原稿全文来选定稿件。');
            }
          }
          const operation = action === 'prepare_correction' ? 'status' : action;
          if (action === 'prepare_correction') args.section = 'drafts';
          let raw;
          try {
            raw = runAction(caller.dbPath, operation, args, caller.actor);
            if (operation === 'create_draft') capability.rememberPreview?.(ctx, args, { saved: true });
          } catch (error) {
            if (!member && operation === 'create_draft' && error instanceof CmoError && error.code === 'invalid_input') {
              capability.rememberPreview?.(ctx, args);
            }
            if (!member || !(error instanceof CmoError)) throw error;
            const message = error.code === 'version_conflict' ? '稿件已被修改，请重新查看正文。' :
              error.code === 'publication_locked' ? '稿件的发布状态已锁定，无法修改。' : '这次操作没有完成，请核对稿件或队列状态。';
            return { content: [{ type: 'text', text: message }], details: { status: 'failed', errorCode: error.code } };
          }
          if (args.imageBrief && args.imageBrief.generate !== false &&
              ['create_draft', 'update_draft'].includes(operation) && caller.actor.id.startsWith('cmo-run:')) {
            raw = await capability.illustrate(ctx, caller, raw, signal);
          }
          if (['original', 'trend_reply', 'manual_reply'].includes(raw?.kind) && capability.reviewReply &&
              ['create_draft', 'update_draft', 'correct_draft'].includes(operation)) {
            raw = await capability.reviewReply(ctx, caller, raw, signal, () => authorize(ctx, action));
          }
          const projected = projectToolResult(operation, raw, args);
          const result = onAction?.(ctx, operation, projected) ?? projected;
          if (member) {
            if (operation === 'status' && (!args.section || args.section === 'drafts')) {
              if (!observed.has(scope) && observed.size >= 128) observed.delete(observed.keys().next().value);
              const offset = args.offset || 0;
              observed.set(scope, raw.drafts.slice(offset, offset + (args.section ? 5 : 2))
                .map(({ id, version, body }) => ({ id, version, body })));
            }
            const render = language => supervisionText(action, args, raw, result, language);
            // A lookup used as background evidence must not replace the answer to another question.
            const queue = action === 'correct_draft' || (caller.queueRequested !== false &&
              action === 'status' && (!args.section || args.section === 'drafts'));
            const text = queue ? capability.rememberMemberReply(ctx, render) : render();
            return { content: [{ type: 'text', text }], details: result };
          }
          return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result };
        },
      };
    },
  };
}

export default {
  id: PLUGIN_ID,
  name: 'Nori editorial operations',
  register(api) {
    validatePluginConfig(api.pluginConfig);
    const currentHostConfig = () => api.runtime.config.current() ?? api.config;
    const currentConfig = () => {
      const { plugins } = currentHostConfig();
      const entry = plugins?.entries?.[PLUGIN_ID];
      if (!entry?.enabled || plugins.enabled === false || plugins.deny?.includes(PLUGIN_ID) ||
          (plugins.allow?.length && !plugins.allow.includes(PLUGIN_ID))) return undefined;
      return validatePluginConfig(entry.config);
    };
    const memberWorkerSandboxed = sessionKey => {
      const config = currentHostConfig();
      const agent = config.agents?.entries?.[CMO_ID];
      if (agent?.sandbox?.mode !== 'all' || agent.sandbox.scope !== 'session' ||
          agent.sandbox.workspaceAccess !== 'ro') return false;
      // Embedded attempts may omit the sandbox handle from before_agent_run. Ask the
      // public SDK how the host resolves the current CMO session's workspace authority.
      const authority = api.runtime.sandbox?.resolveWorkspaceAuthority({ config, agentId: CMO_ID, sessionKey });
      return authority?.sandboxed === true && authority.workspaceAccess === 'ro';
    };
    const dispatchTrace = async () => {
      const { createDiagnosticTraceContextFromActiveScope } = await import('openclaw/plugin-sdk/diagnostic-runtime');
      return createDiagnosticTraceContextFromActiveScope();
    };
    const getInvestigator = () => process[Symbol.for('rein.task.return-investigations')]?.get(api.runtime.state?.resolveStateDir());
    const cards = manualPosts(currentConfig, currentHostConfig);
    const runtime = createEditorialRuntime({ marketingOwner: cards.marketingOwner, reviewParent: cards.reviewParent, currentHostTools: () => currentHostConfig().agents?.entries?.[CMO_ID]?.tools?.allow ?? [],
      getInvestigator, dispatchTrace, currentConfig, memberWorkerSandboxed, media: api.runtime.channel?.media, subagent: api.runtime.subagent, system: api.runtime.system, session: api.runtime.agent?.session, runAction, warn: message => api.logger.warn(message) });
    api.on('before_dispatch', cards.beforeDispatch, { priority: 940, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 4000 });
    let cardTimer;
    const deliverCard = () => cards.deliver().catch(() => api.logger.warn('CMO card delivery failed. Check manual_cards and Slack before retrying.'));
    let recoveryTimer;
    let recovering = false;
    async function checkInterruptedReturns() {
      if (recovering) return;
      recovering = true;
      try { await runtime.recoverReturns(); }
      catch { api.logger.warn('CMO could not reconcile interrupted thread returns.'); }
      finally { recovering = false; }
    }
    api.registerService?.({
      id: 'rein-cmo-thread-returns',
      start() {
        cardTimer = setInterval(deliverCard, 30000);
        cardTimer.unref();
        void deliverCard();
        recoveryTimer = setInterval(checkInterruptedReturns, 5 * 60000);
        recoveryTimer.unref();
        void checkInterruptedReturns();
      },
      stop() { clearInterval(cardTimer); clearInterval(recoveryTimer); },
    });
    api.on('before_tool_call', runtime.beforeToolCall, { priority: 950, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 1000 });
    api.on('after_tool_call', runtime.afterToolCall);
    api.on('subagent_spawned', runtime.subagentSpawned);
    api.on('before_agent_run', runtime.beforeAgentRun, { priority: 950, timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 6500 });
    api.on('reply_dispatch', async (event, context) => {
      // Record ordinary ingress synchronously when no diagnostic lookup is needed.
      if (context?.dispatchKind !== 'acp') await runtime.replyDispatch(event);
      if (currentConfig()) return cards.weeklyDispatch(event, context);
    }, { eligibleDispatchKinds: ['agent', 'acp'], timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 6500 });
    api.on('before_agent_finalize', runtime.beforeAgentFinalize);
    api.on('reply_payload_sending', runtime.finalPayload);
    api.on('message_sending', runtime.messageSending);
    api.on('message_sent', runtime.messageSent);
    api.on('model_call_started', runtime.modelCallStarted);
    api.on('llm_output', runtime.llmOutput);
    api.on('before_prompt_build', (event, ctx) => runtime.returnPrompt(event, ctx) ?? runtime.inputPrompt(event, ctx),
      { timeoutMs: DEVELOPMENT_AUTH_TIMEOUT_MS + 4000 });
    const unsubscribe = api.runtime.events.onAgentEvent(runtime.executionSettled);
    if (api.lifecycle.onDispose) api.lifecycle.onDispose(unsubscribe);
    else api.lifecycle.registerRuntimeLifecycle({ id: PLUGIN_ID, dispose: unsubscribe });

    function memberDelegateResult(ctx, result) {
      const render = language => delegateText(result, language);
      if (['completed', 'failed', 'needs_input'].includes(result.status)) {
        const envelope = delegateEnvelope(result);
        result = { ...result, ...envelope };
      }
      const text = result.drafts?.length || result.deliverable || result.status === 'failed' || result.status === 'needs_input'
        ? runtime.rememberMemberReply(ctx, render, undefined, result.drafts, undefined, result.standardsUpdate === undefined && result.outcome === 'completed') : render();
      return { content: [{ type: 'text', text }], details: result };
    }
    api.registerTool(cmoSearch(currentHostConfig, runtime.editorialCaller, params => api.runtime.webSearch.search(params),
      { warn: message => api.logger.warn(message) }),
      { names: [SEARCH_TOOL], optional: true });
    async function illustrate(ctx, caller, draft, signal) {
      const { imageProviderStore: store, codexImageSocket: socket } = currentConfig() ?? {};
      const failed = imageFailure => {
        try {
          runAction(caller.dbPath, 'record_image_failure', { draftId: draft.id, expectedVersion: draft.version },
            { ...caller.actor, imageFailure });
        } catch {
          api.logger.warn('CMO could not record the image failure for this edition.');
        }
        return draft;
      };
      if (!store && !socket) return failed('disabled');
      if (!runtime.reserveImage(ctx)) return failed('limit');
      const timeout = AbortSignal.timeout(socket ? 195000 : 120000);
      const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const reviewedImage = socket ? await renderCodexImage(socket, draft.imageBrief, deadline, caller.dbPath) :
          await renderImage(store, draft.imageBrief, deadline, {
            dbPath: caller.dbPath,
            generateImage: params => api.runtime.imageGeneration.generate(params),
          });
        const current = await runtime.editorialCaller(ctx);
        ctx.assertInvocationCurrent();
        signal?.throwIfAborted();
        if (current?.dbPath !== caller.dbPath || current.actor.id !== caller.actor.id ||
            currentConfig()?.imageProviderStore !== store || currentConfig()?.codexImageSocket !== socket) throw new Error('Assignment changed.');
        return runAction(current.dbPath, 'attach_reviewed_image', { draftId: draft.id, expectedVersion: draft.version },
          { ...current.actor, reviewedImage });
      } catch (error) {
        signal?.throwIfAborted();
        ctx.assertInvocationCurrent();
        const current = await runtime.editorialCaller(ctx);
        if (current?.dbPath !== caller.dbPath || current.actor.id !== caller.actor.id) return draft;
        if (timeout.aborted || error?.name === 'TimeoutError') return failed('timeout');
        if (error?.status === 429 || ['rate_limit_exceeded', 'insufficient_quota', 'image_rate_limited'].includes(error?.code)) return failed('limit');
        return failed(error?.code === 'image_review_failed' && !socket ? 'review' : 'unavailable');
      }
    }
    async function reviewEdition(ctx, caller, draft, signal, reauthorize) {
      const provider = () => currentConfig()?.reviewProviderStore ?? currentConfig()?.imageProviderStore;
      const store = provider();
      const model = currentConfig()?.reviewModel ?? REPLY_REVIEW_MODEL;
      if (!store) return draft;
      const timeout = AbortSignal.timeout(60000);
      try {
        const lead = draft.parentPostId && runAction(caller.dbPath, 'status',
          { section: 'leads', accountId: draft.accountId, postId: draft.parentPostId }, caller.actor).leads[0];
        const guidance = runAction(caller.dbPath, 'marketing_standards', {}, { role: 'operator', id: 'review' });
        const review = await reviewReply(store, draft, lead, signal ? AbortSignal.any([signal, timeout]) : timeout, { model, guidance, dbPath: caller.dbPath });
        const current = await reauthorize();
        ctx.assertInvocationCurrent();
        signal?.throwIfAborted();
        if ((currentConfig()?.reviewModel ?? REPLY_REVIEW_MODEL) !== model || provider() !== store || current?.dbPath !== caller.dbPath || current.actor.id !== caller.actor.id) throw new Error('Assignment changed.');
        return runAction(current.dbPath, 'record_reply_review', { draftId: draft.id, expectedVersion: draft.version },
          { role: 'operator', id: reviewerId(model), replyReview: review, manualRoute: cards.route(current.cardChannel) });
      } catch (error) {
        api.logger.warn('CMO retained unapproved copy: ' +
          (error instanceof CmoError ? error.code : 'reply_review_failed'));
        signal?.throwIfAborted();
        ctx.assertInvocationCurrent();
        return draft;
      }
    }
    const work = privateWork({
      authorize: runtime.workCaller,
      search: async (query, signal, assertCurrent) => {
        const host = currentHostConfig();
        if (host.tools?.web?.search?.enabled === false ||
            !host.agents?.entries?.[CMO_ID]?.tools?.allow?.includes(SEARCH_TOOL)) throw Error();
        return (await firecrawl(host, params => api.runtime.webSearch.search(params),
          { query, count: 5 }, signal, assertCurrent)).result;
      },
      complete: runtime.analyze,
    });
    api.registerTool(toolRegistration({
      name: EDITORIAL_TOOL,
      label: 'CMO editorial queue',
      description: 'Read marketing_standards for copy preferences. Only on a marketing_standards assignment, save_marketing_standards with revision and changed fields (naming, voice, style, avoid). For private member assignments only, use action=work if listed. ' + workDescription + ' For a member assignment blocked on a missing fact, call needs_input with one concrete question and end the turn. Inspect the offline editorial queue (status; choose section and offset or find a lead by accountId and postId) and read one exact draft version (draft_history). Associate or skip a source post (review_lead), save one create_draft per requested post, bio, article or whole thread in order (kind=bio for profile copy, original for a pinned post), revise it by expected version and reason (update_draft), or record a weekly experiment (weekly_review).',
      select: ctx => ctx.agentId === CMO_ID
        ? { ...(runtime.weeklyRun(ctx) ? {
            actions: { save_weekly_update: editorialActions.save_weekly_update },
            required: editorialActions.save_weekly_update.required,
            description: 'Save the Foundation email and community drafts once with items and gaps. The receipt is final. Return NO_REPLY immediately.',
          } : ctx.sessionKey?.startsWith('agent:cmo-nori:subagent:') && currentConfig()?.manualPostChannelId
            ? { actions: { ...editorialActions, work: { properties: { work: workSchema }, required: ['work'] } }, work }
            : { actions: editorialActions }), illustrate, reviewReply: reviewEdition,
          authorize: runtime.editorialCaller, rememberPreview: runtime.rememberPreview, onAction: runtime.editorialActionCompleted }
        : undefined,
    }), { names: [EDITORIAL_TOOL], optional: true });
    api.registerTool({
      contextVersion: 2,
      create(ctx) {
        const scope = runtime.slackSupervisorCandidate(ctx);
        if (!scope) return null;
        const marketing = scope.channelId === currentConfig()?.manualPostChannelId;
        const deliverables = ['x_draft', 'other', 'unsupported_platform', ...(marketing ? ['marketing_standards'] : [])];
        return {
          name: DELEGATE_TOOL, label: 'Delegate editorial work to CMO Nori',
          description: (marketing ? 'For explicit ongoing marketing rules or standards changes (更新营销规范、品牌命名、以后文案), use deliverable=marketing_standards. Confirm only with a saved revision. ' + workDescription + ' Call with work alone. For company research, search public non-X sources then give excerpts to work.action=subagent for fact checking before drafting. ' : '') + 'For actual reminders call automations directly. For 视频运营, video planning and performance reviews use other even across platforms. Social media writing for the Foundation. X is its only platform, so every post, thread, Article or reply is an X draft; never ask the member which platform. Call once with task and deliverable; CMO checks the queue itself. Covers 写条推、发个动态、写评论、选题、内容日历、活动策划、社媒复盘, posts, threads, replies, campaigns and performance reviews. Delegate once even when the member does not mention CMO. Leave the writing to CMO. Explain questions and objections directly without drafting. For queue, progress, explicit corrections and pause use rein_cmo_supervise. For needs_input, send a verified answer as supplement with the original question, or ask the member in the original thread. Relay verified results and requested copy in the original thread. Keep internal tracking fields out of member replies.',
          parameters: {
            type: 'object', additionalProperties: false,
            oneOf: [{ required: ['task', 'deliverable'] }, { required: ['supplement'] }, ...(marketing ? [{ required: ['work'] }] : [])],
            properties: { ...(marketing ? { work: workSchema } : {}), supplement: { type: 'string', minLength: 1, maxLength: 8000 },
              question: { type: 'string', minLength: 1, maxLength: 800 },
              draftCount: { type: 'integer', minimum: 1, description: 'Number of distinct requested drafts. For partner announcements (联动 / 商务合作), request 2 by default: a direct reply and a standalone post with marketing advice in topicReason. Honor explicit limits. For three standalone posts use 3. One thread or article counts as 1. For a bio and a pinned post with alternatives use 2.' },
              task: { type: 'string', minLength: 1, maxLength: 8000 }, deliverable: { type: 'string', enum: deliverables, description: 'Choose x_draft for any new bio, post, thread or reply, including a brief that names no platform. Choose other for a non-drafting task such as planning or a performance review. Choose unsupported_platform only when the member asks for copy to publish on a platform other than X; the member is told only X is supported for now.' } },
          },
          async execute(_toolCallId, params, signal) {
            if (marketing && params?.work && Object.keys(params).length === 1) return work(ctx, params.work, signal);
            if (params?.supplement !== undefined) {
              if (Object.keys(params).some(key => !['supplement', 'question'].includes(key)) ||
                  typeof params.supplement !== 'string' || (params.question !== undefined &&
                  (typeof params.question !== 'string' || !params.question.trim() || params.question.length > 800))) {
                throw new Error('Supply only the missing information and its original question.');
              }
              ctx.assertInvocationCurrent();
              const result = await runtime.delegateSlack(ctx, params.supplement, request => api.runtime.subagent.run(request),
                'other', { question: params.question });
              return memberDelegateResult(ctx, result);
            }
            if (Object.keys(params ?? {}).some(key => !['task', 'deliverable', 'draftCount'].includes(key)) || typeof params?.task !== 'string' ||
                (params.draftCount !== undefined && (params.deliverable !== 'x_draft' ||
                  !Number.isSafeInteger(params.draftCount) || params.draftCount < 1)) ||
                ![undefined, ...deliverables].includes(params.deliverable)) {
              throw new Error('Supply a CMO editorial task.');
            }
            ctx.assertInvocationCurrent();
            if (params.deliverable === 'unsupported_platform' && !runtime.videoTurn(ctx)) {
              const text = runtime.rememberMemberReply(ctx, unsupportedPlatformText);
              return { content: [{ type: 'text', text }], details: { status: 'unsupported_platform', platform: 'x' } };
            }
            const result = await runtime.delegateSlack(ctx, params.task, request => api.runtime.subagent.run(request),
              params.deliverable, undefined, params.draftCount);
            return memberDelegateResult(ctx, result);
          },
        };
      },
    }, { names: [DELEGATE_TOOL], optional: true });
    api.registerTool(toolRegistration({
      name: SUPERVISOR_TOOL,
      label: 'CMO supervision',
      description: 'X editorial queue only. Never use for subscriber emails, weekly updates or task provenance. Queue or progress question: call action=status with no other fields. It returns action items and progress. For show #N use status section=drafts view=copy offset=N-1. Only for explicit notes or alternatives use view=details. Stop after the requested view. When a delegate receipt schedules a return, end that turn after acknowledging it. Questions about reasoning or challenges to a claim are read-only. Answer directly. Only use correct_draft for an explicit edit request and pause for a requested stop. When asked both why and to revise, answer why first, then append the complete returned text unchanged. For a requested correction start with prepare_correction, then pass the selected full originalBody to correct_draft. For history use prepare_correction and select originalBody from that page and pass expectedVersion for a particular edition. For account binding or last collection use status with section=account. Every draft is for X, the only platform; the owner manually publishes all posts and replies. Return saved copy via Slack.',
      select: ctx => runtime.supervisorCandidate(ctx)
        ? { actions: supervisionActions, reviewReply: reviewEdition, rememberMemberReply: runtime.rememberMemberReply, authorize: runtime.supervisorCaller }
        : undefined,
    }), { names: [SUPERVISOR_TOOL], optional: true });
  },
};
