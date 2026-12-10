// Which steps of a pull request's tour are out of date: those whose lines (as written, at the commit the tour was
// written for) the commits since changed or removed. Worked out once when the tour opens, from the tour's own commit,
// so the count never changes as the reader visits steps, and a step in a file nobody touched is never flagged. No
// vscode here (unit-tested).
import type { Hunk, StepPlace } from '../../core/prDiffMap'

/** Old lines [start, end] of a hunk meet the step's lines; a pure insertion (oldCount 0, after line oldStart) only
 *  inside them. */
const touches = (h: Hunk, s: StepPlace) =>
  h.oldCount > 0 ? h.oldStart <= s.end && s.start <= h.oldStart + h.oldCount - 1 : s.start <= h.oldStart && h.oldStart < s.end

/** The steps (1-based numbers) whose written lines `hunks` (the diff from the tour's commit, by file) change. */
export function outdatedSteps(hunks: ReadonlyMap<string, readonly Hunk[]>, steps: readonly StepPlace[]): number[] {
  return steps.flatMap((s, i) => ((hunks.get(s.file) ?? []).some((h) => touches(h, s)) ? [i + 1] : []))
}
