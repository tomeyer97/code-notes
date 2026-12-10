// The pull request's worktree: <folder>/<repo name>-pr-<n>, detached at the pull request's head. Made with
// `git fetch <remote> pull/<n>/head` and `git worktree add --detach`, so the person's own checkout (its branch, working
// tree and index) is never touched. A pull request from a fork goes to another folder (`folders.fork`, outside the
// person's own trusted folders: its code is a stranger's). Already there: fetched again and moved to the new head; at
// that head already, it is opened as it is (no question). With edits there, the person decides: update and keep them
// (saved, moved, put back), open as is, or discard them (kept in the stash list). Offline: the worktree as it is, or one made
// from the link's commit when the clone has it. No vscode here (unit-tested on temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { failureOfGit, PrFailure } from '../core/prFailure'
import type { PrLink } from '../core/prLink'
import { gitTry, NETWORK_GIT, statusPaths, type GitLimits } from '../platform/git'
import { realPath } from './cloneGit'
import { keepInStash, moveClean, putBack, saveEdits } from './keptEdits'
import { commitsBehind } from './tourGit'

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
/** The worktree folder's name: the repository and the pull request ("shop-pr-12"), so windows can be told apart. */
export const worktreeName = (l: Pick<PrLink, 'repo' | 'pr'>) => `${l.repo.split('/')[1]}-pr-${l.pr}`
/** Where pull request `l`'s worktree goes in `folder`. */
export const worktreePath = (folder: string, l: Pick<PrLink, 'repo' | 'pr'>) => path.join(folder, worktreeName(l))

const defaults = (clone: string): WorktreeFolders => ({ same: worktreesFolder(clone), fork: worktreesFolder(clone) })

/** Runs git; a failure stops the flow as a PrFailure (git's words go into its detail, for the log). */
async function git(cwd: string, args: string[], limits?: GitLimits): Promise<string> {
  const r = await gitTry(cwd, args, limits)
  if (!r.ok) throw new PrFailure(failureOfGit(r.err, r.spawnFailed), `git ${args.join(' ')}: ${r.err}`)
  return r.out
}

/** Fetches the pull request's head; its commit. */
async function fetchHead(clone: string, remote: string, l: PrLink, deps: WorktreeDeps): Promise<string> {
  await git(clone, ['fetch', '--no-tags', '--', remote, `pull/${l.pr}/head`], NETWORK_GIT)
  const head = await git(clone, ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])
  if (head !== l.head) deps.log(`pull request #${l.pr}: the link names ${l.head.slice(0, 12)}, ${remote} has ${head.slice(0, 12)} (newer commits): opening that`)
  return head
}

/** The pull request's head branch is in the clone's repository (not a fork's): the remote has it at `head`. Unknown
 *  (no branch in the link, offline) counts as a fork: the safe side. */
export async function isSameRepo(clone: string, remote: string, branch: string | undefined, head: string): Promise<boolean> {
  if (!branch) return false
  const r = await gitTry(clone, ['ls-remote', '--heads', remote, `refs/heads/${branch}`], NETWORK_GIT)
  return r.ok && r.out.split(/\s+/)[0] === head
}

/** The clone's registered worktrees (real paths). */
async function worktreesOf(clone: string): Promise<string[]> {
  const out = await git(clone, ['worktree', 'list', '--porcelain'])
  return out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => realPath(l.slice('worktree '.length)))
}

/** The pull request's worktree the clone has already: in either folder, or by the older name (`pr-<n>`). */
async function existingWorktree(clone: string, l: PrLink, folders: WorktreeFolders): Promise<string | undefined> {
  const registered = new Set(await worktreesOf(clone))
  const candidates = [worktreePath(folders.same, l), worktreePath(folders.fork, l), path.join(worktreesFolder(clone), `pr-${l.pr}`)]
  return candidates.find((c) => fs.existsSync(c) && registered.has(realPath(c)))
}

const isFork = (wt: string, folders: WorktreeFolders) => folders.fork !== folders.same && realPath(path.dirname(wt)) === realPath(folders.fork)

/** The edited files of a worktree (git status's paths). */
async function editedFiles(wt: string): Promise<string[]> {
  return statusPaths(await git(wt, ['status', '--porcelain=v2', '-z', '--untracked-files=all']))
}

/** Moves the worktree to `head` with the person's edits handled as `answer` says: saved first in any case
 *  (keptEdits.ts); kept in the stash list when discarded, or when putting them back conflicted. */
async function moveWithEdits(wt: string, head: string, l: PrLink, answer: 'keep' | 'discard', deps: WorktreeDeps): Promise<PrWorktree['stash']> {
  const name = answer === 'keep' ? `code-notes: pull request #${l.pr} edits` : `code-notes: pull request #${l.pr} edits (discarded)`
  let sha: string
  try {
    sha = await saveEdits(wt, name)
    deps.log(`${wt}: edits saved as ${sha.slice(0, 12)} ("${name}")`)
    await moveClean(wt, head)
  } catch (e) {
    throw new PrFailure('git', e instanceof Error ? e.message : String(e))
  }
  if (answer === 'keep' && (await putBack(wt, sha))) return undefined
  await keepInStash(wt, sha, name)
  if (answer === 'keep') deps.log(`${wt}: the edits conflict with the new commits; kept in the stash too`)
  return { name, conflict: answer === 'keep' }
}

/** Moves an existing worktree to `head`, or leaves it as it is when it is there already or the person says so. */
async function update(wt: string, head: string, l: PrLink, deps: WorktreeDeps, fork: boolean): Promise<PrWorktree | undefined> {
  const at = await git(wt, ['rev-parse', 'HEAD'])
  if (at === head) return { path: wt, head, state: 'current', fork }
  const files = await editedFiles(wt)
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
  if (fs.existsSync(wt)) throw new PrFailure('worktreeFolderTaken', `${wt} exists and is not a worktree of ${clone}`)
  fs.mkdirSync(folder, { recursive: true })
  await git(clone, ['worktree', 'add', '--detach', wt, head], NETWORK_GIT)
  return { path: wt, head, state: 'created', fork }
}

/** Offline: the worktree as it is, or one made from the link's commit when the clone has it; else the failure. */
async function offline(clone: string, l: PrLink, folders: WorktreeFolders, failure: PrFailure, deps: WorktreeDeps): Promise<PrWorktree> {
  await git(clone, ['worktree', 'prune'])
  const wt = await existingWorktree(clone, l, folders)
  deps.log(`pull request #${l.pr}: ${failure.message}; offline: ${wt ? 'opening the worktree as it is' : 'looking for the link\'s commit here'}`)
  if (wt) {
    const at = await git(wt, ['rev-parse', 'HEAD'])
    // At the link's commit already: nothing was missed.
    return { path: wt, head: at, state: at === l.head ? 'current' : 'asIs', fork: isFork(wt, folders), ...(at === l.head ? {} : { offline: true }) }
  }
  const has = await gitTry(clone, ['cat-file', '-e', `${l.head}^{commit}`])
  if (!has.ok) throw failure
  // Fork or not can't be asked offline: the safe side.
  const fork = folders.fork !== folders.same
  return create(clone, l, folders.fork, l.head, fork)
}

/** The pull request's worktree of `clone`, made or brought up to date. Undefined: the person cancelled. */
export async function prepareWorktree(clone: string, remote: string, l: PrLink, deps: WorktreeDeps): Promise<PrWorktree | undefined> {
  const folders = deps.folders ?? defaults(clone)
  let head: string
  try {
    head = await fetchHead(clone, remote, l, deps)
  } catch (e) {
    if (e instanceof PrFailure && e.kind === 'network') return offline(clone, l, folders, e, deps)
    throw e
  }
  // A worktree whose folder was deleted is still registered until pruned: then it can be added again.
  await git(clone, ['worktree', 'prune'])
  const wt = await existingWorktree(clone, l, folders)
  if (wt) return update(wt, head, l, deps, isFork(wt, folders))
  const same = folders.fork === folders.same || (await isSameRepo(clone, remote, l.branch, head))
  return create(clone, l, same ? folders.same : folders.fork, head, !same)
}
