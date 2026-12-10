// A pull request's diff as line ranges (`git diff -U0`): which lines the change added or changed (the tour marks them,
// and tags each step "changed" or "context"), where a step's old lines went after new commits (a step whose lines
// were rewritten moves to their new place instead of going blank), and which new changes no step covers (Refresh
// says so instead of calling the tour current, notInTourLine its words). No vscode here (unit-tested).
import { baseName, shortList } from './changedFiles'

/** One hunk: old lines [oldStart, oldStart+oldCount) became new lines [newStart, newStart+newCount) (1-based). */
export interface Hunk { oldStart: number; oldCount: number; newStart: number; newCount: number }

/** A file's lines, 1-based and inclusive. */
export interface LineRange { start: number; end: number }

/** A hunk header: `@@ -10,4 +10,6 @@ name` (a count left out is 1). */
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/** A hunk header's match as a Hunk. */
function hunkOf(m: RegExpExecArray): Hunk {
  const count = (c: string | undefined) => (c === undefined ? 1 : +c)
  return { oldStart: +m[1], oldCount: count(m[2]), newStart: +m[3], newCount: count(m[4]) }
}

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
      if (m && file) out.get(file)!.push(hunkOf(m))
    }
  }
  return out
}

/** A hunk of one file's patch and its body: the lines as written (` ` kept, `-` removed, `+` added, `\` a note). */
export interface PatchHunk extends Hunk { lines: string[] }

/** One file's unified diff (GitHub's files API `patch`: no file header) as its hunks; any line before the first
 *  hunk is left out. */
export function hunksOf(patch: string): PatchHunk[] {
  const out: PatchHunk[] = []
  for (const line of patch.split('\n')) {
    const m = HUNK.exec(line)
    if (m) out.push({ ...hunkOf(m), lines: [] })
    else out.at(-1)?.lines.push(line)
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

/** A step's place: its file and lines. */
export type StepPlace = LineRange & { file: string }

/** A change no step covers: its file and its first line (new side; a removal counts at its place). */
export interface Gap { file: string; line: number }

/** A hunk's lines on the new side; a removal (no new lines) counts as the one line at its place. */
const newSide = (h: Hunk): LineRange => {
  const start = Math.max(1, h.newStart)
  return { start, end: start + Math.max(h.newCount, 1) - 1 }
}

/** The hunks (newSide) no step's lines cover, within `slack` lines: each hunk on its own, so a file with a step on one
 *  hunk and none on another is named at the other's line. */
export function uncoveredHunks(hunks: Map<string, Hunk[]>, steps: readonly StepPlace[], slack = 3): Gap[] {
  const out: Gap[] = []
  for (const [file, hs] of hunks) {
    const mine = steps.filter((s) => s.file === file)
    for (const place of hs.map(newSide)) {
      if (!mine.some((s) => near(s, place, slack))) out.push({ file, line: place.start })
    }
  }
  return out
}

/** "a.js line 12". */
const gapText = (g: Gap) => `${baseName(g.file)} line ${g.line}`

/** The changes no step covers, as the tour's line says them: when it `opened`, "Not in the tour: a.js line 12 and
 *  b.js line 3" (Code Journeys' own left out; a file with a step elsewhere is named at the change it misses);
 *  `refreshed`, the new commits' ("Not in the tour: new changes at a.js line 3"). Undefined when every change is on a
 *  step. */
export function notInTourLine(gaps: readonly Gap[], when: 'opened' | 'refreshed'): string | undefined {
  if (!gaps.length) return undefined
  return `Not in the tour: ${when === 'refreshed' ? 'new changes at ' : ''}${shortList(gaps.map(gapText))}`
}

/** The files with a change no step's lines cover (uncoveredHunks' files). */
export const uncoveredFiles = (hunks: Map<string, Hunk[]>, steps: readonly StepPlace[], slack = 3): string[] =>
  [...new Set(uncoveredHunks(hunks, steps, slack).map((g) => g.file))]

/** The steps (1-based numbers) whose lines touch the change: the rest show context. */
export function changedSteps(ranges: Map<string, LineRange[]>, steps: readonly StepPlace[]): number[] {
  return steps.flatMap((s, i) => ((ranges.get(s.file) ?? []).some((r) => near(r, s)) ? [i + 1] : []))
}
