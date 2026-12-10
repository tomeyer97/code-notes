// What opening a pull request says, in words (no vscode: unit-tested): the question about edits in its worktree, and
// the one line after it opened (offline, edits that conflicted and are kept).
import { baseName, shortList } from '../core/changedFiles'
import { shortSha } from '../core/prLink'
import { plural } from '../core/text'
import type { DirtyInfo, PrWorktree } from './worktree'

/** "a.js, b.js and 2 more" (file names, not paths: the question is short). */
export const fileList = (files: readonly string[]): string => shortList(files.map(baseName))

/** The question about edits: the files, and how far the pull request moved ("a1b2c3d → e4f5a6b"). */
export function dirtyQuestion(name: string, info: DirtyInfo): { message: string; detail: string } {
  const n = info.files.length
  const shas = `${shortSha(info.from)} → ${shortSha(info.to)}`
  const moved = info.rewritten
    ? `The pull request was force-pushed (${shas}).`
    : `The pull request has ${info.newCommits ? plural(info.newCommits, 'new commit') : 'new commits'} (${shas}).`
  return {
    message: `${name} has ${plural(n, 'edited file')}: ${fileList(info.files)}.`,
    detail: `${moved} Update moves the worktree to the new head and puts your edits back.`,
  }
}

/** The one line to show once the pull request opened, if any. */
export function openedNotice(wt: Pick<PrWorktree, 'head' | 'offline' | 'kept'>): string | undefined {
  if (wt.offline) return `Offline: showing ${shortSha(wt.head)}; the pull request may have moved on.`
  if (wt.kept) return `Your edits conflict with the new commits (markers in the files). As they were: git stash apply ${wt.kept.ref}`
  return undefined
}
