// Kept edits that conflicted as the worktree moved to the pull request's new head (keptEdits.ts): one question naming
// the files (openTexts.ts conflictQuestion), with Open. Asked as the window opens on the worktree, and after Restore
// Kept Edits….
import * as path from 'path'
import * as vscode from 'vscode'
import { ask } from '../../platform/ask'
import { conflictQuestion } from './openTexts'

/** Kept edits that conflict in `files` of the worktree `wt`: one question naming them; Open opens them. */
export async function showConflicts(wt: string, files: readonly string[]): Promise<void> {
  const q = conflictQuestion(files)
  if (!(await ask(q, files.length ? [q.open] : []))) return
  for (const f of files) await vscode.window.showTextDocument(vscode.Uri.file(path.join(wt, f)), { preview: false })
}
