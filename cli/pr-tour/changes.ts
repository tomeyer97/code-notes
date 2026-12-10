// What a pull request changes, from its files API (nothing is checked out): the lines it changes on the base side
// (journeys are read from the base branch, so their steps' lines are the base's), each weighted by how many changed
// lines sit there, how many lines it changes in all (new files too), and the change's size (src/core/prSize.ts: a small
// change gets a one-line comment). Code Journeys' own files (src/core/ownFiles.ts: a shared tour, the check file) count for neither.
import { hunksOf, type LineRange } from '../../src/core/prDiffMap'
import { isOwnFile } from '../../src/core/ownFiles'
import { changeSize, type ChangeSize } from '../../src/core/prSize'
import type { Github } from './api'
import type { PrContext } from './env'

/** A base file the pull request changes: its changed lines (1-based, sorted, merged) and their weights. */
export interface FileChange {
  file: string
  spans: LineRange[]
  /** Base line → how many changed lines sit there (a removed line: 1; added lines: each counts on the line above). */
  weights: Map<number, number>
}

/** The pull request as the comment needs it: its changed base lines, its changed lines in all (added files' too) and
 *  its size. */
export interface PullChanges { files: FileChange[]; total: number; size: ChangeSize }

/** One entry of GitHub's pull request files API (the fields read here). */
interface PullFile {
  filename: string
  previous_filename?: string
  status?: string
  patch?: string
  additions?: number
  deletions?: number
}

export async function pullChanges(gh: Github, ctx: PrContext): Promise<PullChanges> {
  return changesOf(await gh.all(`/repos/${ctx.repo}/pulls/${ctx.pr}/files`))
}

/** The changed base files (added files have no base lines; a file without a patch is too big), the total and the size. */
export function changesOf(all: PullFile[]): PullChanges {
  const pull = all.filter((f) => !isOwnFile(f.filename))
  const files: FileChange[] = []
  for (const f of pull) {
    const patch = f.patch
    const tooBig = typeof patch !== 'string'
    if (f.status === 'added' || tooBig) continue
    const weights = changedWeights(patch)
    if (!weights.size) continue
    files.push({ file: f.previous_filename ?? f.filename, spans: spansOf(weights), weights })
  }
  const sizes = pull.map((f) => ({
    path: f.filename,
    added: Number(f.additions) || 0,
    removed: Number(f.deletions) || 0,
  }))
  const size = changeSize(sizes)
  const total = sizes.reduce((n, f) => n + f.added + f.removed, 0)
  return { files, total, size }
}

/**
 * The base lines a unified diff's patch changes: each removed line, and for added lines the base line just above
 * them (the code they were added into).
 */
export const changedLines = (patch: string): LineRange[] => spansOf(changedWeights(patch))

/** The base lines a patch changes (as changedLines), each with how many changed lines sit there. */
export function changedWeights(patch: string): Map<number, number> {
  const weights = new Map<number, number>()
  const add = (line: number) => weights.set(line, (weights.get(line) ?? 0) + 1)
  for (const hunk of hunksOf(patch)) {
    // `-a,0`: nothing removed, the lines go after base line a.
    let old = hunk.oldStart + (hunk.oldCount === 0 ? 1 : 0)
    for (const line of hunk.lines) {
      if (line.startsWith('-')) add(old++)
      else if (line.startsWith('+')) add(Math.max(1, old - 1))
      else if (line.startsWith(' ')) old++
    }
  }
  return weights
}

/** The weighted lines as runs of consecutive lines. */
const spansOf = (weights: Map<number, number>) => toRanges([...weights.keys()].sort((a, b) => a - b))

/** Sorted line numbers as runs of consecutive lines. */
function toRanges(sorted: number[]): LineRange[] {
  const ranges: LineRange[] = []
  for (const n of sorted) {
    const last = ranges.at(-1)
    if (last && n <= last.end + 1) last.end = Math.max(last.end, n)
    else ranges.push({ start: n, end: n })
  }
  return ranges
}
