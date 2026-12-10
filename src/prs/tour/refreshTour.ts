// Refresh, on any tour of a pull request (the tour's line, or Code Journeys: Refresh the PR Tour): a shared one is
// copied first (the copy, beside the person's own tour, stands in for it; their own tour is never touched). A tour
// behind the head is only re-anchored: its steps follow their lines through the new commits, and it stays behind
// (nobody read the new commits into it: it is never called current by a Refresh). What the new commits change that no
// step covers is said, and "Add steps for the new changes" (addSteps.ts) runs the agent for just those commits. A tour
// at the head whose steps lost their lines: Refresh Journey's rewrite. And what the tour leaves out, in words, hunk by
// hunk: when it opens ("Not in the tour: a.js line 12"); after a Refresh, the new commits' ("… new changes at a.js line
// 3"). No vscode here: the controller (tourController.ts) hands in the rewrite and the opening, and shows what a
// Refresh returns (unit-tested).
import { baseName, shortList } from '../../core/changedFiles'
import { uncoveredHunks, type Gap } from '../../core/prDiffMap'
import { shortSha } from '../../core/prLink'
import { withPr, type PrRef } from '../../core/prTour'
import { staleSteps, type LoadedJourney } from '../../journeys/steps'
import { isOwn } from './ownTour'
import { readPersonalTour, savePersonalTour } from './personalTour'
import type { PrContext } from './prContext'
import { stepRanges } from './tourBar'
import { diffHunks, headOf } from './tourGit'
import { tourHash, type FoundTour } from './tourLookup'

/** The changes a tour leaves out (hunk by hunk), and the commit they are counted from. */
export interface TourGaps { from: string; gaps: Gap[] }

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

/** The changes of `from`..`to` no step of the tour covers; undefined when git can't say. */
export async function uncoveredBy(wt: string, lj: LoadedJourney, from: string, to: string): Promise<Gap[] | undefined> {
  const hunks = await diffHunks(wt, from, to)
  return hunks && uncoveredHunks(hunks, stepRanges(lj))
}

/** The new commits (`written`..`head`) against the tour's steps: the line to show and the changes it names. */
export async function refreshed(o: { wt: string; lj: LoadedJourney; written: string; head: string }): Promise<{ notCovered?: string; gaps?: Gap[] }> {
  const gaps = await uncoveredBy(o.wt, o.lj, o.written, o.head)
  if (!gaps) return { notCovered: 'The commit it was written for is gone (force-push): write your own for this head' }
  const line = notInTourLine(gaps, 'refreshed')
  return line ? { notCovered: line, gaps } : {}
}

/** What a Refresh needs of the window's tour: the tour shown and its journey (both change as the copy opens), the
 *  opening of a kept tour, and Refresh Journey's rewrite. */
export interface RefreshDeps {
  ctx: Pick<PrContext, 'worktree' | 'ref' | 'intent' | 'copyFile' | 'say'>
  shown(): FoundTour | undefined
  loaded(): LoadedJourney | undefined
  /** The tour kept in `file` (yours, or your copy of the author's) opened again (its steps re-anchored); its journey,
   *  undefined when it can't be walked. */
  openFile(file: string): Promise<LoadedJourney | undefined>
  /** Rewrites the steps out of date of journey `key` (Refresh Journey's run); false when it didn't. */
  rewrite(key: string): Promise<boolean>
}

/** What a Refresh found the new commits change that no step covers: the line to show, and the changes with the
 *  commit they are counted from (undefined: none to show). */
export interface NotCovered { line: string; gaps: TourGaps | undefined }

/** Refresh of the tour shown (`lj`): a shared one copied first, then refreshed as the person's; what the new commits
 *  change that no step covers, if anything. */
export async function refreshTour(lj: LoadedJourney, d: RefreshDeps): Promise<NotCovered | undefined> {
  const head = await headOf(d.ctx.worktree)
  const shown = d.shown()
  if (!head || !shown) return undefined
  const own = isOwn(shown) || shown.copy ? lj : await makeCopy(shown, d)
  return own ? refreshOwn(own, head, d) : undefined
}

/** The shared tour `shared` copied to `file`: written for its own commit (`ref`'s when it says none), saying which
 *  tour it is a copy of (`copyOf`) and who shared it. */
export async function copyShared(shared: FoundTour, file: string, ref: PrRef): Promise<void> {
  await savePersonalTour(file, { ...withPr(shared.tour, { ...ref, head: shared.pr?.head ?? ref.head }), copyOf: tourHash(shared.tour) })
}

/** The shared tour copied and opened; its journey (undefined: it could not be opened). */
async function makeCopy(shared: FoundTour, d: RefreshDeps): Promise<LoadedJourney | undefined> {
  await copyShared(shared, d.ctx.copyFile, { ...d.ctx.ref, head: d.ctx.intent.head })
  d.ctx.say('the shared tour is copied, to refresh (your own tour stays as it is)')
  return d.openFile(d.ctx.copyFile)
}

/** A tour of the person's (their own, or their copy of the author's) refreshed for the worktree's `head`. Behind it:
 *  opened again (its steps follow the new commits), and what the new commits change that no step covers is said; the
 *  tour stays written for its own commit (Add steps for the new changes brings it to the head). At the head: steps
 *  out of date rewritten. */
async function refreshOwn(lj: LoadedJourney, head: string, d: RefreshDeps): Promise<NotCovered | undefined> {
  const shown = d.shown()
  if (!shown) return undefined
  const written = shown.pr?.head
  if (written && written !== head) return followNewCommits(lj, written, head, d)
  if (!staleSteps(lj).length || !(await d.rewrite(lj.key))) return undefined
  const copyOf = shown.copy ? shown.tour.copyOf : undefined
  await keepCopyOf(lj.uri.fsPath, copyOf)
  return undefined
}

/** A tour behind the head (written for `written`): opened again, its steps following the new commits; what they
 *  change that no step covers. */
async function followNewCommits(lj: LoadedJourney, written: string, head: string, d: RefreshDeps): Promise<NotCovered | undefined> {
  const now = (await d.openFile(lj.uri.fsPath)) ?? lj
  const r = await refreshed({ wt: d.ctx.worktree, lj: now, written, head })
  const missing = r.notCovered ? ` (${r.notCovered})` : ''
  d.ctx.say(`refresh: the steps follow the new commits; the tour stays written for ${shortSha(written)}${missing}`)
  return r.notCovered ? { line: r.notCovered, gaps: r.gaps && { from: written, gaps: r.gaps } } : undefined
}

/** The tour in `file` as the rewrite left it; a copy of the author's tour (`copyOf`) keeps saying which tour it is of,
 *  whatever the rewrite kept (saved again when it lost it). Undefined when the file can't be read as a tour. */
async function keepCopyOf(file: string, copyOf: unknown): Promise<Record<string, unknown> | undefined> {
  const tour = await readPersonalTour(file)
  if (!tour || !copyOf || tour.copyOf === copyOf) return tour
  const kept = { ...tour, copyOf }
  await savePersonalTour(file, kept)
  return kept
}
