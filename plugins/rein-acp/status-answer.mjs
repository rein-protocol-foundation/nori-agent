import { slackStatusQuestion } from '@rein-protocol/slack-trust/status-question';
import { localDate } from './self-status.mjs';
import { DISPATCH_TOOL_NAMES } from './tool-envelope.mjs';

function jsonContent(result) {
  const text = result?.content?.[0]?.text;
  if (typeof text !== 'string' || text.length > 256_000) return;
  try { return JSON.parse(text); } catch { return; }
}

// Dispatch details can be truncated in the transcript. In that case the host retains
// the same structured result in the public tool's JSON text block.
function statusEvidence(message) {
  let result = message, name = message.toolName;
  if (DISPATCH_TOOL_NAMES.has(name)) {
    const wrapped = message.details?.tool ? message.details : jsonContent(message);
    const id = wrapped?.tool?.id;
    if (!['openclaw:rein-acp:rein_self_status', 'openclaw:core:automations', 'openclaw:core:cron'].includes(id)) return;
    name = id.split(':').at(-1);
    result = wrapped.result;
  }
  if (!result || result.isError) return;
  const data = result.details ?? jsonContent(result);
  if (name === 'rein_self_status') return data;
  if (['cron', 'automations'].includes(name) && Array.isArray(data?.jobs) &&
      data.offset === 0 && data.hasMore === false) return { action: 'schedule_list', jobs: data.jobs };
}

function scheduleRow(job) {
  const schedule = job.schedule;
  let when;
  switch (schedule?.kind ?? job.scheduleKind) {
    case 'cron': when = [schedule?.expr, schedule?.tz].filter(Boolean).join(' '); break;
    case 'at': when = schedule?.at; break;
    case 'every': when = schedule?.everyMs > 0 ? `每 ${schedule.everyMs / 1000} 秒` : undefined; break;
    case 'on-exit': case 'event': case 'stream': when = job.scheduleKind; break;
  }
  if (job.name && when) return [job.name, when, job.enabled ? '启用' : '停用'];
}

export function completedStatusAnswer(event, { at, timeZone, prepareReceipt }) {
  const messages = event.messages;
  if (!event.runId || !Array.isArray(messages) || !event.lastAssistantMessage?.trim()) return;
  const start = messages.findLastIndex(message => message?.role === 'user');
  const content = messages[start]?.content;
  const body = Array.isArray(content) && content.length === 1 ? content[0]?.text : content;
  const question = slackStatusQuestion(body);
  if (!question) return;
  const answer = event.lastAssistantMessage;
  for (const message of messages.slice(start + 1)) {
    if (message?.role !== 'toolResult' || message.isError || message.__openclaw?.runId !== event.runId) continue;
    const data = statusEvidence(message);
    if (question === 'usage' && data?.action === 'usage_summary' && data.totals) {
      const { promptTokens, output } = data.totals;
      if (!timeZone || data.timeZone !== timeZone || !Number.isSafeInteger(promptTokens) || !Number.isSafeInteger(output)) continue;
      const today = localDate(at, timeZone);
      const day = /今天|today/i.test(body) ? today : new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
      if (data.from !== day || data.to !== day || !event.supportsFinalPresentation) continue;
      const total = (promptTokens + output).toLocaleString('en-US');
      const text = `${day}（${timeZone}）Magpie 网关共使用 ${total} tokens。\n输入（含缓存）${promptTokens.toLocaleString('en-US')}，输出 ${output.toLocaleString('en-US')}。` +
        (data.coverage || data.unreadableLines ? '\n统计仅覆盖可读取的记录。' : '');
      return { action: 'finalize', finalPresentation: { blocks: [{ type: 'text', text }] } };
    }
    if (question === 'schedule' && data?.action === 'schedule_list') {
      if (!data.jobs.length && /(?:没有|无定时|no scheduled jobs)/i.test(answer)) return { action: 'finalize' };
      if (!event.supportsFinalPresentation || !data.jobs.some(job => job.name && answer.includes(job.name))) continue;
      const rows = data.jobs.map(scheduleRow);
      if (rows.every(Boolean)) return { action: 'finalize', finalPresentation: { blocks: [{
        type: 'table', caption: '定时任务', headers: ['任务', '运行时间', '状态'], rows,
      }] } };
    }
    if (question === 'receipt' && data?.action === 'receipt_status' && data.timeZone === timeZone && timeZone) {
      const yesterday = new Date(Date.parse(localDate(at, timeZone) + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
      if (data.date !== yesterday) continue;
      const receipt = data.receipts?.find(receipt => receipt.status === 'sent' && receipt.imageAvailable && receipt.copyAvailableHere);
      if (receipt && prepareReceipt?.(messages[start].__openclaw?.transport?.messageId, { date: data.date, channelId: receipt.channelId }))
        return { action: 'finalize' };
      if (!event.supportsFinalPresentation) continue;
      const original = data.receipts?.find(item => item.status === 'sent' && /^[CG][A-Z0-9]{5,31}$/.test(item.channelId));
      const text = original ? `${data.date} 的小票已发到 <#${original.channelId}>。当前线程未附图。` :
        `${data.date} 的小票没有可核实的发送记录。`;
      return { action: 'finalize', finalPresentation: { blocks: [{ type: 'text', text }] } };
    }
  }
}
