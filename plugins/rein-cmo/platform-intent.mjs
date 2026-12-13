// Rein Protocol Foundation publishes on one social platform: X. Every editorial
// draft targets X, so no draft waits for a platform decision. The owner still
// approves each edition before it is published.
export const PLATFORM = 'x';

export function unsupportedPlatformText(language) {
  return language === 'en'
    ? 'Only X is supported for now. CMO Nori can draft this as an X post instead.'
    : '目前只支持 X。需要的话，CMO Nori 可以把它写成一条 X 帖子。';
}
