// The pull request's worktree beside the clone: <clone>.worktrees/pr-<n>, detached at the pull request's head. Made
// with `git fetch <remote> pull/<n>/head` and `git worktree add --detach`, so the person's own checkout (its branch,
// working tree and index) is never touched. Already there: fetched again and moved to the new head; with edits there,
// the person decides (never discarded without their answer). No vscode here (unit-tested on temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { failureOfGit, PrFailure } from '../core/prFailure'
import type { PrLink } from '../core/prLink'
import { gitTry, NETWORK_GIT, type GitLimits } from '../platform/git'
import { realPath } from './cloneGit'

/** Edits in an existing worktree: open it as it is, or discard them and move it to the new head. */
export type DirtyAnswer = 'asIs' | 'discard'

export interface WorktreeDeps {
  /** Asked when the worktree has uncommitted changes; undefined: the person cancelled. */
  askDirty(): Promise<DirtyAnswer | undefined>
  log(line: string): void
}

/** The worktree ready to open: where, at which commit, and what was done to it. */
export interface PrWorktree { path: string; head: string; state: 'created' | 'moved' | 'asIs' }

/** The folder all of a clone's pull request worktrees are in. */
export const worktreesFolder = (clone: string) => `${path.resolve(clone)}.worktrees`
/** Where pull request `pr`'s worktree of `clone` is. */
export const worktreePath = (clone: string, pr: number) => path.join(worktreesFolder(clone), `pr-${pr}`)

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

/** The clone's registered worktrees (real paths). */
async function worktreesOf(clone: string): Promise<string[]> {
  const out = await git(clone, ['worktree', 'list', '--porcelain'])
  return out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => realPath(l.slice('worktree '.length)))
}

/** Moves an existing worktree to `head`, or leaves it as it is when the person says so. Undefined: cancelled. */
async function update(wt: string, head: string, deps: WorktreeDeps): Promise<PrWorktree | undefined> {
  const dirty = (await git(wt, ['status', '--porcelain'])) !== ''
  const answer = dirty ? await deps.askDirty() : undefined
  if (dirty && !answer) return undefined
  if (answer === 'asIs') return { path: wt, head: await git(wt, ['rev-parse', 'HEAD']), state: 'asIs' }
  if (answer === 'discard') {
    deps.log(`${wt}: discarding its edits, as asked`)
    await git(wt, ['checkout', '--force', '--detach', head], NETWORK_GIT)
    await git(wt, ['clean', '-fd'])
  } else {
    await git(wt, ['checkout', '--detach', head], NETWORK_GIT)
  }
  return { path: wt, head, state: 'moved' }
}

/** The pull request's worktree of `clone`, made or brought up to date. Undefined: the person cancelled. */
export async function prepareWorktree(clone: string, remote: string, l: PrLink, deps: WorktreeDeps): Promise<PrWorktree | undefined> {
  const head = await fetchHead(clone, remote, l, deps)
  const wt = worktreePath(clone, l.pr)
  // A worktree whose folder was deleted is still registered until pruned: then it can be added again.
  await git(clone, ['worktree', 'prune'])
  if (fs.existsSync(wt)) {
    if (!(await worktreesOf(clone)).includes(realPath(wt))) throw new PrFailure('worktreeFolderTaken', `${wt} exists and is not a worktree of ${clone}`)
    return update(wt, head, deps)
  }
  fs.mkdirSync(worktreesFolder(clone), { recursive: true })
  await git(clone, ['worktree', 'add', '--detach', wt, head], NETWORK_GIT)
  return { path: wt, head, state: 'created' }
}
