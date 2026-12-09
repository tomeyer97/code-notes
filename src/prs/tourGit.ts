// What the pull request's tour reads from git in its worktree: the head, how far a tour is behind it, the remote of
// the repository, and the change (the base branch fetched, where the change left it, its files and size). No vscode
// here (unit-tested against temporary repositories).
import { isDoc, own } from '../../cli/understanding/changeFiles'
import { changeKind, tourSize } from '../../cli/understanding/size'
import { parseRemotes, remoteFor } from '../core/gitRemote'
import type { PrChange } from '../core/prTourPrompt'
import { gitOut, gitTry, NETWORK_GIT } from '../platform/git'

/** The worktree's HEAD commit. */
export const headOf = (wt: string) => gitOut(wt, ['rev-parse', 'HEAD'])

/** How many commits `to` has that `from` hasn't; undefined when git can't say (`from` not in this clone). */
export async function commitsBehind(wt: string, from: string, to: string): Promise<number | undefined> {
  const out = await gitOut(wt, ['rev-list', '--count', `${from}..${to}`])
  return out === undefined ? undefined : Number(out)
}

/** The name of the remote that is `repo` on `host` (origin first). */
export async function remoteOf(wt: string, host: string, repo: string): Promise<string | undefined> {
  const out = await gitOut(wt, ['remote', '-v'])
  return out ? remoteFor(parseRemotes(out), host, repo)?.name : undefined
}

/** The change of a pull request as the tour needs it. */
export interface PrDiff {
  base: string
  /** Where the change left the base branch (the merge base). */
  from: string
  files: string[]
  added: number
  removed: number
  docsOnly: boolean
}

/** The base branch's name: the link's, else the remote's default branch, else main. */
async function baseName(wt: string, remote: string, base?: string): Promise<string> {
  if (base) return base
  const head = await gitOut(wt, ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`])
  return head?.startsWith(`${remote}/`) ? head.slice(remote.length + 1) : 'main'
}

/** The base branch's commit: fetched now, else as this clone last saw it; undefined when neither works. */
async function baseCommit(wt: string, remote: string, base: string): Promise<string | undefined> {
  const fetched = await gitTry(wt, ['fetch', '--no-tags', remote, `refs/heads/${base}`], NETWORK_GIT)
  if (fetched.ok) return gitOut(wt, ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])
  return gitOut(wt, ['rev-parse', '--verify', `refs/remotes/${remote}/${base}^{commit}`])
}

/** The change from where it left `base` (fetched in the worktree) to HEAD; undefined when the base can't be found. */
export async function prDiff(wt: string, remote: string, base?: string): Promise<PrDiff | undefined> {
  const name = await baseName(wt, remote, base)
  const at = await baseCommit(wt, remote, name)
  const from = at && (await gitOut(wt, ['merge-base', at, 'HEAD']))
  if (!from) return undefined
  const numstat = (await gitOut(wt, ['diff', '--numstat', '--no-renames', from, 'HEAD'], true)) ?? ''
  let added = 0, removed = 0
  const files: string[] = []
  for (const line of numstat.split('\n').filter(Boolean)) {
    const [a, r, ...p] = line.split('\t')
    const file = p.join('\t')
    files.push(file)
    if (own(file)) continue
    added += Number(a) || 0
    removed += Number(r) || 0
  }
  const counted = files.filter((f) => !own(f))
  return { base: name, from, files, added, removed, docsOnly: counted.length > 0 && counted.every(isDoc) }
}

/** The tour's kind and step range for the change (the check's tourSize): 2-3 small, up to 6-10 large. */
export function tourShape(d: Pick<PrDiff, 'added' | 'removed' | 'docsOnly'>): Pick<PrChange, 'kind' | 'steps'> {
  const kind = changeKind(d)
  return { kind, steps: tourSize(kind, d.added + d.removed) }
}

/**
 * The head branch is in the clone's repository (not a fork's): `remote` has `branch` at one of `heads` (the pull
 * request's head). A fork's branch is not there, or a branch of the same name is at another commit.
 */
export async function branchIsHere(wt: string, remote: string, branch: string, heads: string[]): Promise<boolean> {
  const r = await gitTry(wt, ['ls-remote', '--heads', remote, `refs/heads/${branch}`], NETWORK_GIT)
  const sha = r.ok ? r.out.split(/\s+/)[0] : ''
  return !!sha && heads.includes(sha)
}
