// Test-only consumer of the public Slack interactive and inbound_claim contracts.
// The only readable object is a synthetic file created by the isolated test process.
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';

function inWindow(scope, now) {
  return scope.enabled === true && scope.private === true && scope.fresh === true &&
    scope.start <= now && now < scope.end && scope.end - scope.start <= 60_000;
}

export function acceptsControl(scope, ctx, now) {
  return inWindow(scope, now) &&
    ctx.channel === 'slack' && ctx.accountId === scope.account && ctx.conversationId === scope.room &&
    ctx.auth?.isAuthorizedSender === true && ctx.senderId === scope.owner &&
    ctx.interaction?.kind === 'button' && ctx.interaction.messageTs === scope.card &&
    typeof scope.thread === 'string' && /^\d+\.\d{6}$/.test(scope.thread) &&
    ctx.threadId === scope.thread && ctx.interaction.threadTs === scope.thread;
}

export async function receipt(scope, binding, event, now) {
  const silent = { handled: true };
  if (!inWindow(scope, now) || !scope.bindingId || !scope.source || !scope.thread ||
      !binding || binding.bindingId !== scope.bindingId || binding.pluginId !== scope.plugin ||
      binding.channel !== 'slack' || binding.accountId !== scope.account ||
      binding.conversationId !== scope.thread || binding.parentConversationId !== scope.room ||
      event.channel !== 'slack' || event.accountId !== scope.account ||
      event.senderId !== scope.owner || event.threadId !== scope.thread ||
      event.messageId !== scope.source || event.mediaStagingPending || event.media?.length !== 1) return silent;
  const [file] = event.media;
  // Never infer provenance from the thread, content type, local path or approval alone.
  // The pinned inbound builder mirrors a local path into url. Never dereference it.
  if (file.messageId !== event.messageId || file.contentType !== 'text/plain' ||
      file.path !== scope.file || (file.url !== undefined && file.url !== scope.file)) return silent;
  const handle = await open(scope.file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size || stat.size > 256) return silent;
    const bytes = Buffer.alloc(257);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== stat.size || !bytes.subarray(0, bytesRead).equals(scope.sample)) return silent;
    return { handled: true, reply: { text: 'Received the test attachment.' } };
  } finally {
    await handle.close();
  }
}
