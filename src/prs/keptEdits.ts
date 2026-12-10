// The person's edits in a pull request worktree, carried across a move to the pull request's new head with git's own
// stash, so nothing is ever lost and `git stash list` / `git stash apply` know them: `git stash push --include-untracked`
// saves the edits (untracked files too, which come back untracked) and leaves the worktree clean; the stash's commit is
// read right away, since the stash list is the clone's, shared by all its worktrees (another may push next). "Keep"
// applies that commit on the new head and drops its entry once it applied cleanly; discarded, or conflicting, the
// entry stays in the list. No vscode here (unit-tested through worktree.ts).
import { PrFailure } from '../core/prFailure'
import { gitTry, NETWORK_GIT } from '../platform/git'
import { git } from './prGit'

/** The stash entry's message: which pull request's edits, and whether they were discarded. */
export const stashName = (pr: number, answer: 'keep' | 'discard') =>
  `code-notes: pull request #${pr} edits${answer === 'discard' ? ' (discarded)' : ''}`

/** The stash's newest entry, if any. */
const stashTop = async (wt: string) => {
  const r = await gitTry(wt, ['rev-parse', '-q', '--verify', 'refs/stash'])
  return r.ok ? r.out : undefined
}

/** Saves the worktree's edits (index, working tree, untracked files) as a stash entry named `name` and cleans the
 *  worktree; the entry's commit. */
export async function saveEdits(wt: string, name: string): Promise<string> {
  const before = await stashTop(wt)
  await git(wt, ['stash', 'push', '--include-untracked', '-q', '-m', name], NETWORK_GIT)
  const sha = await stashTop(wt)
  if (!sha || sha === before) throw new PrFailure('git', `git stash push: no stash was made in ${wt}`)
  return sha
}

/** Applies the saved edits on the worktree's new head; false: they conflict (the markers are in the files, the index
 *  left as it was before). */
export async function applyEdits(wt: string, sha: string): Promise<boolean> {
  const r = await gitTry(wt, ['stash', 'apply', '-q', sha], NETWORK_GIT)
  if (!r.ok) await gitTry(wt, ['reset', '-q'])
  return r.ok
}

/** Drops the stash entry whose commit is `sha` (wherever it is in the list now); not there, nothing. */
export async function dropEdits(wt: string, sha: string): Promise<void> {
  const list = await git(wt, ['stash', 'list', '--format=%H'])
  const n = list.split('\n').indexOf(sha)
  if (n >= 0) await git(wt, ['stash', 'drop', '-q', `stash@{${n}}`])
}
