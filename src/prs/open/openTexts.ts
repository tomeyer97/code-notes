// What opening a pull request says, in words (no vscode: unit-tested): its progress title, the questions on the way (a
// host other than github.com, the person's own checkout of the branch, edits in its worktree, unsaved files before
// the window switches, a tour being written), each with its buttons, and what is said after it opened (offline, the
// person's commits kept on a branch, edits that conflicted).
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

/** A tour of the window's pull request is being written: switching stops it. */
export const SWITCH_ANYWAY = 'Switch Anyway'
export const writingQuestion = (writing: number, pr: number): Question => ({
  message: `A tour of #${writing} is being written.`,
  detail: `Switching this window to #${pr} stops it.`,
})

/** The link of the pull request whose tour is being written here: its worktree stays as it is until that is done. */
export const stillWriting = (pr: number) => `The tour of #${pr} is being written. Click the link again after that for newer commits.`

/** The window didn't switch (the person cancelled, or a file stayed unsaved). */
export const notOpened = (pr: number) => `Pull request #${pr} was not opened.`

/** The answer to the question about edits (and the person's own commits): update and keep them (the only one but
 *  cancel). */
export const KEEP_EDITS = 'Update, Keep My Edits'
export const KEEP_COMMITS = 'Update, Keep My Commits'
export const keepButton = (info: Pick<DirtyInfo, 'files'>) => (info.files.length ? KEEP_EDITS : KEEP_COMMITS)

/** "1 commit of yours ("Fix typo")", "3 commits of yours". */
const yourCommits = (cs: readonly { subject: string }[]) =>
  `${plural(cs.length, 'commit')} of yours${cs.length === 1 ? ` ("${cs[0].subject.slice(0, 60)}")` : ''}`

/** The question about edits and the person's own commits: the files, the commits, how far the pull request moved
 *  ("a1b2c3d → e4f5a6b"), and where each is kept. */
export function dirtyQuestion(name: string, info: DirtyInfo): { message: string; detail: string } {
  const n = info.files.length
  const commits = info.commits ?? []
  const shas = `${shortSha(info.from)} → ${shortSha(info.to)}`
  const newCommits = info.newCommits ? plural(info.newCommits, 'new commit') : 'new commits'
  const moved = info.rewritten ? `The pull request was force-pushed (${shas}).` : `The pull request has ${newCommits} (${shas}).`
  const filesPart = n ? `${plural(n, 'edited file')}: ${fileList(info.files)}` : ''
  const commitsPart = commits.length ? yourCommits(commits) : ''
  const commitWord = commits.length === 1 ? 'commit' : 'commits'
  const branchPart = commits.length && info.branch ? `keeps your ${commitWord} on branch ${info.branch}` : ''
  const editsPart = n ? 'puts your edits back' : ''
  return {
    message: `${name} has ${[filesPart, commitsPart].filter(Boolean).join(' and ')}.`,
    detail: `${moved} Update moves the worktree to the new head and ${[branchPart, editsPart].filter(Boolean).join(' and ')}.`,
  }
}

/** The one line to show once the pull request opened, if any (edits that conflicted are a question of their own:
 *  conflictQuestion). */
export function openedNotice(wt: Pick<PrWorktree, 'head' | 'offline' | 'branch'>): string | undefined {
  if (wt.offline) return `Offline: showing ${shortSha(wt.head)}; the pull request may have moved on.`
  if (wt.branch) return `Your commits are on branch ${wt.branch}.`
  return undefined
}

/** Kept edits that conflict with the new commits: the files named, Open; the edits as they were are a command away. */
export function conflictQuestion(files: readonly string[]): Question & { open: string } {
  return {
    message: files.length ? `Your edits conflict with the new commits in ${fileList(files)}.` : 'Your edits conflict with the new commits.',
    detail: 'The files have conflict markers. Your edits as they were: Restore Kept Edits….',
    open: files.length === 1 ? `Open ${fileList(files)}` : 'Open the Files',
  }
}
