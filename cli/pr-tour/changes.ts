// What a pull request changes, from its files API (nothing is checked out): the lines it changes on the base side
// (journeys are read from the base branch, so their steps' lines are the base's), each weighted by how many changed
// lines sit there, and the change's size (src/core/prSize.ts: a small change gets a one-line comment).
import type { Span } from '../../src/core/list/place'
import { changeSize, type ChangeSize } from '../../src/core/prSize'
import type { Github } from './api'
import type { PrContext } from './env'

/** A base file the pull request changes: its changed lines (1-based, sorted, merged) and their weights. */
export interface FileChange {
  file: string
  spans: Span[]
  /** Base line → how many changed lines sit there (a removed line: 1; added lines: each counts on the line above). */
  weights: Map<number, number>
}

/** The pull request as the comment needs it: its changed base lines and its size. */
export interface PullChanges { files: FileChange[]; size: ChangeSize }

/** One entry of GitHub's pull request files API (the fields read here). */
interface PullFile { filename: string; previous_filename?: string; status?: string; patch?: string; additions?: number; deletions?: number }

export async function pullChanges(gh: Github, ctx: PrContext): Promise<PullChanges> {
  return changesOf(await gh.all(`/repos/${ctx.repo}/pulls/${ctx.pr}/files`))
}

/** The changed base files (added files have no base lines; a file without a patch is too big) and the size. */
export function changesOf(pull: PullFile[]): PullChanges {
  const files: FileChange[] = []
  for (const f of pull) {
    if (f.status === 'added' || typeof f.patch !== 'string') continue
    const weights = changedWeights(f.patch)
    if (weights.size) files.push({ file: f.previous_filename ?? f.filename, spans: toSpans([...weights.keys()].sort((a, b) => a - b)), weights })
  }
  const size = changeSize(pull.map((f) => ({ path: f.filename, added: Number(f.additions) || 0, removed: Number(f.deletions) || 0 })))
  return { files, size }
}

/**
 * The base lines a unified diff's patch changes: each removed line, and for added lines the base line just above
 * them (the code they were added into).
 */
export function changedLines(patch: string): Span[] {
  return toSpans([...changedWeights(patch).keys()].sort((a, b) => a - b))
}

/** The base lines a patch changes (as changedLines), each with how many changed lines sit there. */
export function changedWeights(patch: string): Map<number, number> {
  const w = new Map<number, number>()
  const add = (n: number) => w.set(n, (w.get(n) ?? 0) + 1)
  let old = 0
  for (const l of patch.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+/.exec(l)
    // `-a,0`: nothing removed, the lines go after base line a.
    if (hunk) old = Number(hunk[1]) + (hunk[2] === '0' ? 1 : 0)
    else if (l.startsWith('-')) add(old++)
    else if (l.startsWith('+')) add(Math.max(1, old - 1))
    else if (l.startsWith(' ')) old++
  }
  return w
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
