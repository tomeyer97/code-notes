// What the pull request's tour reads from git in its worktree: the head, how far a tour is behind it, the remote of
// the repository, and the change (the base branch fetched, where the change left it, its files and size). No vscode
// here (unit-tested against temporary repositories).
import { isDoc, own } from '../../cli/understanding/changeFiles'
import { changeKind, tourSize } from '../../cli/understanding/size'
import { parseRemotes, remoteFor } from '../core/gitRemote'
import type { PrChange } from '../core/prTourPrompt'
import type { ChangedFile } from '../core/prSize'
import { parseHunks, type Hunk } from '../core/prDiffMap'
import { gitOut, gitTry, NETWORK_GIT } from '../platform/git'

/** The worktree's HEAD commit. */
export const headOf = (wt: string) => gitOut(wt, ['rev-parse', 'HEAD'])

/** How far `to` is from `from`: the commits it has that `from` hasn't (those that change only Code Journeys' own files,
 *  such as the commit that added a shared tour, don't count), or `rewritten` when `from` is not in `to`'s history (a
 *  force-push: then no count means anything). */
export interface Behind { count: number; rewritten: boolean }

/** `to` against `from` (Behind); undefined when git can't say (git failed on `to`). */
export async function commitsBehind(wt: string, from: string, to: string): Promise<Behind | undefined> {
  if (from === to) return { count: 0, rewritten: false }
  const known = await gitTry(wt, ['cat-file', '-e', `${from}^{commit}`])
  const ancestor = known.ok && (await gitTry(wt, ['merge-base', '--is-ancestor', from, to])).ok
  if (!ancestor) return { count: 0, rewritten: true }
  const log = await gitOut(wt, ['log', '--format=%x00%H', '--name-only', `${from}..${to}`], true)
  if (log === undefined) return undefined
  return { count: countedCommits(log), rewritten: false }
}

/** The commits of `git log --format=%x00%H --name-only` output that change more than Code Journeys' own files (a merge,
 *  listing none, counts). */
export function countedCommits(log: string): number {
  return log.split('\0').slice(1).filter((c) => {
    const files = c.split('\n').slice(1).map((f) => f.trim()).filter(Boolean)
    return !files.length || files.some((f) => !own(f))
  }).length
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
  /** The changed files, Code Journeys' own (a shared tour, notes) left out. */
  files: string[]
  /** Each of them with its lines added and removed (`git diff --numstat`; a binary file: 0). */
  numstat: ChangedFile[]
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
  const changed = parseNumstat(numstat).filter((f) => !own(f.path))
  const files = changed.map((f) => f.path)
  const added = changed.reduce((n, f) => n + f.added, 0), removed = changed.reduce((n, f) => n + f.removed, 0)
  return { base: name, from, files, numstat: changed, added, removed, docsOnly: files.length > 0 && files.every(isDoc) }
}

/** `git diff --numstat` output as files (a binary file's "-" counts 0). */
export function parseNumstat(out: string): ChangedFile[] {
  return out.split('\n').filter(Boolean).map((line) => {
    const [a, r, ...p] = line.split('\t')
    return { path: p.join('\t'), added: Number(a) || 0, removed: Number(r) || 0 }
  })
}

/** From this many changed lines a pull request's tour may take up to BIG_STEPS steps (still every file in a step, or
 *  named in the last step's "Not covered" line). */
export const BIG_CHANGE_LINES = 300
const BIG_STEPS = 12

/** The tour's kind and step range for the change (the check's tourSize): 2-3 small, up to 6-10 large, 6-12 big. */
export function tourShape(d: Pick<PrDiff, 'added' | 'removed' | 'docsOnly'>): Pick<PrChange, 'kind' | 'steps'> {
  const kind = changeKind(d)
  const lines = d.added + d.removed
  const [lo, hi] = tourSize(kind, lines)
  return { kind, steps: [lo, kind === 'code' && lines >= BIG_CHANGE_LINES ? BIG_STEPS : hi] }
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

/** The hunks of `from`..`to` (`to` undefined: the working tree), Code Journeys' own files left out; undefined when git
 *  can't say (`from` not in this clone). */
export async function diffHunks(wt: string, from: string, to?: string): Promise<Map<string, Hunk[]> | undefined> {
  const out = await gitOut(wt, ['diff', '-U0', '--no-renames', '--no-color', '--no-ext-diff', from, ...(to ? [to] : [])], true, { maxBuffer: 32 << 20 })
  if (out === undefined) return undefined
  const all = parseHunks(out)
  for (const f of [...all.keys()]) if (own(f)) all.delete(f)
  return all
}

/** The git author name of the commit that added `rel` (who shared a tour that doesn't say: never whoever touched the
 *  file last); undefined when git doesn't say. */
export async function addedBy(wt: string, rel: string): Promise<string | undefined> {
  const out = await gitOut(wt, ['log', '--diff-filter=A', '--format=%an', '--', rel])
  return out?.split('\n').pop()?.trim() || undefined
}

/** The person's git identity (user.email) wrote a commit of `from`..HEAD (an author of the pull request). */
export async function committedHere(wt: string, from: string): Promise<boolean> {
  const email = await gitOut(wt, ['config', 'user.email'])
  if (!email) return false
  const authors = await gitOut(wt, ['log', '--format=%ae', `${from}..HEAD`], true)
  return !!authors && authors.split('\n').some((a) => a.trim().toLowerCase() === email.toLowerCase())
}
