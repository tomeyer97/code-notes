// What a Refresh of a pull request's tour finds in the new commits: the changes since the head it was written for that
// no step covers. Those are listed, and the tour is not marked current (its new code would silently stay out of it).
import { uncoveredFiles } from '../core/prDiffMap'
import type { LoadedJourney } from '../journeys/steps'
import { stepRanges } from './tourBar'
import { diffHunks } from './tourGit'

/** "Not in the tour: new changes in a.js, b.js", undefined when every change is on a step. */
export function notCoveredLine(files: readonly string[]): string | undefined {
  if (!files.length) return undefined
  const names = files.map((f) => f.split('/').pop())
  const shown = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')
  return `Not in the tour: new changes in ${shown}`
}

/** The new commits (`written`..`head`) against the tour's steps. */
export async function refreshed(o: { wt: string; lj: LoadedJourney; written: string; head: string }): Promise<{ notCovered?: string }> {
  const hunks = await diffHunks(o.wt, o.written, o.head)
  if (!hunks) return { notCovered: 'The commit it was written for is gone (force-push): write your own for this head' }
  const line = notCoveredLine(uncoveredFiles(hunks, stepRanges(o.lj)))
  return line ? { notCovered: line } : {}
}
