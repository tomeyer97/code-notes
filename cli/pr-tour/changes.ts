// The lines a pull request changes, on the base side: journeys are read from the base branch, so their steps' lines
// are the base's. From the pull request's files API (each file's patch); nothing is checked out.
import type { Span } from '../../src/core/list/place'
import type { Github } from './api'
import type { PrContext } from './env'

/** A base file the pull request changes, and its changed lines (1-based, sorted, merged). */
export interface FileChange { file: string; spans: Span[] }

/** The pull request's changed base files (added files have no base lines; a file without a patch is too big). */
export async function pullChanges(gh: Github, ctx: PrContext): Promise<FileChange[]> {
  const files = await gh.all(`/repos/${ctx.repo}/pulls/${ctx.pr}/files`)
  const out: FileChange[] = []
  for (const f of files) {
    if (f.status === 'added' || typeof f.patch !== 'string') continue
    const spans = changedLines(f.patch)
    if (spans.length) out.push({ file: f.previous_filename ?? f.filename, spans })
  }
  return out
}

/**
 * The base lines a unified diff's patch changes: each removed line, and for added lines the base line just above
 * them (the code they were added into).
 */
export function changedLines(patch: string): Span[] {
  const lines = new Set<number>()
  let old = 0
  for (const l of patch.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+/.exec(l)
    // `-a,0`: nothing removed, the lines go after base line a.
    if (hunk) old = Number(hunk[1]) + (hunk[2] === '0' ? 1 : 0)
    else if (l.startsWith('-')) lines.add(old++)
    else if (l.startsWith('+')) lines.add(Math.max(1, old - 1))
    else if (l.startsWith(' ')) old++
  }
  return toSpans([...lines].sort((a, b) => a - b))
}

/** Sorted line numbers as runs of consecutive lines. */
function toSpans(sorted: number[]): Span[] {
  const spans: Span[] = []
  for (const n of sorted) {
    const last = spans[spans.length - 1]
    if (last && n <= last.end + 1) last.end = Math.max(last.end, n)
    else spans.push({ start: n, end: n })
  }
  return spans
}
