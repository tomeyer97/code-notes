// Code Journeys: Clean Up Review Worktrees…: every review worktree the extension made (its records, whichever clone
// is open) and the open clones' own, by title (else branch), state and age (done ones come picked), removed after one
// question about what would be lost (edits, notes; edits kept from an update stay, and it says so); cancelling it
// removes nothing. Worktrees open in a window are kept (the window would lose its folder); this window's own is
// listed, to close first, or to remove from the window itself (Remove This Review Worktree: the window closes).
import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { log } from '../../platform/host'
import { fireAndForget, showError } from '../../platform/run'
import { folderName } from '../../notes/notesFolder'
import { inspectClone, realPath } from '../open/cloneGit'
import { cleanupRow } from './cleanupRows'
import { githubSignedIn } from '../github'
import { isOpenHere, openFolders } from '../window/openFolders'
import { atRiskLine, hasWork, keptLine, listPrWorktrees, removalSummary, removePrWorktrees, type ListedWorktree } from './listWorktrees'
import type { ReviewStore } from '../window/prRecords'
import { forgetRecent } from '../window/recents'

/** The clones to look in, each once: this window's folders', and those of every worktree recorded (a record whose
 *  worktree is gone is forgotten). */
export async function clonesToList(store: ReviewStore): Promise<string[]> {
  const roots = new Set<string>()
  for (const f of openFolders()) {
    const info = await inspectClone(f.uri.fsPath)
    if (info) roots.add(info.root)
  }
  for (const r of await store.all()) {
    const info = await inspectClone(r.worktree)
    if (info) roots.add(info.root)
    else if (!fs.existsSync(r.worktree)) await store.forget(r.worktree)
  }
  return [...roots]
}

/** The modal question when some would lose something: one answer for all; cancel removes nothing. */
async function confirmLoss(atRisk: ListedWorktree[], kept: string): Promise<boolean> {
  const yes = 'Remove Anyway'
  const a = await vscode.window.showWarningMessage(`${atRiskLine(atRisk)}.`,
    { modal: true, detail: `Removing a worktree deletes its folder: those are lost.${kept ? ` ${kept}` : ''} Cancel removes none.` }, yes)
  return a === yes
}

type Row = vscode.QuickPickItem & { wt: ListedWorktree; clone: string; open: boolean; known: boolean }

/** The command's one name (the palette's, the list's). */
const TITLE = 'Clean up review worktrees'

/** A message nobody waits on. */
const tell = (text: string) => fireAndForget(vscode.window.showInformationMessage(text), 'review worktrees: tell')

/** The rows to pick from: every review worktree of those clones (this window's own too: said, never picked). */
async function worktreeRows(store: ReviewStore): Promise<Row[]> {
  const elsewhere = new Set((await store.openWindows()).map((w) => realPath(w.worktree)))
  const rows: Row[] = []
  const clones = await clonesToList(store)
  for (const clone of clones) {
    const listed = await listPrWorktrees(clone, folderName())
    const recs = await Promise.all(listed.map((wt) => store.refresh(wt.path)))
    listed.forEach((wt, i) => {
      const rec = recs[i]
      const seen = rec?.seen ? Date.parse(rec.seen) : fs.statSync(wt.path, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()
      const here = isOpenHere(wt.path)
      const open = here || elsewhere.has(realPath(wt.path))
      const repo = clones.length > 1 ? path.basename(clone) : undefined
      rows.push({ ...cleanupRow(wt, rec, { seen, now: Date.now(), open, here, ...(repo ? { repo } : {}) }), wt, clone, known: !!rec?.state })
    })
  }
  return rows
}

/** A worktree removed: its record and its Open Recent entry forgotten. */
async function forgetWorktree(store: ReviewStore, wt: string): Promise<void> {
  await store.forget(wt)
  forgetRecent(wt)
}

/** Removes the picked worktrees of one clone (already confirmed) and forgets each one removed; a failure is said. The
 *  numbers removed. */
async function removeGroup(store: ReviewStore, clone: string, rows: readonly Row[]): Promise<number[]> {
  const r = await removePrWorktrees(clone, rows.map((p) => p.wt), async () => true)
  for (const p of rows.filter((x) => r.removed.includes(x.wt.pr))) await forgetWorktree(store, p.wt.path)
  for (const f of r.failed) fireAndForget(showError(`Couldn't remove the review worktree of #${f.pr}: ${f.why}`), 'review worktrees: tell')
  return r.removed
}

/** The command: pick, confirm the ones with something to lose, remove, say what happened. */
export async function removePrWorktreesCommand(store: ReviewStore): Promise<void> {
  const rows = await worktreeRows(store)
  if (!rows.length) { tell('No review worktrees to remove.'); return }
  // No state known and no GitHub sign-in: why nothing is picked, once.
  const placeHolder = rows.some((r) => r.known) || (await githubSignedIn()) ? 'Done ones are picked' : 'Sign in to GitHub to see which are merged'
  const picked = await vscode.window.showQuickPick(rows, { canPickMany: true, title: TITLE, placeHolder })
  if (!picked?.length) return
  const open = picked.filter((p) => p.open).map((p) => p.wt.pr)
  const go = picked.filter((p) => !p.open)
  const atRisk = go.filter((p) => hasWork(p.wt)).map((p) => p.wt)
  const kept = keptLine(go.map((p) => p.wt))
  if (atRisk.length && !(await confirmLoss(atRisk, kept))) return
  const removed: number[] = []
  for (const clone of new Set(go.map((r) => r.clone))) removed.push(...(await removeGroup(store, clone, go.filter((p) => p.clone === clone))))
  log().info(`review worktrees: removed ${removed.map((n) => `#${n}`).join(', ') || 'none'}`)
  const summary = removalSummary(removed, open, atRisk.length ? '' : keptLine(go.filter((p) => removed.includes(p.wt.pr)).map((p) => p.wt)))
  if (summary) tell(summary)
}

/** Remove This Worktree (from its own window): asked first (with what would be lost), then removed and the window
 *  closed. */
export async function removeThisWorktree(wt: string, store: ReviewStore): Promise<void> {
  const info = await inspectClone(wt)
  if (!info) return
  const me = (await listPrWorktrees(info.root, folderName())).find((w) => realPath(w.path) === realPath(wt))
  if (!me) { tell('This folder is not a review worktree.'); return }
  const yes = 'Remove and Close'
  const loss = hasWork(me) ? `${atRiskLine([me])}: they are lost. ` : ''
  const kept = keptLine([me])
  const a = await vscode.window.showWarningMessage(`Remove ${path.basename(wt)} and close this window?`, { modal: true, detail: `${loss}${kept ? `${kept} ` : ''}Your clone stays as it is.` }, yes)
  if (a !== yes) return
  const r = await removePrWorktrees(info.root, [me], async () => true)
  if (r.failed.length) { fireAndForget(showError(`Couldn't remove the worktree: ${r.failed[0].why}`), 'review worktrees: tell'); return }
  await forgetWorktree(store, wt)
  log().info(`review worktree ${wt}: removed from its window`)
  await vscode.commands.executeCommand('workbench.action.closeWindow')
}
