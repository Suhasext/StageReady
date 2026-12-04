export interface DelaySummary {
  count: number
  medianMs: number
  p90Ms: number
  maxMs: number
}

/** Typical (median), 90th percentile and worst value of a list of delays in milliseconds. Null for an empty list. */
export function summarizeDelays(values: readonly number[]): DelaySummary | null {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? 0
  return { count: sorted.length, medianMs: Math.round(at(0.5)), p90Ms: Math.round(at(0.9)), maxMs: Math.round(sorted[sorted.length - 1] ?? 0) }
}
