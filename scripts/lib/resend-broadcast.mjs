// Host-only transport. Callers must durably claim their edition before dispatch.
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function broadcastPayload({ from, segmentId, topicId }, { subject, html }) {
  if (![from, segmentId, topicId].every(value => typeof value === 'string') ||
      !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(from) ||
      !uuid.test(segmentId) || !uuid.test(topicId) || !subject || /[\r\n]/.test(subject) ||
      !html.includes('{{{RESEND_UNSUBSCRIBE_URL}}}')) throw Error('invalid_broadcast');
  return { from, segment_id: segmentId, topic_id: topicId, subject, html, send: true };
}

export async function sendBroadcast(payload, apiKey, fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl('https://api.resend.com/broadcasts', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw Error();
    const receipt = await response.json();
    if (receipt.object !== 'broadcast' || typeof receipt.id !== 'string' || !uuid.test(receipt.id)) throw Error();
    return receipt.id;
  } catch {
    throw Error('broadcast_unconfirmed_check_resend_before_recovery');
  }
}
