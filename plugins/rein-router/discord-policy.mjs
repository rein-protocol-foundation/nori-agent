// Discord uses the same flag for @here and @everyone. Only inspect the current
// MESSAGE_CREATE, never the referenced message, embeds or resolved user mentions.
function everyoneBroadcast(message) {
  if (message?.mention_everyone !== true || typeof message.content !== 'string') return false;
  const text = message.content;
  if (!text.includes('@everyone')) return false;
  // Without @here the server flag already disambiguates literal/code mentions.
  if (!text.includes('@here')) return true;
  // A real @here can coexist with examples in code or escaped mentions.
  const plain = text.replace(/\\[\s\S]|(`+)[\s\S]*?\1/g, ' ');
  return /@everyone\b/.test(plain);
}

export function communityDiscordIngress(origins) {
  const discord = origins.filter(origin => origin.platform === 'discord');
  return ({ event }, { channelId, accountId }) => {
    if (channelId !== 'discord' || !event?.guild_id ||
        !discord.some(origin => origin.accountId === accountId && origin.workspaceId === event.guild_id) ||
        !everyoneBroadcast(event)) return;
    // channel-ingress-transform-v1 has no "drop" result. Returning void admits
    // the original. Refusal aborts this admission before enqueue, ack or replay.
    throw new Error('community_discord_broadcast');
  };
}

export const DISCORD_RETRY_NOTICE = 'I can’t respond right now. Please try again later.';

// OpenClaw appends the blocking plugin name even with no decision.message.
// Cover both live replies and durable delivery of an older block envelope.
export function filterDiscordRouterBlock(text, channelId) {
  if (channelId !== 'discord' || typeof text !== 'string') return;
  // Preserve retry guidance for ordinary quota refusals without exposing the plugin name.
  if (text.trimStart().startsWith(`Your message could not be sent: ${DISCORD_RETRY_NOTICE} (blocked by rein-router)`))
    return { content: DISCORD_RETRY_NOTICE };
  if (/^Your message could not be sent: (?:[^\n]*\(blocked by rein-router\)|blocked by rein-router)(?:\s|$)/.test(text.trimStart()))
    return { cancel: true };
}
