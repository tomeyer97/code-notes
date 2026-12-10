// The pull request's worktree: <folder>/<repo name>-pr-<n>, detached at the pull request's head. Made with
// `git fetch <remote> pull/<n>/head` and `git worktree add --detach`, so the person's own checkout (its branch, working
// tree and index) is never touched. A pull request from a fork goes to another folder (`folders.fork`, outside the
// person's own trusted folders: its code is a stranger's). Already there: fetched again and moved to the new head; at
// that head already, it is opened as it is (no question). With edits there, or commits of the person's own on top of
// the commit it was put at, the person is asked once: update and keep them (the commits on a branch of their own; the
// edits saved under the extension's own ref, moved, applied again: keptEdits.ts), or cancel. Offline: the worktree as
// it is, or one made from the link's commit when the clone has it. The worktree folder is checked before it is made (a
// system folder, one that can't be made: said, naming it: platform/folderCheck.ts). Fork or not: forkCheck.ts. No
// vscode here (unit-tested on temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { definedOnly } from '../../core/objects'
import { PrFailure } from '../../core/prFailure'
import { shortSha, type PrLink } from '../../core/prLink'
import { makeFolder } from '../../platform/folderCheck'
import { gitTry, hasCommit, NETWORK_GIT } from '../../platform/git'
import { oldWorktreeName, worktreeName } from '../../platform/prWorktreeFolder'
import { realPath } from './cloneGit'
import { forkOf } from './forkCheck'
import { keepCommits, keptBranch, keptRef, putBack, saveEdits } from './keptEdits'
import { checkoutDetached, git } from './openGit'
import { editedPaths } from '../cleanup/listWorktrees'
import { commitsBehind } from '../tour/tourGit'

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
  /** What GitHub said of the pull request (its head repository another than the base's: a fork's), when it could be
   *  asked: it wins over what git can tell. */
  github?: { fork?: boolean }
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

/** The default folder of a clone's pull request worktrees. */
export const worktreesFolder = (clone: string) => `${path.resolve(clone)}.worktrees`
/** Where pull request `l`'s worktree goes in `folder`. */
export const worktreePath = (folder: string, l: Pick<PrLink, 'repo' | 'pr'>) => path.join(folder, worktreeName(l))

const defaults = (clone: string): WorktreeFolders => ({ same: worktreesFolder(clone), fork: worktreesFolder(clone) })

/** Fetches the pull request's head; its commit. GitHub updates `pull/<n>/head` a few seconds after a push: when the
 *  link (its head is GitHub's when GitHub could be asked) names a newer commit of the pull request, that commit is
 *  fetched itself and opened. A link's commit that isn't part of the pull request (an old or edited link) is said. */
async function fetchHead(clone: string, remote: string, l: PrLink, deps: WorktreeDeps): Promise<string> {
  await git(clone, ['fetch', '--no-tags', '--', remote, `pull/${l.pr}/head`], NETWORK_GIT)
  const head = await git(clone, ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])
  if (head === l.head) return head
  const say = (s: string) => deps.log(`pull request #${l.pr}: the link names ${shortSha(l.head)}, ${remote}'s pull/${l.pr}/head is ${shortSha(head)}: ${s}`)
  if (await isAncestor(clone, l.head, head)) {
    say('newer commits: opening that')
    return head
  }
  // The pull ref lags behind a push: the link's commit, fetched itself, when it follows the fetched head.
  const fetched = await gitTry(clone, ['fetch', '--no-tags', '--', remote, l.head], NETWORK_GIT)
  if (fetched.ok && (await isAncestor(clone, head, l.head))) {
    say('GitHub hasn\'t moved its pull ref yet: opening the link\'s newer commit')
    return l.head
  }
  say(`the link's commit isn't part of pull request #${l.pr}: opening its current head`)
  return head
}

/** `a` is `b` or one of its ancestors (both known here). */
const isAncestor = async (clone: string, a: string, b: string): Promise<boolean> =>
  (await hasCommit(clone, a)) && (await gitTry(clone, ['merge-base', '--is-ancestor', a, b])).ok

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
  await checkoutDetached(wt, head)
  const applied = await putBack(wt, sha, ref)
  if (applied === true) return undefined
  deps.log(`${wt}: the edits conflict with the new commits in ${applied.join(', ')}; kept in ${ref} too`)
  return { ref, files: applied }
}

/** The commit the worktree was last moved to, from its own HEAD's reflog (the last checkout); undefined: none said. */
async function lastCheckout(wt: string): Promise<string | undefined> {
  const r = await gitTry(wt, ['log', '-g', '-n', '100', '--format=%H%x09%gs', 'HEAD'])
  if (!r.ok) return undefined
  return r.out.split('\n').map((l) => l.split('\t')).find(([, gs]) => gs?.startsWith('checkout:'))?.[0]
}

/** The person's own commits in the worktree at `at`: those on top of the commit it was last put at (`base`: its
 *  record's; else its last checkout's), never one the pull request has (`head`). Neither known: none (never a guess:
 *  a question about commits that are the pull request's own would be noise). */
export async function localCommits(wt: string, at: string, head: string, base: string | undefined): Promise<LocalCommit[]> {
  const from = (await hasCommit(wt, base)) ? base : await lastCheckout(wt)
  if (!from || !(await hasCommit(wt, from))) return []
  const log = await gitTry(wt, ['log', '--format=%H%x09%s', at, '--not', from, head])
  if (!log.ok || !log.out) return []
  return log.out.split('\n').map((line) => line.split('\t')).map(([sha, ...subject]) => ({ sha, subject: subject.join('\t') }))
}

/** Moves an existing worktree to `head`, or leaves it as it is when it is there already. The person's edits and own
 *  commits are asked about first, then kept (keptEdits.ts: the commits on a branch, the edits under a ref). */
async function update(wt: string, head: string, l: PrLink, deps: WorktreeDeps, fork: boolean | undefined): Promise<PrWorktree | undefined> {
  const at = await git(wt, ['rev-parse', 'HEAD'])
  if (at === head) return { path: wt, head, state: 'current', fork }
  const files = await editedFiles(wt, deps.notesFolder)
  const commits = await localCommits(wt, at, head, await deps.recordedHead?.(wt))
  const moved: PrWorktree = { path: wt, head, state: 'moved', fork }
  if (!files.length && !commits.length) {
    await checkoutDetached(wt, head)
    return moved
  }
  const branch = commits.length ? keptBranch(l.pr, deps.now?.() ?? new Date()) : undefined
  if ((await deps.askDirty(await dirtyInfo(wt, { files, commits, branch, at, head }))) !== 'keep') return undefined
  if (branch) {
    await keepCommits(wt, branch, at)
    deps.log(`${wt}: ${commits.length} commit(s) of the person's kept on branch ${branch}`)
  }
  const kept = files.length ? await moveWithEdits(wt, head, l, deps) : undefined
  if (!files.length) await checkoutDetached(wt, head)
  return definedOnly({ ...moved, kept, branch })
}

/** What the question about edits shows (DirtyInfo): how far the pull request moved from `at` to `head` too. */
async function dirtyInfo(
  wt: string, o: { files: string[]; commits: LocalCommit[]; branch?: string; at: string; head: string },
): Promise<DirtyInfo> {
  const behind = await commitsBehind(wt, o.at, o.head)
  const kept = o.branch ? { commits: o.commits, branch: o.branch } : {}
  return { files: o.files, ...kept, newCommits: behind?.count, rewritten: !!behind?.rewritten, from: o.at, to: o.head }
}

/** A new worktree for `l` at `head` in `folder`. */
async function create(clone: string, l: PrLink, folder: string, head: string, fork: boolean | undefined): Promise<PrWorktree> {
  const wt = worktreePath(folder, l)
  const bad = await makeFolder(folder)
  if (bad) throw new PrFailure('worktreeFolderBad', `${folder}: ${bad.detail}`, folder, bad.why)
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
  if (!(await hasCommit(clone, l.head))) throw failure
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
  const fork = await forkOf({ clone, remote, l, folders, wt, head, github: deps.github, recordedFork: deps.recordedFork })
  // Unknown: the forks' folder (outside the person's trusted folders), the safe side.
  const folder = fork === false ? folders.same : folders.fork
  if (!head) return offline(clone, l, { wt, fork, folder }, failure!, deps)
  if (wt) return update(wt, head, l, deps, fork)
  return create(clone, l, folder, head, fork)
}
