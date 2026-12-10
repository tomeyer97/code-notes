// A pull request's diff as line ranges (`git diff -U0`): which lines the change added or changed (the tour marks them,
// and tags each step "changed" or "context"), where a step's old lines went after new commits (a step whose lines
// were rewritten moves to their new place instead of going blank), and which new changes no step covers (Refresh
// says so instead of calling the tour current). No vscode here (unit-tested).

/** One hunk: old lines [oldStart, oldStart+oldCount) became new lines [newStart, newStart+newCount) (1-based). */
export interface Hunk { oldStart: number; oldCount: number; newStart: number; newCount: number }

/** A file's lines, 1-based and inclusive. */
export interface LineRange { start: number; end: number }

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/** `git diff -U0 --no-renames` output: each changed file's hunks, by its new path (a deleted file by its old one). */
export function parseHunks(diff: string): Map<string, Hunk[]> {
  const out = new Map<string, Hunk[]>()
  let file: string | undefined, old: string | undefined
  for (const line of diff.split('\n')) {
    if (line.startsWith('--- ')) old = line.slice(4).replace(/^a\//, '')
    else if (line.startsWith('+++ ')) {
      const now = line.slice(4)
      file = now === '/dev/null' ? old : now.replace(/^b\//, '')
      if (file && !out.has(file)) out.set(file, [])
    } else {
      const m = HUNK.exec(line)
      if (m && file) out.get(file)!.push({ oldStart: +m[1], oldCount: m[2] === undefined ? 1 : +m[2], newStart: +m[3], newCount: m[4] === undefined ? 1 : +m[4] })
    }
  }
  return out
}

/** The new side's added or changed lines of each hunk (a hunk that only removed lines has none). */
export const changedRanges = (hunks: readonly Hunk[]): LineRange[] =>
  hunks.filter((h) => h.newCount > 0).map((h) => ({ start: h.newStart, end: h.newStart + h.newCount - 1 }))

/** Where old line `line` is in the new file: shifted past the hunks above it; inside a hunk, that hunk's new lines
 *  (`edge`: its first or its last). */
function mapLine(hunks: readonly Hunk[], line: number, edge: 'first' | 'last'): number {
  let delta = 0
  for (const h of hunks) {
    const oldEnd = h.oldStart + Math.max(h.oldCount, 1) - 1
    // A pure insertion (oldCount 0) sits after line oldStart.
    if (h.oldCount === 0 ? line <= h.oldStart : line < h.oldStart) break
    if (h.oldCount > 0 && line <= oldEnd) {
      if (!h.newCount) return Math.max(1, h.newStart)
      return edge === 'first' ? h.newStart : h.newStart + h.newCount - 1
    }
    delta += h.newCount - h.oldCount
  }
  return line + delta
}

/** Where the old lines `r` are now, through `hunks` (of the same file). */
export function mapRange(hunks: readonly Hunk[], r: LineRange): LineRange {
  const start = mapLine(hunks, r.start, 'first')
  return { start, end: Math.max(start, mapLine(hunks, r.end, 'last')) }
}

/** Two ranges meet, or come within `slack` lines of each other. */
export const near = (a: LineRange, b: LineRange, slack = 0) => a.start <= b.end + slack && b.start <= a.end + slack

/** The files whose changes (new side; a removal counts at its place) no step's lines cover. */
export function uncoveredFiles(hunks: Map<string, Hunk[]>, steps: readonly (LineRange & { file: string })[], slack = 3): string[] {
  const out: string[] = []
  for (const [file, hs] of hunks) {
    const mine = steps.filter((s) => s.file === file)
    const places = hs.map((h) => ({ start: h.newStart, end: h.newStart + Math.max(h.newCount, 1) - 1 }))
    if (places.some((p) => !mine.some((s) => near(s, p, slack)))) out.push(file)
  }
  return out
}

/** The steps (1-based numbers) whose lines touch the change: the rest show context. */
export function changedSteps(ranges: Map<string, LineRange[]>, steps: readonly (LineRange & { file: string })[]): number[] {
  return steps.flatMap((s, i) => ((ranges.get(s.file) ?? []).some((r) => near(r, s)) ? [i + 1] : []))
}
