// Whether a pull request comes from a fork: true, false, or undefined (unknown: no fork's warning, but a new worktree
// goes in the forks' folder, outside the person's trusted folders: the safe side). Unknown is never called a fork.
//
//   one folder for both kinds            false (no difference to make)
//   online, GitHub said                  GitHub's word (the head repository's), over anything git can tell
//   no branch in the link, online        false when a branch of the remote is at the head; else as below
//   no branch in the link, otherwise     an existing worktree: what its folder says; a new one: unknown
//   a branch, online                     a fork unless the remote has the branch at the head (asked each time: an
//                                        offline guess never sticks)
//   a branch, offline                    false when the clone last saw the branch at the link's head; else what the
//                                        worktree's record says; else unknown
//
// No vscode here (unit-tested through prepareWorktree.ts).
import * as path from 'path'
import type { PrLink } from '../../core/prLink'
import { gitTry } from '../../platform/git'
import { realPath } from './cloneGit'
import { branchAt, branchIsHere } from '../tour/tourGit'

/** What the answer is worked out from. */
export interface ForkInputs {
  clone: string
  remote: string
  l: PrLink
  /** Where the clone's own pull requests' worktrees go, and forks'. */
  folders: { same: string; fork: string }
  /** The pull request's worktree, when there is one already. */
  wt?: string
  /** The pull request's head as fetched; undefined: offline. */
  head?: string
  /** What GitHub said (when it could be asked). */
  github?: { fork?: boolean }
  /** What the worktree's record says, when there is one. */
  recordedFork?(wt: string): Promise<boolean | undefined>
}

/** The pull request is a fork's (true), not (false), or unknown (undefined); see the table above. */
export async function forkOf(i: ForkInputs): Promise<boolean | undefined> {
  if (i.folders.fork === i.folders.same) return false
  if (i.head && i.github?.fork !== undefined) return i.github.fork
  if (!i.l.branch) return withoutBranch(i)
  return i.head ? !(await branchIsHere(i.clone, i.remote, i.l.branch, [i.head])) : offline(i, i.l.branch)
}

/** No branch in the link (Open Pull Request… without GitHub). */
async function withoutBranch(i: ForkInputs): Promise<boolean | undefined> {
  if (i.head && (await branchAt(i.clone, i.remote, i.head))) return false
  return i.wt ? realPath(path.dirname(i.wt)) === realPath(i.folders.fork) : undefined
}

/** Offline, with the link's `branch`. */
async function offline(i: ForkInputs, branch: string): Promise<boolean | undefined> {
  const seen = await gitTry(i.clone, ['rev-parse', '-q', '--verify', `refs/remotes/${i.remote}/${branch}^{commit}`])
  if (seen.ok && seen.out === i.l.head) return false
  return i.wt ? i.recordedFork?.(i.wt) : undefined
}
