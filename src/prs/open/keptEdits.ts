// The person's edits in a pull request worktree, carried across a move to the pull request's new head, so nothing is
// ever lost. They are saved as a stash-shaped commit (what `git stash push --include-untracked` makes: the working
// tree, the index, the untracked files as a third parent) under the extension's own ref,
// refs/code-notes/kept/pr-<n>-<time>: never on the stash list, which is the clone's, shared by all its worktrees (the
// person's own `git stash pop` must never take a pull request's edits). `git stash apply <ref>` puts them back:
// "keep" applies them on the new head and deletes the ref once they applied cleanly; when they conflict the ref
// stays, and Restore Kept Edits… (cleanup/restoreKept.ts) lists it. No vscode here (unit-tested through
// prepareWorktree.ts).
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { gitTry, NETWORK_GIT } from '../../platform/git'
import { git } from './openGit'

/** Where the edits of a pull request are kept (one ref per save, never on the stash list). */
export const KEPT_REFS = 'refs/code-notes/kept'

/** The ref of pull request `pr`'s edits saved at `now`: refs/code-notes/kept/pr-3-20261210-141922. */
export const keptRef = (pr: number, now: Date) => `${KEPT_REFS}/pr-${pr}-${now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}`

/** The branch the person's own commits in pull request `pr`'s worktree are kept on before it moves:
 *  pr-3-local-20261210-1419. */
export const keptBranch = (pr: number, now: Date) => `pr-${pr}-local-${now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13)}`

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

/** Applies the saved edits on the worktree's head; true, or the files they conflict in (the markers are in them, the
 *  index left as it was before; [] when git refused without conflicting, e.g. over edits of the same files). */
export async function applyEdits(wt: string, sha: string): Promise<true | string[]> {
  const r = await gitTry(wt, ['stash', 'apply', '-q', sha], NETWORK_GIT)
  if (r.ok) return true
  const u = await gitTry(wt, ['diff', '--name-only', '--diff-filter=U'])
  await gitTry(wt, ['reset', '-q'])
  return u.ok ? u.out.split('\n').filter(Boolean) : []
}

/** A kept ref: its pull request, when it was kept, its commit. */
export interface KeptEdits { ref: string; pr: number; at?: Date; sha: string }

const KEPT_NAME = /^pr-([1-9][0-9]*)-(\d{8})-(\d{6})$/

/** The edits kept in `clone` (every pull request's, the latest first). */
export async function listKept(clone: string): Promise<KeptEdits[]> {
  const r = await gitTry(clone, ['for-each-ref', '--sort=-refname', '--format=%(refname) %(objectname)', KEPT_REFS])
  if (!r.ok) return []
  return r.out.split('\n').filter(Boolean).flatMap((line) => {
    const [ref, sha] = line.split(' ')
    const m = KEPT_NAME.exec(ref.slice(KEPT_REFS.length + 1))
    if (!m) return []
    const [d, t] = [m[2], m[3]]
    const at = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}Z`)
    return [{ ref, pr: Number(m[1]), sha, ...(Number.isNaN(at.getTime()) ? {} : { at }) }]
  })
}

/** The files kept edits change (their working tree's, and the untracked ones). */
export async function keptFiles(clone: string, sha: string): Promise<string[]> {
  const tracked = await gitTry(clone, ['diff', '--name-only', `${sha}^1`, sha])
  const untracked = await gitTry(clone, ['ls-tree', '-r', '--name-only', `${sha}^3`])
  return [...new Set([...(tracked.ok ? tracked.out.split('\n') : []), ...(untracked.ok ? untracked.out.split('\n') : [])].filter(Boolean))]
}

/** The ref of edits that were put back: deleted. */
export async function dropEdits(wt: string, ref: string): Promise<void> {
  await gitTry(wt, ['update-ref', '-d', ref])
}
