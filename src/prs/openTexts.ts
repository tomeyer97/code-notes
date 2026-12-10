// What opening a pull request says, in words (no vscode: unit-tested): the question about edits in its worktree, and
// the one line after it opened (offline, edits kept in a stash).
import type { DirtyInfo, PrWorktree } from './worktree'

/** How many edited files the question names before "and N more". */
const NAMED = 3

/** "a.js, b.js and 2 more" (file names, not paths: the question is short). */
export function fileList(files: readonly string[]): string {
  const names = files.map((f) => f.split('/').pop() || f)
  if (names.length <= NAMED) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
  return `${names.slice(0, NAMED).join(', ')} and ${names.length - NAMED} more`
}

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
  if (wt.offline) return `Offline: showing ${wt.head.slice(0, 7)}; the pull request may have moved on.`
  if (wt.stash?.conflict) return `Your edits conflict with the new commits: they are kept in the stash "${wt.stash.name}".`
  if (wt.stash) return `Your edits are kept in the stash "${wt.stash.name}".`
  return undefined
}
