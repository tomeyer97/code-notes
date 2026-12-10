// A clone's pull request worktrees (as prepareWorktree.ts makes them: <name>-pr-<n>, or pr-<n> before): listed with
// their number, their edited files and the notes the person left in them (git-ignored, so git calls them clean), and
// removed with `git worktree remove`. Ones with edits or notes are removed only when the person confirmed it;
// cancelling that question removes nothing. No vscode here (unit-tested).
import * as path from 'path'
import { baseName, shortList } from '../../core/changedFiles'
import { plural } from '../../core/text'
import { gitTry, statusPaths } from '../../platform/git'
import { prOfWorktreeName } from '../../platform/prWorktreeFolder'
import { realPath } from '../open/cloneGit'

/** A pull request worktree: its folder, its pull request's number, its edited files, the notes kept in it. */
export interface ListedWorktree { path: string; pr: number; dirty: boolean; edited: string[]; notes: number }

/** The worktree paths of `git worktree list --porcelain` output. */
export const worktreePaths = (out: string) =>
  out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice('worktree '.length))

/** The pull request number of the worktree at `wt`, when it is one of `clone`'s pull request worktrees (by its name:
 *  "<repo>-pr-<n>", or the older "pr-<n>"). */
export function prOfWorktree(clone: string, wt: string): number | undefined {
  if (realPath(wt) === realPath(clone)) return undefined
  return prOfWorktreeName(path.basename(wt))
}

/** Note files in the worktree's notes folder that git doesn't track (ignored or new): the person's own (not the
 *  deleted ones, nor a tour being written). */
async function notesIn(wt: string, notesFolder: string): Promise<number> {
  const st = await gitTry(wt, ['status', '--porcelain', '--ignored', '--untracked-files=all', '--', notesFolder])
  if (!st.ok) return 0
  return st.out.split('\n').filter((l) => /^(!!|\?\?) /.test(l) && /\.json$/.test(l) && !/\/\.(trash|writing)\//.test(l)).length
}

/** The edited files of `git status --porcelain=v2 -z` output: Code Journeys' own new files in the notes folder (a note,
 *  a tour being written) are not edits of the pull request. */
export function editedPaths(out: string, notesFolder: string): string[] {
  const own = new Set(out.split('\0').filter((r) => r.startsWith('? ')).map((r) => r.slice(2)).filter((p) => p.startsWith(`${notesFolder}/`)))
  return statusPaths(out).filter((p) => !own.has(p))
}

/** The clone's pull request worktrees, by number. */
export async function listPrWorktrees(clone: string, notesFolder = '.code-notes'): Promise<ListedWorktree[]> {
  const list = await gitTry(clone, ['worktree', 'list', '--porcelain'])
  if (!list.ok) return []
  const out: ListedWorktree[] = []
  for (const wt of worktreePaths(list.out)) {
    const pr = prOfWorktree(clone, wt)
    if (pr === undefined) continue
    const status = await gitTry(wt, ['status', '--porcelain=v2', '-z', '--untracked-files=all'])
    const edited = status.ok ? editedPaths(status.out, notesFolder) : []
    out.push({ path: wt, pr, dirty: !status.ok || edited.length > 0, edited, notes: await notesIn(wt, notesFolder) })
  }
  return out.sort((a, b) => a.pr - b.pr)
}

/** It has something of the person's that removing it would lose. */
export const hasWork = (w: ListedWorktree) => w.dirty || w.notes > 0

/** What removing did: the numbers removed, and failed (with git's reason). */
export interface Removal { removed: number[]; failed: { pr: number; why: string }[] }

/**
 * Removes the picked worktrees. When some have edits or notes, `confirm` is asked once for all of them first: no
 * removes nothing (not even the others).
 */
export async function removePrWorktrees(clone: string, picked: readonly ListedWorktree[], confirm: (atRisk: ListedWorktree[]) => Promise<boolean>): Promise<Removal> {
  const atRisk = picked.filter(hasWork)
  if (atRisk.length && !(await confirm(atRisk))) return { removed: [], failed: [] }
  const r: Removal = { removed: [], failed: [] }
  for (const w of picked) {
    const done = await gitTry(clone, ['worktree', 'remove', '--force', w.path])
    if (done.ok) r.removed.push(w.pr)
    else r.failed.push({ pr: w.pr, why: done.err })
  }
  return r
}

/** What removing the worktree would lose: ["1 edited file (README.md)", "1 note of yours"] (or "uncommitted changes"
 *  when git can't list them); [] for nothing. */
export function lostWork(w: ListedWorktree): string[] {
  const n = w.edited.length
  return [
    n ? `${plural(n, 'edited file')} (${shortList(w.edited.map(baseName))})` : w.dirty ? 'uncommitted changes' : '',
    w.notes ? `${plural(w.notes, 'note')} of yours` : '',
  ].filter(Boolean)
}

/** "#2 has 1 edited file; #3 has 2 notes of yours": what removing would lose. */
export const atRiskLine = (ws: readonly ListedWorktree[]): string =>
  ws.map((w) => `#${w.pr} has ${lostWork(w).join(' and ')}`).join('; ')

/** "Removed 2 pull request worktrees. Kept #7 (open in a window)." */
export function removalSummary(removed: readonly number[], open: readonly number[]): string {
  const parts = []
  if (removed.length) parts.push(`Removed ${plural(removed.length, 'pull request worktree')}.`)
  if (open.length) parts.push(`Kept ${open.map((n) => `#${n}`).join(', ')} (open in a window).`)
  return parts.join(' ')
}
