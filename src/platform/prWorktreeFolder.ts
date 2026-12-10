// Whether a folder is a pull request's worktree (src/prs/worktree.ts makes them: "<repo>-pr-<n>", or "pr-<n>" before,
// a linked worktree whose .git is a file). Asked synchronously by features that must never write into one: a click
// on a pull request link must leave its worktree clean (no file of ours in `git status`).
import * as fs from 'fs'
import * as path from 'path'

export const PR_WORKTREE_NAME = /^(?:.+-)?pr-[1-9][0-9]*$/

export function isPrWorktreeFolder(dir: string): boolean {
  if (!PR_WORKTREE_NAME.test(path.basename(dir))) return false
  try { return fs.statSync(path.join(dir, '.git')).isFile() } catch { return false }
}
