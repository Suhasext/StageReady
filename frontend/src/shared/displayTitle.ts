/**
 * Turns a file slug such as `campuswatt-synthetic-fixture` into a display title ("Campuswatt synthetic fixture").
 * Display only. The raw title is still what the transcript and report data carry.
 */
export function displayTitle(slug: string): string {
  const words = slug
    .replace(/\.pdf$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!words) return slug
  // Keep a title that already has capitals as the user wrote it. Only a lower-case slug is sentence-cased.
  return /[A-Z]/.test(words) ? words : words.charAt(0).toUpperCase() + words.slice(1)
}
