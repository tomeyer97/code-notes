// What a pull request's tour leaves out: when it opens, the changed files no step covers ("Not in the tour: a.js");
// after a Refresh, the changes since the head it was written for that no step covers (listed, and the tour is not
// marked current: its new code would silently stay out of it).
import { baseName, shortList } from '../core/changedFiles'
import { uncoveredFiles } from '../core/prDiffMap'
import type { LoadedJourney } from '../journeys/steps'
import { stepRanges } from './tourBar'
import { diffHunks } from './tourGit'

/** "Not in the tour: new changes in a.js and b.js", undefined when every change is on a step. */
export function notCoveredLine(files: readonly string[]): string | undefined {
  if (!files.length) return undefined
  return `Not in the tour: new changes in ${shortList(files.map(baseName))}`
}

/** "Not in the tour: a.js, b.js and 3 more": the changed files no step covers (Code Journeys' own left out). */
export function notInTourLine(files: readonly string[]): string | undefined {
  return files.length ? `Not in the tour: ${shortList(files.map(baseName))}` : undefined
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
  const line = notCoveredLine(files)
  return line ? { notCovered: line, files } : {}
}
