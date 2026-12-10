// Code Notes: Remove Pull Request Worktrees: the open clones' pull request worktrees, by title, state and age (done
// ones come picked), removed after one question about what would be lost (edits, notes); cancelling it removes
// nothing. Worktrees open in a window are kept (the window would lose its folder); the window's own is removed from
// the window itself (Remove This Worktree: the window closes).
import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { log } from '../platform/host'
import { fireAndForget, showError } from '../platform/run'
import { folderName } from '../notes/notesFolder'
import { inspectClone, realPath } from './cloneGit'
import { cleanupRow } from './cleanupRows'
import { prInfo } from './github'
import { atRiskLine, hasWork, listPrWorktrees, removalSummary, removePrWorktrees, type ListedWorktree } from './prWorktrees'
import { forgetRecord, keepRecord, openWindows, readRecord, type PrRecord } from './reviewWindows'

/** The clones of this window's folders, each once. */
async function openClones(): Promise<string[]> {
  const roots = new Set<string>()
  for (const f of vscode.workspace.workspaceFolders ?? []) {
    if (f.uri.scheme === 'untitled') continue
    const info = await inspectClone(f.uri.fsPath)
    if (info) roots.add(info.root)
  }
  return [...roots]
}

/** The modal question when some would lose something: one answer for all; cancel removes nothing. */
async function confirmLoss(atRisk: ListedWorktree[]): Promise<boolean> {
  const yes = 'Remove Them Too'
  const a = await vscode.window.showWarningMessage(`${atRiskLine(atRisk)}.`,
    { modal: true, detail: 'Removing a worktree deletes its folder: those are lost. Cancel removes none.' }, yes)
  return a === yes
}

type Row = vscode.QuickPickItem & { wt: ListedWorktree; clone: string; open: boolean }

/** A message nobody waits on. */
const tell = (text: string) => fireAndForget(vscode.window.showInformationMessage(text), 'pull request worktrees: tell')

/** The record of a worktree with GitHub's state brought up to date (when GitHub can be asked). */
async function freshRecord(storage: string, wt: string): Promise<PrRecord | undefined> {
  const rec = await readRecord(storage, wt)
  if (!rec || rec.state === 'merged' || rec.state === 'closed') return rec
  const info = await prInfo({ host: rec.host, repo: rec.repo, number: rec.pr })
  return info ? (await keepRecord(storage, { worktree: wt, ...info })) ?? rec : rec
}

/** The rows to pick from: every open clone's pull request worktrees but those open in this window. */
async function worktreeRows(storage: string): Promise<Row[]> {
  const here = new Set((vscode.workspace.workspaceFolders ?? []).map((f) => realPath(f.uri.fsPath)))
  const elsewhere = new Set((await openWindows(storage, Date.now())).map((w) => realPath(w.worktree)))
  const rows: Row[] = []
  for (const clone of await openClones()) {
    const listed = (await listPrWorktrees(clone, folderName())).filter((wt) => !here.has(realPath(wt.path)))
    const recs = await Promise.all(listed.map((wt) => freshRecord(storage, wt.path)))
    listed.forEach((wt, i) => {
      const rec = recs[i]
      const seen = rec?.seen ? Date.parse(rec.seen) : fs.statSync(wt.path, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()
      const open = elsewhere.has(realPath(wt.path))
      rows.push({ ...cleanupRow(wt, rec, { seen, now: Date.now(), open, where: path.basename(wt.path) }), wt, clone })
    })
  }
  return rows
}

/** The command: pick, confirm the ones with something to lose, remove, say what happened. */
export async function removePrWorktreesCommand(storage: string): Promise<void> {
  const rows = await worktreeRows(storage)
  if (!rows.length) { tell('No pull request worktrees to remove for the open folders.'); return }
  const picked = await vscode.window.showQuickPick(rows, { canPickMany: true, title: 'Remove pull request worktrees', placeHolder: 'Done ones are picked' })
  if (!picked?.length) return
  const open = picked.filter((p) => p.open).map((p) => p.wt.pr)
  const go = picked.filter((p) => !p.open)
  const atRisk = go.filter((p) => hasWork(p.wt)).map((p) => p.wt)
  if (atRisk.length && !(await confirmLoss(atRisk))) return
  const removed: number[] = []
  for (const clone of new Set(go.map((r) => r.clone))) {
    const r = await removePrWorktrees(clone, go.filter((p) => p.clone === clone).map((p) => p.wt), async () => true)
    removed.push(...r.removed)
    for (const p of go.filter((x) => x.clone === clone && r.removed.includes(x.wt.pr))) await forgetRecord(storage, p.wt.path)
    for (const f of r.failed) fireAndForget(showError(`Couldn't remove the worktree of pull request #${f.pr}: ${f.why}`), 'pull request worktrees: tell')
  }
  log().info(`pull request worktrees: removed ${removed.map((n) => `#${n}`).join(', ') || 'none'}`)
  const summary = removalSummary(removed, open)
  if (summary) tell(summary)
}

/** Remove This Worktree (from its own window): asked first (with what would be lost), then removed and the window
 *  closed. */
export async function removeThisWorktree(wt: string, storage: string): Promise<void> {
  const info = await inspectClone(wt)
  if (!info) return
  const me = (await listPrWorktrees(info.root, folderName())).find((w) => realPath(w.path) === realPath(wt))
  if (!me) { tell('This folder is not a pull request worktree.'); return }
  const yes = 'Remove and Close'
  const loss = hasWork(me) ? `${atRiskLine([me])}: they are lost. ` : ''
  const a = await vscode.window.showWarningMessage(`Remove ${path.basename(wt)} and close this window?`, { modal: true, detail: `${loss}Your clone stays as it is.` }, yes)
  if (a !== yes) return
  const r = await removePrWorktrees(info.root, [me], async () => true)
  if (r.failed.length) { fireAndForget(showError(`Couldn't remove the worktree: ${r.failed[0].why}`), 'pull request worktrees: tell'); return }
  await forgetRecord(storage, wt)
  log().info(`pull request worktree ${wt}: removed from its window`)
  await vscode.commands.executeCommand('workbench.action.closeWindow')
}
