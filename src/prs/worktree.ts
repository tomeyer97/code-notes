// The pull request's worktree: <folder>/<repo name>-pr-<n>, detached at the pull request's head. Made with
// `git fetch <remote> pull/<n>/head` and `git worktree add --detach`, so the person's own checkout (its branch, working
// tree and index) is never touched. A pull request from a fork goes to another folder (`folders.fork`, outside the
// person's own trusted folders: its code is a stranger's). Already there: fetched again and moved to the new head; at
// that head already, it is opened as it is (no question). With edits there, the person decides: update and keep them
// (stashed, moved, applied again), open as is, or discard them (left in the stash list). Offline: the worktree as it
// is, or one made from the link's commit when the clone has it. No vscode here (unit-tested on temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { PrFailure } from '../core/prFailure'
import { shortSha, type PrLink } from '../core/prLink'
import { gitTry, NETWORK_GIT } from '../platform/git'
import { oldWorktreeName, worktreeName } from '../platform/prWorktreeFolder'
import { realPath } from './cloneGit'
import { applyEdits, dropEdits, saveEdits, stashName } from './keptEdits'
import { git } from './prGit'
import { editedPaths } from './prWorktrees'
import { branchIsHere, commitsBehind } from './tourGit'

/** Edits in an existing worktree: update it and keep them, open it as it is, or discard them (kept as a stash). */
export type DirtyAnswer = 'keep' | 'asIs' | 'discard'

/** What the question about edits shows: the edited files, and what the pull request did since. */
export interface DirtyInfo {
  files: string[]
  /** Commits the pull request has that the worktree hasn't (undefined: unknown). */
  newCommits?: number
  /** The worktree's commit is no longer in the pull request (a force-push). */
  rewritten: boolean
}

/** The folders pull request worktrees go in: the clone's own pull requests, and forks' (outside trusted folders). */
export interface WorktreeFolders { same: string; fork: string }

export interface WorktreeDeps {
  /** Asked when the worktree has uncommitted changes and the pull request moved on; undefined: cancelled. */
  askDirty(info: DirtyInfo): Promise<DirtyAnswer | undefined>
  log(line: string): void
  /** Where new worktrees go (default: <clone>.worktrees for both). */
  folders?: WorktreeFolders
  /** The notes folder (default .code-notes): the person's notes there are not edits. */
  notesFolder?: string
}

/** The worktree ready to open: where, at which commit, what was done to it, and what to tell the person. */
export interface PrWorktree {
  path: string
  head: string
  state: 'created' | 'moved' | 'asIs' | 'current'
  /** The pull request comes from a fork (its worktree is in the forks' folder). */
  fork: boolean
  /** The network failed: this is the commit on disk (the pull request may have moved on). */
  offline?: boolean
  /** The stash that holds the person's edits (discarded, or kept because putting them back conflicted). */
  stash?: { name: string; conflict: boolean }
}

/** The default folder of a clone's pull request worktrees. */
export const worktreesFolder = (clone: string) => `${path.resolve(clone)}.worktrees`
/** Where pull request `l`'s worktree goes in `folder`. */
export const worktreePath = (folder: string, l: Pick<PrLink, 'repo' | 'pr'>) => path.join(folder, worktreeName(l))

const defaults = (clone: string): WorktreeFolders => ({ same: worktreesFolder(clone), fork: worktreesFolder(clone) })

/** Fetches the pull request's head; its commit. */
async function fetchHead(clone: string, remote: string, l: PrLink, deps: WorktreeDeps): Promise<string> {
  await git(clone, ['fetch', '--no-tags', '--', remote, `pull/${l.pr}/head`], NETWORK_GIT)
  const head = await git(clone, ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])
  if (head !== l.head) deps.log(`pull request #${l.pr}: the link names ${shortSha(l.head)}, ${remote} has ${shortSha(head)} (newer commits): opening that`)
  return head
}

/** The clone's registered worktrees (real paths). */
async function worktreesOf(clone: string): Promise<string[]> {
  const out = await git(clone, ['worktree', 'list', '--porcelain'])
  return out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => realPath(l.slice('worktree '.length)))
}

/** The pull request's worktree the clone has already: in either folder, or by the older name (`pr-<n>`). */
async function existingWorktree(clone: string, l: PrLink, folders: WorktreeFolders): Promise<string | undefined> {
  const registered = new Set(await worktreesOf(clone))
  const candidates = [worktreePath(folders.same, l), worktreePath(folders.fork, l), path.join(worktreesFolder(clone), oldWorktreeName(l.pr))]
  return candidates.find((c) => fs.existsSync(c) && registered.has(realPath(c)))
}

/**
 * Whether the pull request is a fork's, decided once. One folder for both: no difference to make. An existing worktree:
 * by the folder it is in. A new one: unless the remote has the head branch at the pull request's head; offline (no
 * `head`) or without a branch in the link, it counts as a fork: the safe side.
 */
async function isFork(clone: string, remote: string, l: PrLink, folders: WorktreeFolders, o: { wt?: string; head?: string }): Promise<boolean> {
  if (folders.fork === folders.same) return false
  if (o.wt) return realPath(path.dirname(o.wt)) === realPath(folders.fork)
  if (!o.head || !l.branch) return true
  return !(await branchIsHere(clone, remote, l.branch, [o.head]))
}

/** The edited files of a worktree (git status's paths; the person's notes are not edits). */
async function editedFiles(wt: string, notesFolder = '.code-notes'): Promise<string[]> {
  return editedPaths(await git(wt, ['status', '--porcelain=v2', '-z', '--untracked-files=all']), notesFolder)
}

/** Moves the worktree to `head` with the person's edits handled as `answer` says: stashed first in any case
 *  (keptEdits.ts); left in the stash list when discarded, or when putting them back conflicted. */
async function moveWithEdits(wt: string, head: string, l: PrLink, answer: 'keep' | 'discard', deps: WorktreeDeps): Promise<PrWorktree['stash']> {
  const name = stashName(l.pr, answer)
  const sha = await saveEdits(wt, name)
  deps.log(`${wt}: edits stashed as ${shortSha(sha)} ("${name}")`)
  await git(wt, ['checkout', '-q', '--detach', head], NETWORK_GIT)
  if (answer === 'keep' && (await applyEdits(wt, sha))) {
    await dropEdits(wt, sha)
    return undefined
  }
  if (answer === 'keep') deps.log(`${wt}: the edits conflict with the new commits; kept in the stash too`)
  return { name, conflict: answer === 'keep' }
}

/** Moves an existing worktree to `head`, or leaves it as it is when it is there already or the person says so. */
async function update(wt: string, head: string, l: PrLink, deps: WorktreeDeps, fork: boolean): Promise<PrWorktree | undefined> {
  const at = await git(wt, ['rev-parse', 'HEAD'])
  if (at === head) return { path: wt, head, state: 'current', fork }
  const files = await editedFiles(wt, deps.notesFolder)
  if (!files.length) {
    await git(wt, ['checkout', '--detach', head], NETWORK_GIT)
    return { path: wt, head, state: 'moved', fork }
  }
  const behind = await commitsBehind(wt, at, head)
  const answer = await deps.askDirty({ files, newCommits: behind?.count, rewritten: !!behind?.rewritten })
  if (!answer) return undefined
  if (answer === 'asIs') return { path: wt, head: at, state: 'asIs', fork }
  const kept = await moveWithEdits(wt, head, l, answer, deps)
  return { path: wt, head, state: 'moved', fork, ...(kept ? { stash: kept } : {}) }
}

/** A new worktree for `l` at `head` in `folder`. */
async function create(clone: string, l: PrLink, folder: string, head: string, fork: boolean): Promise<PrWorktree> {
  const wt = worktreePath(folder, l)
  if (fs.existsSync(wt)) throw new PrFailure('worktreeFolderTaken', `${wt} exists and is not a worktree of ${clone}`, wt)
  fs.mkdirSync(folder, { recursive: true })
  await git(clone, ['worktree', 'add', '--detach', wt, head], NETWORK_GIT)
  return { path: wt, head, state: 'created', fork }
}

/** Offline: the worktree as it is, or one made from the link's commit when the clone has it; else the failure. */
async function offline(clone: string, l: PrLink, o: { wt?: string; fork: boolean; folder: string }, failure: PrFailure, deps: WorktreeDeps): Promise<PrWorktree> {
  const { wt, fork } = o
  deps.log(`pull request #${l.pr}: ${failure.message}; offline: ${wt ? 'opening the worktree as it is' : 'looking for the link\'s commit here'}`)
  if (wt) {
    const at = await git(wt, ['rev-parse', 'HEAD'])
    // At the link's commit already: nothing was missed.
    return { path: wt, head: at, state: at === l.head ? 'current' : 'asIs', fork, ...(at === l.head ? {} : { offline: true }) }
  }
  const has = await gitTry(clone, ['cat-file', '-e', `${l.head}^{commit}`])
  if (!has.ok) throw failure
  return create(clone, l, o.folder, l.head, fork)
}

/** The pull request's worktree of `clone`, made or brought up to date. Undefined: the person cancelled. */
export async function prepareWorktree(clone: string, remote: string, l: PrLink, deps: WorktreeDeps): Promise<PrWorktree | undefined> {
  const folders = deps.folders ?? defaults(clone)
  let head: string | undefined, failure: PrFailure | undefined
  try {
    head = await fetchHead(clone, remote, l, deps)
  } catch (e) {
    if (!(e instanceof PrFailure && e.kind === 'network')) throw e
    failure = e
  }
  // A worktree whose folder was deleted is still registered until pruned: then it can be added again.
  await git(clone, ['worktree', 'prune'])
  const wt = await existingWorktree(clone, l, folders)
  const fork = await isFork(clone, remote, l, folders, { wt, head })
  const folder = fork ? folders.fork : folders.same
  if (!head) return offline(clone, l, { wt, fork, folder }, failure!, deps)
  if (wt) return update(wt, head, l, deps, fork)
  return create(clone, l, folder, head, fork)
}
