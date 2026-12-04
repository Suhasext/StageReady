// Word-level comparison of two transcripts for the Live coaching spike. Pure code, no network.
// The reference is the batch transcript (the one the product already trusts). The hypothesis is the live transcript.

/** Lower-cases, drops bracketed audio events like [laughter] and (laughter), removes punctuation, and splits into words. */
export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .split(' ')
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length > 0)
}

export type AlignKind = 'match' | 'sub' | 'del' | 'ins'

export interface AlignOp {
  kind: AlignKind
  /** The reference word. Missing for an insertion. */
  ref?: string
  /** The hypothesis word. Missing for a deletion. */
  hyp?: string
}

export interface Alignment {
  ops: AlignOp[]
  refWords: number
  hypWords: number
  matches: number
  /** Reference word replaced by a different hypothesis word. */
  substitutions: number
  /** In the reference only (the live transcript missed it). */
  deletions: number
  /** In the hypothesis only (the live transcript added it). */
  insertions: number
  /** (substitutions + deletions + insertions) divided by the reference word count. Null when the reference is empty. */
  wer: number | null
}

/** Minimum-edit alignment (Levenshtein) between two word lists, with the usual word error rate counts. */
export function alignWords(ref: string[], hyp: string[]): Alignment {
  const n = ref.length
  const m = hyp.length
  const width = m + 1
  const cost = new Uint32Array((n + 1) * width)
  for (let i = 0; i <= n; i += 1) cost[i * width] = i
  for (let j = 0; j <= m; j += 1) cost[j] = j
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const diag = (cost[(i - 1) * width + (j - 1)] ?? 0) + (ref[i - 1] === hyp[j - 1] ? 0 : 1)
      const up = (cost[(i - 1) * width + j] ?? 0) + 1
      const left = (cost[i * width + (j - 1)] ?? 0) + 1
      cost[i * width + j] = Math.min(diag, up, left)
    }
  }

  const ops: AlignOp[] = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const here = cost[i * width + j] ?? 0
    if (i > 0 && j > 0) {
      const same = ref[i - 1] === hyp[j - 1]
      if (here === (cost[(i - 1) * width + (j - 1)] ?? 0) + (same ? 0 : 1)) {
        ops.push({ kind: same ? 'match' : 'sub', ref: ref[i - 1], hyp: hyp[j - 1] })
        i -= 1
        j -= 1
        continue
      }
    }
    if (i > 0 && here === (cost[(i - 1) * width + j] ?? 0) + 1) {
      ops.push({ kind: 'del', ref: ref[i - 1] })
      i -= 1
    } else {
      ops.push({ kind: 'ins', hyp: hyp[j - 1] })
      j -= 1
    }
  }
  ops.reverse()

  const count = (k: AlignKind) => ops.filter((o) => o.kind === k).length
  const substitutions = count('sub')
  const deletions = count('del')
  const insertions = count('ins')
  return {
    ops,
    refWords: n,
    hypWords: m,
    matches: count('match'),
    substitutions,
    deletions,
    insertions,
    wer: n === 0 ? null : (substitutions + deletions + insertions) / n,
  }
}
