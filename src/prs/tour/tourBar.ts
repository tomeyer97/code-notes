// The line under a pull request tour's header, worked out from git: whose tour it is (core/prTour.ts tourCredit, the
// PR comment's rule too),
// written with what, for which commit, how it stands against the worktree (behind, rewritten), which steps are on
// the change, and whether the other tour of the pull request (yours, the author's) is there too. The line as known
// before the walk is tourLine's; what takes longer is added by the controller (tourController.ts) through the tour
// shown (shownTour.ts).
import { definedOnly } from '../../core/objects'
import { changedRanges, changedSteps, type LineRange } from '../../core/prDiffMap'
import { behindText, tourByline, tourCredit, type TourBehind } from '../../core/prTour'
import { writtenFor } from '../../core/prTourLookup'
import { fileOf, staleSteps, type LoadedJourney } from '../../journeys/steps'
import type { PrTourInfo } from '../../protocol/map'
import { ADD_STEPS_ESTIMATE } from './addSteps'
import { hasOwn, isOwn } from './ownTour'
import { commitsBehind, diffHunks, headOf } from './tourGit'
import { otherTour, tourTitle, type FoundTour, type LookupResult } from './tourLookup'

/** The line under a pull request tour's header (the panel draws it). */
export type Bar = NonNullable<PrTourInfo['prTour']>

/** The new commits from `from` (the commit a tour was written for) to the worktree's `head`: the tour is behind;
 *  undefined when it is at the head (or either is unknown). */
export function newCommits(from: string | undefined, head: string | undefined): { from: string; to: string } | undefined {
  return from && head && from !== head ? { from, to: head } : undefined
}

/** What the bar knows of a tour before it is shown: whose it is (`by`, without how it stands), how it stands (and the
 *  status item's word for it: `short`). */
export interface TourStanding { by: string; behind?: TourBehind; behindText: string; short: string; head?: string }

/** The status item's one word for how a tour stands, the panel's word cut short (behindText: "written before a
 *  force-push" is "force-pushed"); '' when current. */
export function behindWord(b: TourBehind | undefined): string {
  if (!behindText(b)) return ''
  return b?.rewritten ? 'force-pushed' : 'behind'
}

/** Whose it is (tourCredit: who shared it, as the tour says, else the pull request's `author`, by their GitHub
 *  `authorName` when known), for which commit (writtenFor: a check file's tour too, as the PR comment counts it), how
 *  it stands. A copy the person refreshed is theirs: "Refreshed from Ann's tour". */
export async function standing(wt: string, found: FoundTour, who: { author?: string; authorName?: string } = {}): Promise<TourStanding> {
  const head = await headOf(wt)
  const written = writtenFor(found)
  const since = newCommits(written, head)
  const behind = since ? await commitsBehind(wt, since.from, since.to) : undefined
  const credit = isOwn(found) ? undefined : tourCredit({ sharedBy: found.sharedBy, ...who })
  const source = found.copy ? 'copy' : found.source
  const by = tourByline(definedOnly({ source, by: credit, model: found.tour.model, head: written || undefined }))
  return definedOnly({ by, behind, behindText: behindText(behind), short: behindWord(behind), head: head || undefined })
}

/** The steps where they are now, as ranges with their file. */
export const stepRanges = (lj: LoadedJourney): (LineRange & { file: string })[] =>
  lj.j.steps.map((s, i) => ({ file: fileOf(lj, s.n), start: lj.at[i]?.start ?? s.range.start, end: lj.at[i]?.end ?? s.range.end }))

/** The steps on lines the pull request changed (against where it left the base branch, `from`). */
export async function stepsOnChange(wt: string, from: string, lj: LoadedJourney): Promise<number[]> {
  const hunks = await diffHunks(wt, from, 'HEAD')
  if (!hunks) return []
  const ranges = new Map([...hunks].map(([f, hs]) => [f, changedRanges(hs)]))
  return changedSteps(ranges, stepRanges(lj))
}

/** The other tour's label: yours beside the author's, the author's beside yours. */
export function otherLabel(shown: FoundTour, all: readonly FoundTour[]): string | undefined {
  const other = otherTour(shown, all)
  return other && tourTitle(other, all)
}

/** The author's tour needs a newer Code Journeys (it is said beside yours, never dropped silently). */
export const newerAuthorTour = (tours: LookupResult) => tours.passedOver.some((p) => p.kind === 'newer' && !isOwn(p))

/** The author's tour is there but can't be read (beside your own tour: said, never dropped silently). */
export const brokenAuthorTour = (tours: LookupResult) => tours.passedOver.some((p) => p.kind === 'broken' && !isOwn(p))

/** The line under the tour `now`'s header, as far as it is known before the walk (its standing `st`, its journey `lj`,
 *  the pull request's `tours`). Behind by new commits: Add steps (the agent adds steps for them; the walk follows lost
 *  steps through them already). Refresh: a tour whose commit was rewritten, or one at the head with steps out of date
 *  (staleSteps, as the card counts them). */
export function tourLine(now: FoundTour, st: TourStanding, lj: Pick<LoadedJourney, 'at' | 'pr'>, tours: LookupResult): Bar {
  const newCommits = !!st.behind?.count
  const rewritten = !!st.behindText && !newCommits
  const newer = newerAuthorTour(tours)
  const brokenOther = !newer && brokenAuthorTour(tours) && !otherTour(now, tours.all)
  return definedOnly({
    by: st.by,
    behind: st.behindText || undefined,
    missed: newCommits || undefined,
    addSteps: newCommits ? { estimate: ADD_STEPS_ESTIMATE } : undefined,
    refresh: rewritten || (!newCommits && staleSteps(lj).length > 0),
    // Write my own: only while the person has none (a second run would replace theirs; theirs is the other tour).
    own: !isOwn(now) && !hasOwn(tours.all),
    other: otherLabel(now, tours.all),
    newer: newer || undefined,
    broken: brokenOther || undefined,
  })
}
