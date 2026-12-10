// The line under a pull request tour's header, worked out from git: whose tour it is (who committed a shared one),
// written with what, for which commit, how it stands against the worktree (behind, rewritten), which steps are on
// the change, and whether the other tour of the pull request (yours, the author's) is there too.
import * as path from 'path'
import { changedRanges, changedSteps, type LineRange } from '../core/prDiffMap'
import { behindText, tourByline, type TourBehind } from '../core/prTour'
import type { LoadedJourney } from '../journeys/steps'
import { fileOf } from '../journeys/steps'
import { commitsBehind, diffHunks, headOf, lastAuthor } from './tourGit'
import type { FoundTour } from './tourLookup'

/** What the bar knows of a tour before it is shown. */
export interface TourStanding { by: string; behind?: TourBehind; behindText: string; head?: string }

/** Who shared it, for which commit, how it stands. `author`: the pull request's author (when git doesn't say). */
export async function standing(wt: string, found: FoundTour, author?: string): Promise<TourStanding> {
  const head = await headOf(wt)
  const written = found.pr?.head
  const behind = written && head && written !== head ? await commitsBehind(wt, written, head) : undefined
  const sharer = found.source === 'personal' ? undefined : (await lastAuthor(wt, path.relative(wt, found.file))) ?? author
  const by = tourByline({ source: found.source, ...(sharer ? { by: sharer } : {}), model: found.tour.model, ...(written ? { head: written } : {}), ...(behind ? { behind } : {}) })
  return { by, ...(behind ? { behind } : {}), behindText: behindText(behind), ...(head ? { head } : {}) }
}

/** The steps where they are now, as ranges with their file. */
export const stepRanges = (lj: LoadedJourney): (LineRange & { file: string })[] =>
  lj.j.steps.map((s, i) => ({ file: fileOf(lj, s.n), start: lj.at[i]?.start ?? s.range.start, end: lj.at[i]?.end ?? s.range.end }))

/** The steps on lines the pull request changed (against where it left the base branch, `from`). */
export async function stepsOnChange(wt: string, from: string, lj: LoadedJourney): Promise<number[]> {
  const hunks = await diffHunks(wt, from)
  if (!hunks) return []
  const ranges = new Map([...hunks].map(([f, hs]) => [f, changedRanges(hs)]))
  return changedSteps(ranges, stepRanges(lj))
}

/** The other tour's label: yours beside the author's, the author's beside yours. */
export function otherLabel(shown: FoundTour, all: readonly FoundTour[]): string | undefined {
  const other = all.find((t) => t !== shown && (t.source === 'personal') !== (shown.source === 'personal'))
  if (!other) return undefined
  return other.source === 'personal' ? `Your tour (${steps(other)})` : `Author's tour (${steps(other)})`
}

const steps = (t: FoundTour) => {
  const n = Array.isArray(t.tour.steps) ? t.tour.steps.length : 0
  return `${n} step${n === 1 ? '' : 's'}`
}
