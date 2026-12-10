// What opening a pull request says, in words (no vscode: unit-tested): the question about edits in its worktree, and
// the one line after it opened (offline, edits kept in a stash).
import { baseName, shortList } from '../core/changedFiles'
import { shortSha } from '../core/prLink'
import type { DirtyInfo, PrWorktree } from './worktree'

/** "a.js, b.js and 2 more" (file names, not paths: the question is short). */
export const fileList = (files: readonly string[]): string => shortList(files.map(baseName))

/** The question about edits: what is at stake on both sides. */
export function dirtyQuestion(name: string, info: DirtyInfo): { message: string; detail: string } {
  const n = info.files.length
  const moved = info.rewritten
    ? 'The pull request was rewritten (force-push).'
    : info.newCommits ? `The pull request has ${info.newCommits} new commit${info.newCommits === 1 ? '' : 's'}.` : 'The pull request has new commits.'
  return {
    message: `${name} has ${n} edited file${n === 1 ? '' : 's'}: ${fileList(info.files)}.`,
    detail: `${moved} Update moves to them and puts your edits back; Discard keeps your edits in a stash.`,
  }
}

/** The one line to show once the pull request opened, if any. */
export function openedNotice(wt: Pick<PrWorktree, 'head' | 'offline' | 'stash'>): string | undefined {
  if (wt.offline) return `Offline: showing ${shortSha(wt.head)}; the pull request may have moved on.`
  if (wt.stash?.conflict) return `Your edits conflict with the new commits: they are kept in the stash "${wt.stash.name}".`
  if (wt.stash) return `Your edits are kept in the stash "${wt.stash.name}".`
  return undefined
}
