// Code Notes: Remove Pull Request Worktrees: the open clones' pull request worktrees, picked and removed. The ones
// open in this window are not offered (the window would lose its folder).
import * as path from 'path'
import * as vscode from 'vscode'
import { fireAndForget, showError } from '../platform/run'
import { inspectClone, realPath } from './cloneGit'
import { listPrWorktrees, removalSummary, removePrWorktrees, type ListedWorktree } from './prWorktrees'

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

/** The modal question for worktrees with uncommitted changes. */
async function confirmDirty(dirty: ListedWorktree[]): Promise<boolean> {
  const yes = 'Remove Them Too'
  const which = dirty.map((w) => `#${w.pr}`).join(', ')
  const a = await vscode.window.showWarningMessage(`${which} ${dirty.length === 1 ? 'has' : 'have'} uncommitted changes.`,
    { modal: true, detail: 'Removing a worktree deletes its folder: those changes are lost. The others are removed either way.' }, yes)
  return a === yes
}

type Row = vscode.QuickPickItem & { wt: ListedWorktree; clone: string }

/** A message nobody waits on. */
const tell = (text: string) => fireAndForget(vscode.window.showInformationMessage(text), 'pull request worktrees: tell')

/** The rows to pick from: every open clone's pull request worktrees but those open in this window. */
async function worktreeRows(): Promise<Row[]> {
  const here = new Set((vscode.workspace.workspaceFolders ?? []).map((f) => realPath(f.uri.fsPath)))
  const rows: Row[] = []
  for (const clone of await openClones()) {
    for (const wt of await listPrWorktrees(clone)) {
      if (here.has(realPath(wt.path))) continue
      const where = path.join(`${path.basename(clone)}.worktrees`, path.basename(wt.path))
      rows.push({ label: `#${wt.pr}`, description: where, detail: wt.dirty ? '$(warning) Uncommitted changes' : undefined, wt, clone })
    }
  }
  return rows
}

/** The command: pick, confirm the ones with changes, remove, say what happened. */
export async function removePrWorktreesCommand(): Promise<void> {
  const rows = await worktreeRows()
  if (!rows.length) { tell('No pull request worktrees to remove for the open folders.'); return }
  const picked = await vscode.window.showQuickPick(rows, { canPickMany: true, title: 'Remove pull request worktrees', placeHolder: 'Pick the worktrees to remove' })
  if (!picked?.length) return
  const removed: number[] = [], kept: number[] = []
  for (const clone of new Set(picked.map((r) => r.clone))) {
    const r = await removePrWorktrees(clone, picked.filter((p) => p.clone === clone).map((p) => p.wt), confirmDirty)
    removed.push(...r.removed)
    kept.push(...r.kept)
    for (const f of r.failed) fireAndForget(showError(`Couldn't remove the worktree of pull request #${f.pr}: ${f.why}`), 'pull request worktrees: tell')
  }
  const summary = removalSummary(removed, kept)
  if (summary) tell(summary)
}
