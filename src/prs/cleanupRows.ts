// The rows of "Remove Pull Request Worktrees", worked out (no vscode: unit-tested): each worktree by its pull request's
// title, state and age; what removing it would lose; open in a window (kept). Done pull requests (merged, closed; or,
// when GitHub can't be asked, untouched for STALE_DAYS) come picked.
import type { ListedWorktree } from './prWorktrees'
import type { PrRecord } from './reviewWindows'

/** Untouched this long, a worktree is offered for removal when its state is unknown. */
export const STALE_DAYS = 14
const DAY = 86_400_000

export interface CleanupRow { label: string; description: string; detail?: string; picked: boolean; open: boolean }

/** "today", "1 day", "5 days". */
export const ageText = (ms: number) => {
  const d = Math.floor(ms / DAY)
  return d < 1 ? 'today' : `${d} day${d === 1 ? '' : 's'}`
}

/** A worktree's row. `seen`: when it was last opened (ms); `open`: a window has it. */
export function cleanupRow(w: ListedWorktree, rec: PrRecord | undefined, o: { seen: number; now: number; open: boolean; where: string }): CleanupRow {
  const state = rec?.state
  const done = state === 'merged' || state === 'closed'
  const age = o.now - o.seen
  const risk = [
    w.edited.length ? `${w.edited.length} edited file${w.edited.length === 1 ? '' : 's'}` : w.dirty ? 'uncommitted changes' : '',
    w.notes ? `${w.notes} note${w.notes === 1 ? '' : 's'} of yours` : '',
    o.open ? 'open in a window: kept' : '',
  ].filter(Boolean)
  return {
    label: `#${w.pr}${rec?.title ? ` · ${rec.title}` : ''}`,
    description: [state, ageText(age), o.where].filter(Boolean).join(' · '),
    ...(risk.length ? { detail: `$(warning) ${risk.join(' · ')}` } : {}),
    picked: !o.open && (done || (!state && age > STALE_DAYS * DAY)),
    open: o.open,
  }
}
