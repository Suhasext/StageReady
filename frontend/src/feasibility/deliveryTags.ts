// Bracketed delivery tags such as [thoughtful] or [slow]: letters, spaces, hyphens and apostrophes only,
// so bracketed text with digits, like [Slide 2], is kept.
const DELIVERY_TAG = /\[[A-Za-z][A-Za-z '-]{0,30}\]/g

export function stripDeliveryTags(text: string): string {
  return text
    .replace(DELIVERY_TAG, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.!?;:])/g, '$1')
    .trim()
}
