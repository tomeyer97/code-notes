// The rows of "Clean Up Review Worktrees…", worked out (no vscode: unit-tested): each worktree by its pull request's
// title, state and age; what removing it would lose; open in a window (kept), this window's own (close it first).
// Done pull requests (merged, closed; or, when GitHub can't be asked, untouched for STALE_DAYS) come picked: only ones
// the extension has a record of (a worktree it never opened is the person's own, named alike: listed, never picked).
import { plural } from '../../core/text'
import { lostWork, type ListedWorktree } from './listWorktrees'
import { isDone, type PrRecord } from '../window/prRecords'
import { prRowLabel } from '../prVocab'

/** Untouched this long, a worktree is offered for removal when its state is unknown. */
export const STALE_DAYS = 14
const DAY = 86_400_000

export interface CleanupRow { label: string; description: string; detail?: string; picked: boolean; open: boolean }

/** "today", "1 day", "5 days". */
export const ageText = (ms: number) => {
  const d = Math.floor(ms / DAY)
  return d < 1 ? 'today' : plural(d, 'day')
}

/** A worktree's row: "#2 · Fix README typos" (the title, else the branch), "open · today · shop" (the repository only
 *  when the list has several). `seen`: when it was last opened (ms); `open`: a window has it (`here`: this one). */
export function cleanupRow(w: ListedWorktree, rec: PrRecord | undefined, o: { seen: number; now: number; open: boolean; here?: boolean; repo?: string }): CleanupRow {
  const state = rec?.state
  const age = o.now - o.seen
  const risk = [...lostWork(w), ...(o.here ? ['this window: close it first'] : o.open ? ['open in a window: kept'] : [])]
  return {
    label: prRowLabel(w.pr, rec?.title ?? rec?.branch),
    description: [state, ageText(age), o.repo].filter(Boolean).join(' · '),
    ...(risk.length ? { detail: `$(warning) ${risk.join(' · ')}` } : {}),
    picked: !o.open && !!rec && (isDone(rec) || (!state && age > STALE_DAYS * DAY)),
    open: o.open,
  }
}
