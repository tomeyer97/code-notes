// A clone's review worktrees (as prepareWorktree.ts makes them: <name>-pr-<n>, or pr-<n> before): listed with their
// number, their edited files, the notes the person left in them (git-ignored, so git calls them clean) and the edits
// kept of them from an update (keptEdits.ts), and
// removed with `git worktree remove`. Ones with edits, notes or commits of the person's on no branch are removed only when the person confirmed it;
// cancelling that question removes nothing. No vscode here (unit-tested).
import * as path from 'path'
import { baseName, shortList } from '../../core/changedFiles'
import { plural } from '../../core/text'
import { gitTry, noHooks, statusPaths } from '../../platform/git'
import { prOfWorktreeName } from '../../platform/prWorktreeFolder'
import { looseCommits, realPath } from '../open/cloneGit'
import { listKept } from '../open/keptEdits'

/** A pull request worktree: its folder, its pull request's number, its edited files, the notes kept in it; `commits`:
 *  the person's own commits in it that are on no branch (looseCommits); `kept`:
 *  edits of it kept in the clone from an update (they stay when it is removed: Restore Kept Edits…). */
export interface ListedWorktree { path: string; pr: number; dirty: boolean; edited: string[]; notes: number; commits?: number; kept?: number }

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
  const kept = new Map<number, number>()
  for (const k of await listKept(clone)) kept.set(k.pr, (kept.get(k.pr) ?? 0) + 1)
  const out: ListedWorktree[] = []
  for (const wt of worktreePaths(list.out)) {
    const pr = prOfWorktree(clone, wt)
    if (pr === undefined) continue
    const status = await gitTry(wt, ['status', '--porcelain=v2', '-z', '--untracked-files=all'])
    const edited = status.ok ? editedPaths(status.out, notesFolder) : []
    const commits = await looseCommits(wt)
    out.push({ path: wt, pr, dirty: !status.ok || edited.length > 0, edited, notes: await notesIn(wt, notesFolder), ...(commits ? { commits } : {}), ...(kept.get(pr) ? { kept: kept.get(pr) } : {}) })
  }
  return out.sort((a, b) => a.pr - b.pr)
}

/** It has something of the person's that removing it would lose. */
export const hasWork = (w: ListedWorktree) => w.dirty || w.notes > 0 || !!w.commits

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
    const done = await gitTry(clone, ['worktree', 'remove', '--force', w.path], noHooks())
    if (done.ok) r.removed.push(w.pr)
    else r.failed.push({ pr: w.pr, why: done.err })
  }
  return r
}

/** What removing the worktree would lose: ["1 edited file (README.md)", "1 note of yours", "2 commits of yours on no
 *  branch"] (or "uncommitted changes"
 *  when git can't list them); [] for nothing. */
export function lostWork(w: ListedWorktree): string[] {
  const n = w.edited.length
  return [
    n ? `${plural(n, 'edited file')} (${shortList(w.edited.map(baseName))})` : w.dirty ? 'uncommitted changes' : '',
    w.notes ? `${plural(w.notes, 'note')} of yours` : '',
    w.commits ? `${plural(w.commits, 'commit')} of yours on no branch` : '',
  ].filter(Boolean)
}

/** "#2 has 1 edited file; #3 has 2 notes of yours": what removing would lose. */
export const atRiskLine = (ws: readonly ListedWorktree[]): string =>
  ws.map((w) => `#${w.pr} has ${lostWork(w).join(' and ')}`).join('; ')

/** "#1 and #3": pull requests by number. */
const numbers = (ns: readonly number[]) => shortList(ns.map((n) => `#${n}`))

/** What removing leaves of `ws`' edits kept from an update (not lost: Restore Kept Edits… brings them back); '' for
 *  none. */
export const keptLine = (ws: readonly Pick<ListedWorktree, 'pr' | 'kept'>[]): string => {
  const prs = ws.filter((w) => w.kept).map((w) => w.pr)
  return prs.length ? `Edits of ${numbers(prs)} kept from an update stay: Restore Kept Edits….` : ''
}

/** "Removed 2 review worktrees. Kept #7 (open in a window)." and what stays of kept edits. */
export function removalSummary(removed: readonly number[], open: readonly number[], kept = ''): string {
  const parts = []
  if (removed.length) parts.push(`Removed ${plural(removed.length, 'review worktree')}.`)
  if (open.length) parts.push(`Kept ${open.map((n) => `#${n}`).join(', ')} (open in a window).`)
  if (removed.length && kept) parts.push(kept)
  return parts.join(' ')
}

/** The question before removing worktrees of which some would lose something (`atRisk`; `kept`: keptLine). */
export const removeQuestion = (atRisk: readonly ListedWorktree[], kept: string) => ({
  message: `${atRiskLine(atRisk)}.`,
  detail: `Removing a worktree deletes its folder: those are lost.${kept ? ` ${kept}` : ''} Cancel removes none.`,
})

/** The question before removing the worktree `me` (named `name`) from its own window, which closes. */
export function removeThisQuestion(name: string, me: ListedWorktree): { message: string; detail: string } {
  const loss = hasWork(me) ? `${atRiskLine([me])}: they are lost. ` : ''
  const kept = keptLine([me])
  return { message: `Remove ${name} and close this window?`, detail: `${loss}${kept ? `${kept} ` : ''}Your clone stays as it is.` }
}
