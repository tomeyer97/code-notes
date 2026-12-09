// A clone's pull request worktrees (<clone>.worktrees/pr-<n>, as worktree.ts makes them): listed with their number
// and whether they have uncommitted changes, and removed with `git worktree remove`. One with changes is removed only
// when the person confirmed it. No GitHub here (whether a pull request is merged is not asked). No vscode (unit-tested).
import * as path from 'path'
import { gitTry } from '../platform/git'
import { realPath } from './cloneGit'
import { worktreesFolder } from './worktree'

/** A pull request worktree: its folder, its pull request's number, whether it has uncommitted changes. */
export interface ListedWorktree { path: string; pr: number; dirty: boolean }

/** The worktree paths of `git worktree list --porcelain` output. */
export const worktreePaths = (out: string) =>
  out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice('worktree '.length))

/** Pull request number of a worktree of `clone` at `wt`, when it is one of the clone's pull request worktrees. */
export function prOfWorktree(clone: string, wt: string): number | undefined {
  if (realPath(path.dirname(wt)) !== realPath(worktreesFolder(clone))) return undefined
  const m = /^pr-([1-9][0-9]*)$/.exec(path.basename(wt))
  return m ? Number(m[1]) : undefined
}

/** The clone's pull request worktrees, by number. */
export async function listPrWorktrees(clone: string): Promise<ListedWorktree[]> {
  const list = await gitTry(clone, ['worktree', 'list', '--porcelain'])
  if (!list.ok) return []
  const out: ListedWorktree[] = []
  for (const wt of worktreePaths(list.out)) {
    const pr = prOfWorktree(clone, wt)
    if (pr === undefined) continue
    const status = await gitTry(wt, ['status', '--porcelain'])
    out.push({ path: wt, pr, dirty: !status.ok || status.out !== '' })
  }
  return out.sort((a, b) => a.pr - b.pr)
}

/** What removing did: the numbers removed, kept (changes not confirmed), and failed (with git's reason). */
export interface Removal { removed: number[]; kept: number[]; failed: { pr: number; why: string }[] }

/**
 * Removes the picked worktrees. Those with uncommitted changes only when `confirmDirty` says yes (asked once, for all
 * of them); the others are removed either way.
 */
export async function removePrWorktrees(clone: string, picked: readonly ListedWorktree[], confirmDirty: (dirty: ListedWorktree[]) => Promise<boolean>): Promise<Removal> {
  const dirty = picked.filter((w) => w.dirty)
  const force = dirty.length > 0 && (await confirmDirty(dirty))
  const r: Removal = { removed: [], kept: [], failed: [] }
  for (const w of picked) {
    if (w.dirty && !force) { r.kept.push(w.pr); continue }
    const done = await gitTry(clone, ['worktree', 'remove', ...(w.dirty ? ['--force'] : []), w.path])
    if (done.ok) r.removed.push(w.pr)
    else r.failed.push({ pr: w.pr, why: done.err })
  }
  return r
}

/** "Removed 2 pull request worktrees. Kept #7 (uncommitted changes)." */
export function removalSummary(removed: readonly number[], kept: readonly number[]): string {
  const parts = []
  if (removed.length) parts.push(`Removed ${removed.length} pull request worktree${removed.length === 1 ? '' : 's'}.`)
  if (kept.length) parts.push(`Kept ${kept.map((n) => `#${n}`).join(', ')} (uncommitted changes).`)
  return parts.join(' ')
}
