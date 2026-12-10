// The names of a pull request's folders, made, recognised and read in this one place: a clone is cloned into
// <repo name>, its pull request's worktree is "<repo name>-pr-<n>" ("pr-<n>" before), a linked worktree whose .git is
// a file. Asked synchronously by features that must never write into one: a click on a pull request link must leave
// its worktree clean (no file of ours in `git status`). No vscode here.
import * as fs from 'fs'
import * as path from 'path'
import type { PrLink } from '../core/prLink'

const NAME = /^(?:.+-)?pr-([1-9][0-9]*)$/

/** The repository's name, without its owner ("octo/shop": "shop"): the folder a clone goes in. */
export const repoName = (l: Pick<PrLink, 'repo'>) => l.repo.split('/')[1]

/** The worktree folder's name: the repository and the pull request ("shop-pr-12"), so windows can be told apart. */
export const worktreeName = (l: Pick<PrLink, 'repo' | 'pr'>) => `${repoName(l)}-pr-${l.pr}`

/** The name the worktrees had before ("pr-12"). */
export const oldWorktreeName = (pr: number) => `pr-${pr}`

/** The pull request number a folder name says, when it is a worktree's name (either form). */
export function prOfWorktreeName(name: string): number | undefined {
  const m = NAME.exec(name)
  return m ? Number(m[1]) : undefined
}

export function isPrWorktreeFolder(dir: string): boolean {
  if (prOfWorktreeName(path.basename(dir)) === undefined) return false
  try { return fs.statSync(path.join(dir, '.git')).isFile() } catch { return false }
}

/** In a pull request's worktree the notes folder ignores everything in it, itself too (`*` in its own .gitignore): a
 *  note or a tour being written there never shows as an edit of the pull request. A .gitignore that is there already
 *  (the branch's) is left as it is. */
export function ignoreNotesInWorktree(dir: string, notesFolder: string): void {
  if (!isPrWorktreeFolder(dir)) return
  const file = path.join(dir, notesFolder, '.gitignore')
  if (fs.existsSync(file)) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '*\n')
}
