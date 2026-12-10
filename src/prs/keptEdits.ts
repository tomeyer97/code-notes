// The person's edits in a pull request worktree, carried across a move to the pull request's new head. They are first
// saved as a commit shaped like a stash (its parents: HEAD and the index), untracked files included, so nothing is
// ever lost; then the worktree moves, and "keep" puts the edits back with a three-way merge. That commit goes into the
// stash list (`git stash list`, `git stash apply`) only when it must be kept: the edits were discarded, or putting them
// back conflicted. Built from plumbing commands (no `git stash` run), with a separate index so the person's own index
// is only reset once the save is done. No vscode here (unit-tested through worktree.ts).
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { gitTry, NETWORK_GIT } from '../platform/git'

/** git with one more environment variable (a separate index); its output, trimmed, or the failure. */
function gitWith(cwd: string, env: NodeJS.ProcessEnv, args: string[]): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60_000 }, (err, out, errOut) =>
      resolve({ ok: !err, out: String(out).trim(), err: String(errOut).trim() || (err?.message ?? '') }))
  })
}

async function must(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string> {
  const r = Object.keys(env).length ? await gitWith(cwd, env, args) : await gitTry(cwd, args, NETWORK_GIT)
  if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.err}`)
  return r.out
}

/** Saves the worktree's edits (index and working tree, untracked files too) as a stash-shaped commit; its sha. */
export async function saveEdits(wt: string, name: string): Promise<string> {
  const head = await must(wt, ['rev-parse', 'HEAD'])
  const indexTree = await must(wt, ['write-tree'])
  const index = await must(wt, ['commit-tree', indexTree, '-p', head, '-m', `index on ${name}`])
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cn-edits-')), 'index')
  try {
    const env = { GIT_INDEX_FILE: tmp }
    await must(wt, ['read-tree', head], env)
    await must(wt, ['add', '-A', '--', '.'], env)
    const tree = await must(wt, ['write-tree'], env)
    return await must(wt, ['commit-tree', tree, '-p', head, '-p', index, '-m', name])
  } finally { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }) }
}

/** Puts a saved commit in the stash list under its message (`git stash list` shows it, `git stash apply` takes it). */
export const keepInStash = (wt: string, sha: string, name: string) =>
  must(wt, ['update-ref', '--create-reflog', '-m', name, 'refs/stash', sha])

/** Clears the worktree (its edits are saved) and checks out `head`, detached. */
export async function moveClean(wt: string, head: string): Promise<void> {
  await must(wt, ['reset', '-q', '--hard'])
  await must(wt, ['clean', '-fdq'])
  await must(wt, ['checkout', '-q', '--detach', head])
}

/** Puts the saved edits back on the new head (a three-way merge); false: they conflict (the markers are in the files). */
export async function putBack(wt: string, sha: string): Promise<boolean> {
  const r = await gitTry(wt, ['cherry-pick', '--no-commit', '-m', '1', sha])
  // Unstaged again: the edits are the person's working changes, as they were.
  if (!r.ok) await gitTry(wt, ['cherry-pick', '--quit'])
  await gitTry(wt, ['reset', '-q'])
  return r.ok
}
