// What the notes folder's .gitignore says, the one rule (notesFolder.ts writes it; a journey run's staging folder asks
// for it first, src/write/claudeRun.ts). Kept out of git (codeNotes.ignoreInGit, the default): everything, itself too.
// Shared through git: only the trash (deleted notes). In a pull request's worktree: everything, whatever the setting
// (a note or a tour written there must never show as an edit of the pull request), and a .gitignore the branch has is
// left as it is. No vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { isPrWorktreeFolder } from '../platform/prWorktreeFolder'

export const GITIGNORE = '.gitignore'

/** The .gitignore's text. */
export const gitignoreText = (o: { ignoreInGit: boolean; prWorktree: boolean }) => (o.ignoreInGit || o.prWorktree ? '*\n' : '.trash/\n')

/** In a pull request's worktree (`repo`), the notes folder's .gitignore, written when there is none (the branch's is
 *  kept): before anything is written into the folder. True when `repo` is such a worktree. Synchronous: callers make a
 *  folder in it right after. */
export function ignoreNotesInWorktree(repo: string, notesFolder: string): boolean {
  if (!isPrWorktreeFolder(repo)) return false
  const file = path.join(repo, notesFolder, GITIGNORE)
  if (fs.existsSync(file)) return true
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, gitignoreText({ ignoreInGit: true, prWorktree: true }))
  return true
}
