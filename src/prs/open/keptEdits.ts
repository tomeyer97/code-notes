// The person's edits in a pull request worktree, carried across a move to the pull request's new head, so nothing is
// ever lost. They are saved as a stash-shaped commit (what `git stash push --include-untracked` makes: the working
// tree, the index, the untracked files as a third parent) under the extension's own ref,
// refs/code-notes/kept/pr-<n>-<time>: never on the stash list, which is the clone's, shared by all its worktrees (the
// person's own `git stash pop` must never take a pull request's edits). `git stash apply <ref>` puts them back:
// "keep" applies them on the new head and deletes the ref once they applied cleanly; when they conflict the ref
// stays, and is named. No vscode here (unit-tested through prepareWorktree.ts).
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { gitTry, NETWORK_GIT } from '../../platform/git'
import { git } from './openGit'

/** Where the edits of a pull request are kept (one ref per save, never on the stash list). */
export const KEPT_REFS = 'refs/code-notes/kept'

/** The ref of pull request `pr`'s edits saved at `now`: refs/code-notes/kept/pr-3-20261210-141922. */
export const keptRef = (pr: number, now: Date) => `${KEPT_REFS}/pr-${pr}-${now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}`

/** The untracked files' commit (the stash's third parent), built in a temporary index; undefined when there are none. */
async function untrackedCommit(wt: string, files: string[]): Promise<string | undefined> {
  if (!files.length) return undefined
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-kept-'))
  const env = { GIT_INDEX_FILE: path.join(dir, 'index') }
  try {
    await git(wt, ['add', '-f', '--', ...files], { env })
    const tree = await git(wt, ['write-tree'], { env })
    return await git(wt, ['commit-tree', tree, '-m', 'untracked files'])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

/** Saves the worktree's edits (index, working tree, untracked files) under `ref` and cleans the worktree; the commit. */
export async function saveEdits(wt: string, ref: string, message: string): Promise<string> {
  const untracked = (await git(wt, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean)
  const head = await git(wt, ['rev-parse', 'HEAD'])
  // `git stash create`: the working tree's commit (parents HEAD and the index's), '' when only untracked files changed.
  const made = await git(wt, ['stash', 'create'])
  const index = made ? await git(wt, ['rev-parse', `${made}^2`]) : await git(wt, ['commit-tree', `${head}^{tree}`, '-p', head, '-m', 'index'])
  const u = await untrackedCommit(wt, untracked)
  const tree = made ? `${made}^{tree}` : `${head}^{tree}`
  const sha = await git(wt, ['commit-tree', tree, '-p', head, '-p', index, ...(u ? ['-p', u] : []), '-m', message])
  await git(wt, ['update-ref', ref, sha])
  await git(wt, ['reset', '-q', '--hard'], NETWORK_GIT)
  if (untracked.length) await git(wt, ['clean', '-f', '-q', '--', ...untracked])
  return sha
}

/** Applies the saved edits on the worktree's new head; false: they conflict (the markers are in the files, the index
 *  left as it was before). */
export async function applyEdits(wt: string, sha: string): Promise<boolean> {
  const r = await gitTry(wt, ['stash', 'apply', '-q', sha], NETWORK_GIT)
  if (!r.ok) await gitTry(wt, ['reset', '-q'])
  return r.ok
}

/** The ref of edits that were put back: deleted. */
export async function dropEdits(wt: string, ref: string): Promise<void> {
  await gitTry(wt, ['update-ref', '-d', ref])
}
