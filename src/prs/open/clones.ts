// Finding the clone a pull request link is about, in order: the clone of a review worktree the pull request has
// already (its record, whichever clone is open: a second clone must never hide the review in the first), an open
// workspace folder whose remote is the repository, then a clone remembered from an earlier link (still there, still
// with that remote), then the person's answer (askClone.ts). The answer is remembered. No vscode here: the order is
// unit-tested with fakes.
import * as path from 'path'
import { remoteFor, remoteRepo, shownUrl, type Remote } from '../../core/gitRemote'
import type { PrLink } from '../../core/prLink'
import type { CloneInfo } from './cloneGit'

/** The clone found: its main folder, the remote that is the repository (and how its URL spells the repository's
 *  name), and where it was found. */
export interface Clone { dir: string; remote: string; from: 'review' | 'open' | 'remembered' | 'asked'; repo?: string }

/** What findClone reads and asks (the extension's own: openPr.ts; the tests': fakes). */
export interface CloneSources {
  /** Folders that hold the pull request's review worktree already (its records', the worktree folder's): their
   *  clone comes first. */
  reviewed?(): Promise<readonly string[]>
  /** The open workspace folders' paths. */
  openFolders(): readonly string[]
  /** A folder's clone and remotes, or undefined when it is none. */
  inspect(dir: string): Promise<CloneInfo | undefined>
  /** The clone remembered for this repository. */
  remembered(key: string): string | undefined
  remember(key: string, dir: string): Promise<void>
  /** Asks the person: a clone's folder (cloned or located), or undefined when they cancel. */
  ask(): Promise<string | undefined>
}

/** The key a clone is remembered under: one per repository per host, in any case. */
export const cloneKey = (l: Pick<PrLink, 'host' | 'repo'>) => `${l.host}/${l.repo}`.toLowerCase()

/** The clone at `dir` with its remote that is the link's repository, or undefined. */
async function cloneAt(dir: string, l: PrLink, src: CloneSources, from: Clone['from']): Promise<Clone | undefined> {
  const info = await src.inspect(dir)
  const remote = info && remoteFor(info.remotes, l.host, l.repo)
  const repo = remote && remoteRepo(remote.url)?.repo
  return info && remote ? { dir: info.root, remote: remote.name, from, ...(repo ? { repo } : {}) } : undefined
}

/** The link's clone, found or asked for (and remembered); undefined when the person cancels. */
export async function findClone(l: PrLink, src: CloneSources): Promise<Clone | undefined> {
  const key = cloneKey(l)
  let found: Clone | undefined
  for (const dir of (await src.reviewed?.()) ?? []) if (!found) found = await cloneAt(dir, l, src, 'review')
  if (found) return found
  for (const dir of src.openFolders()) if (!found) found = await cloneAt(dir, l, src, 'open')
  const remembered = src.remembered(key)
  if (!found && remembered) found = await cloneAt(remembered, l, src, 'remembered')
  if (!found) {
    const answer = await src.ask()
    if (!answer) return undefined
    found = await cloneAt(answer, l, src, 'asked')
  }
  if (found && found.dir !== remembered) await src.remember(key, found.dir)
  return found
}

/** Why the folder `dir` the person located is not the link's clone (undefined: it is): "<folder> isn't a clone of
 *  owner/name." and, when it has remotes, which. */
export function locateRefusal(dir: string, info: CloneInfo | undefined, l: PrLink): string | undefined {
  const repo = l.host === 'github.com' ? l.repo : `${l.host}/${l.repo}`
  if (!info) return `${dir} isn't a git clone.`
  if (remoteFor(info.remotes, l.host, l.repo)) return undefined
  const names = (rs: Remote[]) => rs.map((r) => `${r.name} (${shownUrl(r.url)})`).join(', ')
  return `${dir} isn't a clone of ${repo}.${info.remotes.length ? ` Its remotes: ${names(info.remotes)}.` : ''}`
}

/** The folder new clones go in: the one most remembered clones are in, else `fallback` (git.defaultCloneDirectory). */
export function cloneParent(remembered: readonly string[], fallback?: string): string | undefined {
  const count = new Map<string, number>()
  for (const d of remembered) { const p = path.dirname(d); count.set(p, (count.get(p) ?? 0) + 1) }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback
}
