// How long a pull request's tour may be, from its change: its kind (code, docs) and step range, as the check sizes its
// own tour (cli/understanding/size.ts), with more steps allowed for a big change. No vscode here (unit-tested).
import { changeKind, tourSize } from '../../../cli/understanding/size'
import type { PrChange } from '../../core/prTourPrompt'
import type { PrDiff } from './tourGit'

/** From this many changed lines a pull request's tour may take up to BIG_STEPS steps (still every file in a step, or
 *  named in the last step's "Not covered" line). */
export const BIG_CHANGE_LINES = 300
const BIG_STEPS = 12

/** The tour's step range when git can't read the change (no base branch): a code change of any size. */
export const UNKNOWN_CHANGE_STEPS: [number, number] = [2, 10]

/** The tour's kind and step range for the change (the check's tourSize): 2-3 small, up to 6-10 large, 6-12 big. */
export function tourShape(d: Pick<PrDiff, 'added' | 'removed' | 'docsOnly'>): Pick<PrChange, 'kind' | 'steps'> {
  const kind = changeKind(d)
  const lines = d.added + d.removed
  const [lo, hi] = tourSize(kind, lines)
  return { kind, steps: [lo, kind === 'code' && lines >= BIG_CHANGE_LINES ? BIG_STEPS : hi] }
}
