// Code Journeys: Restore Kept Edits…: the edits an update kept under the extension's own ref (keptEdits.ts), in every
// clone the cleanup looks in, put back into their pull request's review worktree (and the ref deleted once they are
// back). And the question shown when kept edits conflict, naming the files, with Open.
import * as path from 'path'
import * as vscode from 'vscode'
import { log } from '../../platform/host'
import { fireAndForget, showError } from '../../platform/run'
import { folderName } from '../../notes/notesFolder'
import { applyEdits, dropEdits, keptFiles, listKept, type KeptEdits } from '../open/keptEdits'
import { conflictQuestion, fileList } from '../open/openTexts'
import type { ReviewStore } from '../window/prRecords'
import { listPrWorktrees } from './listWorktrees'
import { clonesToList } from './removeCommand'

/** Kept edits that conflict in `files` of the worktree `wt`: one question naming them; Open opens them. */
export async function showConflicts(wt: string, files: readonly string[]): Promise<void> {
  const q = conflictQuestion(files)
  const a = await vscode.window.showWarningMessage(q.message, { modal: true, detail: q.detail }, ...(files.length ? [q.open] : []))
  if (a !== q.open) return
  for (const f of files) await vscode.window.showTextDocument(vscode.Uri.file(path.join(wt, f)), { preview: false })
}

type Row = vscode.QuickPickItem & { k: KeptEdits; clone: string }

/** "10 Dec, 18:12" in VS Code's language. */
const when = (d: Date | undefined) => (d ? d.toLocaleString(vscode.env.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

const tell = (text: string) => fireAndForget(vscode.window.showInformationMessage(text), 'kept edits: tell')

/** The command: pick kept edits, put them back into their review worktree. */
export async function restoreKeptCommand(store: ReviewStore): Promise<void> {
  const clones = await clonesToList(store)
  const rows: Row[] = []
  for (const clone of clones) {
    for (const k of await listKept(clone)) {
      const files = await keptFiles(clone, k.sha)
      rows.push({
        label: [`#${k.pr}`, when(k.at)].filter(Boolean).join(' · '),
        description: clones.length > 1 ? path.basename(clone) : '',
        ...(files.length ? { detail: fileList(files) } : {}),
        k, clone,
      })
    }
  }
  if (!rows.length) { tell('No kept edits.'); return }
  const picked = await vscode.window.showQuickPick(rows, { title: 'Restore kept edits', placeHolder: 'They go back into the pull request\'s review worktree' })
  if (!picked) return
  const { k, clone } = picked
  const wt = (await listPrWorktrees(clone, folderName())).find((w) => w.pr === k.pr)
  if (!wt) { tell(`Open pull request #${k.pr} first: its edits go back into its review worktree.`); return }
  const back = await applyEdits(wt.path, k.sha)
  if (back === true) {
    await dropEdits(clone, k.ref)
    log().info(`kept edits ${k.ref}: back in ${wt.path}`)
    tell(`Your edits are back in ${path.basename(wt.path)}.`)
    return
  }
  // Refused without conflicting: the worktree has edits of its own in those files.
  if (!back.length) { fireAndForget(showError(`Couldn't restore them over the edits in ${path.basename(wt.path)}: commit or undo those first.`), 'kept edits: tell'); return }
  await showConflicts(wt.path, back)
}
