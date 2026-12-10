// Refresh, on any tour of a pull request (the tour's line, or Code Journeys: Refresh the PR Tour): a shared tour is
// copied first (the copy, beside the person's own tour, stands in for it; their own tour is never touched). Steps out
// of date are rewritten (Refresh Journey's run); then the new commits are compared with the steps: changes no step
// covers are listed and the tour is not called current (its new code would silently stay out of it), else the tour
// is marked as written for today's head. And what the tour leaves out, in words: when it opens, the changed files no
// step covers ("Not in the tour: a.js"); after a Refresh, the new commits' ones. No vscode here: the controller
// (tourController.ts) hands in the rewrite and the opening (unit-tested).
import { baseName, shortList } from '../../core/changedFiles'
import { uncoveredFiles } from '../../core/prDiffMap'
import { shortSha } from '../../core/prLink'
import { withPr } from '../../core/prTour'
import type { LoadedJourney } from '../../journeys/steps'
import { isOwn } from './ownTour'
import { readPersonalTour, savePersonalTour } from './personalTour'
import type { PrContext } from './prContext'
import { stepRanges } from './tourBar'
import { diffHunks, headOf } from './tourGit'
import { tourHash, type FoundTour } from './tourLookup'

/** The changed files a tour leaves out, and the commit they are counted from. */
export interface TourGaps { from: string; files: string[] }

/** The changed files no step covers, as the tour's line says them: when it `opened`, "Not in the tour: a.js, b.js and 3
 *  more" (Code Journeys' own left out); `refreshed`, the new commits' ("Not in the tour: new changes in a.js and
 *  b.js"). Undefined when every change is on a step. */
export function notInTourLine(files: readonly string[], when: 'opened' | 'refreshed'): string | undefined {
  if (!files.length) return undefined
  return `Not in the tour: ${when === 'refreshed' ? 'new changes in ' : ''}${shortList(files.map(baseName))}`
}

/** The files of `from`..`to` whose changes no step of the tour covers; undefined when git can't say. */
export async function uncoveredBy(wt: string, lj: LoadedJourney, from: string, to: string): Promise<string[] | undefined> {
  const hunks = await diffHunks(wt, from, to)
  return hunks && uncoveredFiles(hunks, stepRanges(lj))
}

/** The new commits (`written`..`head`) against the tour's steps: the line to show and the files it names. */
export async function refreshed(o: { wt: string; lj: LoadedJourney; written: string; head: string }): Promise<{ notCovered?: string; files?: string[] }> {
  const files = await uncoveredBy(o.wt, o.lj, o.written, o.head)
  if (!files) return { notCovered: 'The commit it was written for is gone (force-push): write your own for this head' }
  const line = notInTourLine(files, 'refreshed')
  return line ? { notCovered: line, files } : {}
}

/** What a Refresh needs of the window's tour: the tour shown and its journey (both change as the copy opens), the
 *  opening of a kept tour, Refresh Journey's rewrite, and where the changes it leaves out are said. */
export interface RefreshDeps {
  ctx: Pick<PrContext, 'worktree' | 'ref' | 'intent' | 'copyFile' | 'say'>
  shown(): FoundTour | undefined
  loaded(): LoadedJourney | undefined
  /** The tour kept in `file` (yours, or your copy of the author's) opened again; its journey, undefined when it can't
   *  be walked. */
  openFile(file: string): Promise<LoadedJourney | undefined>
  /** Rewrites the steps out of date of journey `key` (Refresh Journey's run); false when it didn't. */
  rewrite(key: string): Promise<boolean>
  /** The new commits have changes no step covers: the line, and the files with the commit they are counted from. */
  notCovered(line: string, gaps: TourGaps | undefined): void
}

/** Refresh of the tour shown (`lj`): a shared one copied first, then refreshed as the person's. */
export async function refreshTour(lj: LoadedJourney, d: RefreshDeps): Promise<void> {
  const head = await headOf(d.ctx.worktree)
  const shown = d.shown()
  if (!head || !shown) return
  const own = isOwn(shown) || shown.copy ? lj : await makeCopy(shown, d)
  if (own) await refreshOwn(own, head, d)
}

/** The shared tour copied (its copy records which tour it is of), and opened; its journey (undefined: it could not
 *  be opened). */
async function makeCopy(shared: FoundTour, d: RefreshDeps): Promise<LoadedJourney | undefined> {
  const ref = { ...d.ctx.ref, head: shared.pr?.head ?? d.ctx.intent.head }
  await savePersonalTour(d.ctx.copyFile, { ...withPr(shared.tour, ref), copyOf: tourHash(shared.tour) })
  d.ctx.say('the shared tour is copied, to refresh (your own tour stays as it is)')
  return d.openFile(d.ctx.copyFile)
}

/** A tour of the person's (their own, or their copy of the author's) refreshed for the worktree's `head`: steps out of
 *  date rewritten, the new commits compared with the steps, the tour marked as written for `head`. */
async function refreshOwn(lj: LoadedJourney, head: string, d: RefreshDeps): Promise<void> {
  const shown = d.shown()
  if (!shown) return
  if (lj.at.some((a) => a.stale) && !(await d.rewrite(lj.key))) return
  const file = lj.uri.fsPath
  const tour = await keepCopyOf(file, shown.copy ? shown.tour.copyOf : undefined)
  if (!tour || !shown.pr) return
  const r = await refreshed({ wt: d.ctx.worktree, lj: d.loaded() ?? lj, written: shown.pr.head, head })
  if (r.notCovered) {
    d.ctx.say(`refresh: ${r.notCovered}`)
    d.notCovered(r.notCovered, r.files && { from: shown.pr.head, files: r.files })
    return
  }
  await savePersonalTour(file, withPr(tour, { ...shown.pr, head }))
  d.ctx.say(`the tour is now written for ${shortSha(head)}`)
  await d.openFile(file)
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
