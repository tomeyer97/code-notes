// Which steps of a pull request's tour are out of date: those whose lines (as written, at the commit the tour was
// written for) the commits since changed or removed. Worked out once as the tour is loaded, from the tour's own commit,
// so the count never changes as the reader visits steps, and a step in a file nobody touched is never flagged. At the
// head (no commits since), or when git can't say, it is not known: then the steps whose code can't be found count
// (journeys/steps.ts staleSteps: the one reader). No vscode here (unit-tested).
import type { Hunk, StepPlace } from '../../core/prDiffMap'

/** The hunk's old lines [start, end] meet the step's lines. */
const rangesMeet = (h: Hunk, s: StepPlace) => h.oldStart <= s.end && s.start <= h.oldStart + h.oldCount - 1

/** A pure insertion (oldCount 0, after line oldStart) inside the step's lines. */
const insertionInside = (h: Hunk, s: StepPlace) => s.start <= h.oldStart && h.oldStart < s.end

/** The hunk changes the step's written lines. */
const touches = (h: Hunk, s: StepPlace) => (h.oldCount > 0 ? rangesMeet(h, s) : insertionInside(h, s))

/** The steps (1-based numbers) whose written lines `hunks` (the diff from the tour's commit, by file) change. */
export function outdatedSteps(hunks: ReadonlyMap<string, readonly Hunk[]>, steps: readonly StepPlace[]): number[] {
  return steps.flatMap((s, i) => {
    const changed = (hunks.get(s.file) ?? []).some((h) => touches(h, s))
    return changed ? [i + 1] : []
  })
}

/** A tour's out-of-date steps: by `hunks` when it is behind (the diff since its commit), else not known (undefined). */
export const outOfDateOf = (hunks: ReadonlyMap<string, readonly Hunk[]> | undefined, steps: readonly StepPlace[]): number[] | undefined =>
  hunks && outdatedSteps(hunks, steps)
