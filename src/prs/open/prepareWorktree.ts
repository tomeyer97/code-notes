// The pull request's worktree: <folder>/<repo name>-pr-<n>, detached at the pull request's head. Made with
// `git fetch <remote> pull/<n>/head` and `git worktree add --detach`, so the person's own checkout (its branch, working
// tree and index) is never touched. A pull request from a fork goes to another folder (`folders.fork`, outside the
// person's own trusted folders: its code is a stranger's). Already there: fetched again and moved to the new head; at
// that head already, it is opened as it is (no question). With edits there, the person is asked once: update and keep
// them (saved under the extension's own ref, moved, applied again: keptEdits.ts), or cancel. Offline: the worktree as
// it is, or one made from the link's commit when the clone has it. No vscode here (unit-tested on temporary
// repositories).
import * as fs from 'fs'
import * as path from 'path'
import { PrFailure } from '../../core/prFailure'
import { shortSha, type PrLink } from '../../core/prLink'
import { gitTry, NETWORK_GIT } from '../../platform/git'
import { oldWorktreeName, worktreeName } from '../../platform/prWorktreeFolder'
import { realPath } from './cloneGit'
import { applyEdits, dropEdits, keptRef, saveEdits } from './keptEdits'
import { git } from './openGit'
import { editedPaths } from '../cleanup/listWorktrees'
import { branchAt, branchIsHere, commitsBehind } from '../tour/tourGit'

/** Edits in an existing worktree and the pull request moved on: update it and keep them (the only answer but cancel). */
export type DirtyAnswer = 'keep'

/** What the question about edits shows: the edited files, and what the pull request did since. */
export interface DirtyInfo {
  files: string[]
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
  /** The ref that still holds the person's edits: putting them back conflicted (keptEdits.ts). */
  kept?: { ref: string }
}

/** A project's manifest and the folder its dependencies install into: the worktree has the one, not the other. */
const DEPS: [manifest: string, installed: string][] = [
  ['package.json', 'node_modules'], ['Pipfile', '.venv'], ['pyproject.toml', '.venv'], ['Gemfile', 'vendor/bundle'], ['composer.json', 'vendor'],
]

/** How deep below the worktree a project's manifest is looked for (a monorepo's services/api/package.json). */
const DEPS_DEPTH = 2

/** The folders a manifest is looked for in: the worktree and its folders up to DEPS_DEPTH deep (hidden ones and
 *  install folders left out). */
function projectFolders(dir: string, depth = DEPS_DEPTH): string[] {
  if (depth === 0) return [dir]
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { /* unreadable: only the folder itself */ }
  const skip = new Set(DEPS.map(([, d]) => d.split('/')[0]))
  const subs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !skip.has(e.name))
  return [dir, ...subs.flatMap((e) => projectFolders(path.join(dir, e.name), depth - 1))]
}

/** The worktree's dependencies aren't installed (a new worktree has none: git doesn't carry them): a project's
 *  manifest, at its root or up to 2 folders down, without its install folder. */
export const depsMissing = (wt: string) =>
  projectFolders(wt).some((dir) => DEPS.some(([m, d]) => fs.existsSync(path.join(dir, m)) && !fs.existsSync(path.join(dir, d))))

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
  (await gitTry(clone, ['cat-file', '-e', `${a}^{commit}`])).ok && (await gitTry(clone, ['merge-base', '--is-ancestor', a, b])).ok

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

/** Without a branch in the link (Open Pull Request… without GitHub): online, not a fork when a branch of the remote
 *  is at the head; else an existing worktree is what its folder says, and a new one is unknown (no fork's warning, the
 *  forks' folder: the safe side). Unknown is never called a fork. */
async function forkWithoutBranch(clone: string, remote: string, folders: WorktreeFolders, wt: string | undefined, head: string | undefined): Promise<boolean | undefined> {
  if (head && (await branchAt(clone, remote, head))) return false
  return wt ? realPath(path.dirname(wt)) === realPath(folders.fork) : undefined
}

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

/** Whether the pull request is a fork's (undefined: unknown): one folder for both is no difference to make; else
 *  GitHub's word, without a branch by the remote's branches, online (`head` fetched) or offline. */
async function isFork(
  clone: string, remote: string, l: PrLink, folders: WorktreeFolders, wt: string | undefined, head: string | undefined, deps: WorktreeDeps,
): Promise<boolean | undefined> {
  if (folders.fork === folders.same) return false
  // Online, GitHub's word (the head repository's) wins over what git can tell.
  if (head && deps.github?.fork !== undefined) return deps.github.fork
  if (!l.branch) return forkWithoutBranch(clone, remote, folders, wt, head)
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
  if (await applyEdits(wt, sha)) {
    await dropEdits(wt, ref)
    return undefined
  }
  deps.log(`${wt}: the edits conflict with the new commits; kept in ${ref} too`)
  return { ref }
}

/** Moves an existing worktree to `head`, or leaves it as it is when it is there already. */
async function update(wt: string, head: string, l: PrLink, deps: WorktreeDeps, fork: boolean | undefined): Promise<PrWorktree | undefined> {
  const at = await git(wt, ['rev-parse', 'HEAD'])
  if (at === head) return { path: wt, head, state: 'current', fork }
  const files = await editedFiles(wt, deps.notesFolder)
  if (!files.length) {
    await git(wt, ['checkout', '--detach', head], NETWORK_GIT)
    return { path: wt, head, state: 'moved', fork }
  }
  const behind = await commitsBehind(wt, at, head)
  const answer = await deps.askDirty({ files, newCommits: behind?.count, rewritten: !!behind?.rewritten, from: at, to: head })
  if (answer !== 'keep') return undefined
  const kept = await moveWithEdits(wt, head, l, deps)
  return { path: wt, head, state: 'moved', fork, ...(kept ? { kept } : {}) }
}

/** A new worktree for `l` at `head` in `folder`. */
async function create(clone: string, l: PrLink, folder: string, head: string, fork: boolean | undefined): Promise<PrWorktree> {
  const wt = worktreePath(folder, l)
  if (fs.existsSync(wt)) throw new PrFailure('worktreeFolderTaken', `${wt} exists and is not a worktree of ${clone}`, wt)
  fs.mkdirSync(folder, { recursive: true })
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
