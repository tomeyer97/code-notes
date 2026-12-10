// What opening a pull request says, in words (no vscode: unit-tested): its progress title, the questions on the way (a
// host other than github.com, the person's own checkout of the branch, edits in its worktree, unsaved files before
// the window switches), each with its buttons, and the one line after it opened (offline, edits that conflicted and
// are kept).
import { baseName, shortList } from '../../core/changedFiles'
import { prLabel } from '../../core/prFailure'
import { shortSha, type PrLink } from '../../core/prLink'
import { plural } from '../../core/text'
import type { DirtyInfo, PrWorktree } from './prepareWorktree'

/** "a.js, b.js and 2 more" (file names, not paths: the question is short). */
export const fileList = (files: readonly string[]): string => shortList(files.map(baseName))

/** A question in a modal: its line, and the detail under it. */
export interface Question { message: string; detail: string }

/** The progress notification's title while the pull request opens. */
export const openingTitle = (l: Pick<PrLink, 'pr' | 'repo' | 'host'>) => `Opening pull request ${prLabel(l)}…`

/** The button of a failure that can be looked at on GitHub (the pull request isn't found). */
export const ON_GITHUB = 'Open on GitHub'

/** A host other than github.com, asked about once: its question and its one button. */
export function hostQuestion(l: Pick<PrLink, 'host' | 'repo'>): Question & { yes: string } {
  return {
    message: `Open pull requests from ${l.host}?`,
    detail: `This link is to ${l.host}/${l.repo}, not github.com. Open it only if your team uses ${l.host}: its code will be fetched from there.`,
    yes: `Open from ${l.host}`,
  }
}

/** The person's own clone has the branch checked out: open the pull request there, or in a review worktree. */
export const OPEN_THERE = 'Open There'
export const REVIEW_WORKTREE = 'Review Worktree'
export const ownCheckoutQuestion = (branch: string, pr: number): Question => ({
  message: `Your clone has ${branch} checked out.`,
  detail: `Open pull request #${pr} there, on your branch, or in a review worktree (a separate copy at its head)?`,
})

/** "feat/x is checked out in this window." (Open There, from that window). */
export const checkedOutHere = (branch: string) => `${branch} is checked out in this window.`

/** Unsaved files before the window switches to pull request `pr`: save them and switch, or a window of its own. */
export const SAVE_AND_SWITCH = 'Save and Switch'
export const NEW_WINDOW = 'Open in a New Window'
export const switchQuestion = (pr: number, unsaved: readonly string[]): Question => ({
  message: `Switch this window to pull request #${pr}?`,
  detail: `${fileList(unsaved)} ${unsaved.length === 1 ? 'has' : 'have'} unsaved changes.`,
})

/** The window didn't switch (the person cancelled, or a file stayed unsaved). */
export const notOpened = (pr: number) => `Pull request #${pr} was not opened.`

/** The answer to the question about edits: update and keep them (the only one but cancel). */
export const KEEP_EDITS = 'Update, Keep My Edits'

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
