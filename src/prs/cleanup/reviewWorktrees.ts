// What the cleanup commands share: a message nobody waits on, a review worktree looked up by its pull request or its
// path, and the question before removing worktrees with something to lose.
import * as vscode from 'vscode'
import { folderName } from '../../notes/notesFolder'
import { ask, type ModalQuestion } from '../../platform/ask'
import { fireAndForget } from '../../platform/run'
import { realPath } from '../open/cloneGit'
import { listPrWorktrees, type ListedWorktree } from './listWorktrees'

/** A message nobody waits on. */
export const tell = (text: string) => fireAndForget(vscode.window.showInformationMessage(text), 'review worktrees: tell')

/** The review worktree of `clone` for pull request `which` (its number), or at `which` (its path). */
export async function reviewWorktreeOf(clone: string, which: number | string): Promise<ListedWorktree | undefined> {
  const is = (w: ListedWorktree) => (typeof which === 'number' ? w.pr === which : realPath(w.path) === realPath(which))
  return (await listPrWorktrees(clone, folderName())).find(is)
}

/** Removing goes ahead: the person said `yes` to `q` (cancel removes nothing). */
export async function confirmRemoval(q: ModalQuestion, yes: string): Promise<boolean> {
  return (await ask(q, [yes])) === yes
}
