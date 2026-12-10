// The pull request's worktree: <folder>/<repo name>-pr-<n>, detached at the pull request's head. Made with
// `git fetch <remote> pull/<n>/head` and `git worktree add --detach`, so the person's own checkout (its branch, working
// tree and index) is never touched. A pull request from a fork goes to another folder (`folders.fork`, outside the
// person's own trusted folders: its code is a stranger's). Already there: fetched again and moved to the new head; at
// that head already, it is opened as it is (no question). With edits there, or commits of the person's own on top of
// the commit it was put at, the person is asked once: update and keep them (the commits on a branch of their own; the
// edits saved under the extension's own ref, moved, applied again: keptEdits.ts), or cancel. Offline: the worktree as
// it is, or one made from the link's commit when the clone has it. The worktree folder is checked before it is made (a
// system folder, one that can't be made: said, naming it). No vscode here (unit-tested on temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { PrFailure } from '../../core/prFailure'
import { shortSha, type PrLink } from '../../core/prLink'
import { gitTry, NETWORK_GIT } from '../../platform/git'
import { oldWorktreeName, worktreeName } from '../../platform/prWorktreeFolder'
import { realPath } from './cloneGit'
import { applyEdits, dropEdits, keptBranch, keptRef, saveEdits } from './keptEdits'
import { git } from './openGit'
import { editedPaths } from '../cleanup/listWorktrees'
import { branchIsHere, commitsBehind } from '../tour/tourGit'

/** Edits in an existing worktree and the pull request moved on: update it and keep them (the only answer but cancel). */
export type DirtyAnswer = 'keep'

/** A commit of the person's own in a review worktree (not on the pull request). */
export interface LocalCommit { sha: string; subject: string }

/** What the question about edits shows: the edited files, the person's own commits, and what the pull request did
 *  since. */
export interface DirtyInfo {
  files: string[]
  /** Commits made in the worktree on top of the commit it was put at; they go on `branch`. */
  commits?: LocalCommit[]
  branch?: string
  /** Commits the pull request has that the worktree hasn't (undefined: unknown). */
  newCommits?: number
  /** The worktree's commit is no longer in the pull request (a force-push). */
  rewritten: boolean
  /** The worktree's commit, and the pull request's head it would move to. */
  from: string
  to: string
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
  /** The clock (the kept edits' ref is named by the time). */
  now?: () => Date
  /** What the worktree's record says (a fork or not, as last decided online), when there is one. */
  recordedFork?(wt: string): Promise<boolean | undefined>
  /** The commit the worktree was last put at (its record's), when known: commits on top of it are the person's. */
  recordedHead?(wt: string): Promise<string | undefined>
}

/** The worktree ready to open: where, at which commit, what was done to it, and what to tell the person. */
export interface PrWorktree {
  path: string
  head: string
  state: 'created' | 'moved' | 'asIs' | 'current'
  /** The pull request comes from a fork (its worktree is in the forks' folder); undefined: unknown (offline, and the
   *  clone has not seen the branch at that commit): no fork's warning, but a new worktree goes in the forks' folder. */
  fork: boolean | undefined
  /** The network failed: this is the commit on disk (the pull request may have moved on). */
  offline?: boolean
  /** The ref that still holds the person's edits: putting them back conflicted in `files` (keptEdits.ts). */
  kept?: { ref: string; files: string[] }
  /** The branch the person's own commits were kept on. */
  branch?: string
}

/** A project's manifest and the folder its dependencies install into: the worktree has the one, not the other. */
const DEPS: [manifest: string, installed: string][] = [
  ['package.json', 'node_modules'], ['Pipfile', '.venv'], ['pyproject.toml', '.venv'], ['Gemfile', 'vendor/bundle'], ['composer.json', 'vendor'],
]

/** The worktree's dependencies aren't installed (a new worktree has none: git doesn't carry them). */
export const depsMissing = (wt: string) => DEPS.some(([m, d]) => fs.existsSync(path.join(wt, m)) && !fs.existsSync(path.join(wt, d)))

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

/** The pull request's worktree the clone has already, wherever it is (the folder setting changed since, the link spelled
 *  the repository in another case): a registered worktree named for this pull request, in any case, or by the older
 *  name (`pr-<n>`) beside the clone. The folders given come first. */
async function existingWorktree(clone: string, l: PrLink, folders: WorktreeFolders): Promise<string | undefined> {
  const registered = (await worktreesOf(clone)).filter((w) => fs.existsSync(w))
  const want = [worktreePath(folders.same, l), worktreePath(folders.fork, l)].map(realPath)
  const name = worktreeName(l).toLowerCase()
  const old = realPath(path.join(worktreesFolder(clone), oldWorktreeName(l.pr)))
  return registered.find((w) => want.includes(w)) ?? registered.find((w) => path.basename(w).toLowerCase() === name || w === old)
}

/** Without a branch in the link a fork can't be told: a new worktree counts as one (the safe side), an existing one is
 *  what its folder says. */
const forkByFolder = (folders: WorktreeFolders, wt?: string): boolean => (wt ? realPath(path.dirname(wt)) === realPath(folders.fork) : true)

/** Online: a fork's unless the remote has the head branch at the pull request's head (asked again each time: an
 *  offline guess never sticks). */
const forkOnline = async (clone: string, remote: string, branch: string, head: string): Promise<boolean> =>
  !(await branchIsHere(clone, remote, branch, [head]))

/** Offline: not a fork when the clone last saw the branch at the link's head; else what the worktree's record says;
 *  else unknown (undefined). */
async function forkOffline(clone: string, remote: string, l: PrLink & { branch: string }, wt: string | undefined, deps: WorktreeDeps): Promise<boolean | undefined> {
  const seen = await gitTry(clone, ['rev-parse', '-q', '--verify', `refs/remotes/${remote}/${l.branch}^{commit}`])
  if (seen.ok && seen.out === l.head) return false
  return wt ? deps.recordedFork?.(wt) : undefined
}

/** Whether the pull request is a fork's (undefined: unknown): one folder for both is no difference to make; else by
 *  its folder (no branch in the link), online (`head` fetched) or offline. */
async function isFork(
  clone: string, remote: string, l: PrLink, folders: WorktreeFolders, wt: string | undefined, head: string | undefined, deps: WorktreeDeps,
): Promise<boolean | undefined> {
  if (folders.fork === folders.same) return false
  if (!l.branch) return forkByFolder(folders, wt)
  return head ? forkOnline(clone, remote, l.branch, head) : forkOffline(clone, remote, { ...l, branch: l.branch }, wt, deps)
}

/** The edited files of a worktree (git status's paths; the person's notes are not edits). */
async function editedFiles(wt: string, notesFolder = '.code-notes'): Promise<string[]> {
  return editedPaths(await git(wt, ['status', '--porcelain=v2', '-z', '--untracked-files=all']), notesFolder)
}

/** Moves the worktree to `head` keeping the person's edits: saved under the extension's own ref first (keptEdits.ts),
 *  applied on the new head; the ref is deleted once they applied cleanly, else it stays (and is returned). */
async function moveWithEdits(wt: string, head: string, l: PrLink, deps: WorktreeDeps): Promise<PrWorktree['kept']> {
  const ref = keptRef(l.pr, deps.now?.() ?? new Date())
  const sha = await saveEdits(wt, ref, `code-notes: pull request #${l.pr} edits`)
  deps.log(`${wt}: edits kept as ${shortSha(sha)} (${ref})`)
  await git(wt, ['checkout', '-q', '--detach', head], NETWORK_GIT)
  const applied = await applyEdits(wt, sha)
  if (applied === true) {
    await dropEdits(wt, ref)
    return undefined
  }
  deps.log(`${wt}: the edits conflict with the new commits in ${applied.join(', ')}; kept in ${ref} too`)
  return { ref, files: applied }
}

/** The person's own commits in the worktree at `at`: those on top of the commit it was last put at (`base`), else (not
 *  known) those by the person's git identity that no remote branch has; never one the pull request has (`head`). */
export async function localCommits(wt: string, at: string, head: string, base: string | undefined): Promise<LocalCommit[]> {
  const fmt = '--format=%H%x09%ce%x09%s'
  const known = base && (await gitTry(wt, ['cat-file', '-e', `${base}^{commit}`])).ok
  const log = known
    ? await gitTry(wt, ['log', fmt, at, '--not', base, head])
    : await gitTry(wt, ['log', fmt, at, '--not', head, '--remotes'])
  if (!log.ok || !log.out) return []
  const me = known ? undefined : (await gitTry(wt, ['config', 'user.email'])).out.toLowerCase()
  if (!known && !me) return []
  return log.out.split('\n').map((line) => line.split('\t')).filter(([, email]) => known || email.toLowerCase() === me)
    .map(([sha, , ...subject]) => ({ sha, subject: subject.join('\t') }))
}

/** Moves an existing worktree to `head`, or leaves it as it is when it is there already. The person's edits and own
 *  commits are asked about first, then kept. */
async function update(wt: string, head: string, l: PrLink, deps: WorktreeDeps, fork: boolean | undefined): Promise<PrWorktree | undefined> {
  const at = await git(wt, ['rev-parse', 'HEAD'])
  if (at === head) return { path: wt, head, state: 'current', fork }
  const files = await editedFiles(wt, deps.notesFolder)
  const commits = await localCommits(wt, at, head, await deps.recordedHead?.(wt))
  if (!files.length && !commits.length) {
    await git(wt, ['checkout', '--detach', head], NETWORK_GIT)
    return { path: wt, head, state: 'moved', fork }
  }
  const now = deps.now?.() ?? new Date()
  const branch = commits.length ? keptBranch(l.pr, now) : undefined
  const behind = await commitsBehind(wt, at, head)
  const info: DirtyInfo = { files, ...(branch ? { commits, branch } : {}), newCommits: behind?.count, rewritten: !!behind?.rewritten, from: at, to: head }
  const answer = await deps.askDirty(info)
  if (answer !== 'keep') return undefined
  if (branch) {
    await git(wt, ['branch', branch, at])
    deps.log(`${wt}: ${commits.length} commit(s) of the person's kept on branch ${branch}`)
  }
  const kept = files.length ? await moveWithEdits(wt, head, l, deps) : (await git(wt, ['checkout', '-q', '--detach', head], NETWORK_GIT), undefined)
  return { path: wt, head, state: 'moved', fork, ...(kept ? { kept } : {}), ...(branch ? { branch } : {}) }
}

/** Folders no worktree can go in (making a folder under /proc never returns). */
const SYSTEM_FOLDERS = ['/proc', '/sys', '/dev']
/** How long making the worktree folder may take. */
const MKDIR_MS = 5000

/** Why `folder` can't hold worktrees, before anything is made there; undefined: it may. */
export function systemFolder(folder: string): string | undefined {
  if (process.platform === 'win32') return undefined
  const p = path.resolve(folder)
  return SYSTEM_FOLDERS.some((s) => p === s || p.startsWith(`${s}/`)) ? 'a system folder' : undefined
}

/** A mkdir error in words. */
function mkdirWhy(e: unknown): string {
  const code = (e as NodeJS.ErrnoException)?.code
  if (code === 'EACCES' || code === 'EPERM') return 'permission denied'
  if (code === 'EROFS') return 'read-only'
  if (code === 'ENOTDIR' || code === 'EEXIST') return 'a file is in the way'
  if (code === 'ENOSPC') return 'the disk is full'
  return code ?? (e instanceof Error ? e.message : String(e))
}

/** Makes the worktrees' `folder` (asynchronously, with a time limit: a stuck file system never freezes the window). */
async function makeFolder(folder: string): Promise<void> {
  const bad = systemFolder(folder)
  if (bad) throw new PrFailure('worktreeFolderBad', `${folder}: ${bad}`, folder, bad)
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timed out'), { code: 'it did not answer' })), MKDIR_MS) })
  try {
    await Promise.race([fs.promises.mkdir(folder, { recursive: true }), late])
  } catch (e) {
    throw new PrFailure('worktreeFolderBad', `${folder}: ${e instanceof Error ? e.message : String(e)}`, folder, mkdirWhy(e))
  } finally { clearTimeout(timer) }
}

/** A new worktree for `l` at `head` in `folder`. */
async function create(clone: string, l: PrLink, folder: string, head: string, fork: boolean | undefined): Promise<PrWorktree> {
  const wt = worktreePath(folder, l)
  await makeFolder(folder)
  if (fs.existsSync(wt)) throw new PrFailure('worktreeFolderTaken', `${wt} exists and is not a worktree of ${clone}`, wt)
  await git(clone, ['worktree', 'add', '--detach', wt, head], NETWORK_GIT)
  return { path: wt, head, state: 'created', fork }
}

/** Offline: the worktree as it is, or one made from the link's commit when the clone has it; else the failure. */
async function offline(
  clone: string, l: PrLink, o: { wt?: string; fork: boolean | undefined; folder: string }, failure: PrFailure, deps: WorktreeDeps,
): Promise<PrWorktree> {
  const { wt, fork } = o
  const doing = wt ? 'opening the worktree as it is' : 'looking for the link\'s commit here'
  deps.log(`pull request #${l.pr}: ${failure.message}; offline: ${doing}`)
  if (wt) {
    const at = await git(wt, ['rev-parse', 'HEAD'])
    // At the link's commit already: nothing was missed.
    if (at === l.head) return { path: wt, head: at, state: 'current', fork }
    return { path: wt, head: at, state: 'asIs', fork, offline: true }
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
  const fork = await isFork(clone, remote, l, folders, wt, head, deps)
  // Unknown: the forks' folder (outside the person's trusted folders), the safe side.
  const folder = fork === false ? folders.same : folders.fork
  if (!head) return offline(clone, l, { wt, fork, folder }, failure!, deps)
  if (wt) return update(wt, head, l, deps, fork)
  return create(clone, l, folder, head, fork)
}
