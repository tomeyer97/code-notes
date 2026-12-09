// Finding the clone a pull request link is about, in order: an open workspace folder whose remote is the repository,
// then a clone remembered from an earlier link (still there, still with that remote), then the person's answer
// (askClone.ts). The answer is remembered. No vscode here: the order is unit-tested with fakes.
import { remoteFor, shownUrl, type Remote } from '../core/gitRemote'
import type { PrLink } from '../core/prLink'
import type { CloneInfo } from './cloneGit'

/** The clone found: its main folder, the remote that is the repository, and where it was found. */
export interface Clone { dir: string; remote: string; from: 'open' | 'remembered' | 'asked' }

/** What findClone reads and asks (the extension's own: openPr.ts; the tests': fakes). */
export interface CloneSources {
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
  return info && remote ? { dir: info.root, remote: remote.name, from } : undefined
}

/** The link's clone, found or asked for (and remembered); undefined when the person cancels. */
export async function findClone(l: PrLink, src: CloneSources): Promise<Clone | undefined> {
  const key = cloneKey(l)
  let found: Clone | undefined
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

/** Why a folder the person located is not the link's clone (undefined: it is). */
export function locateRefusal(info: CloneInfo | undefined, l: PrLink): string | undefined {
  if (!info) return 'That folder is not a git clone.'
  if (remoteFor(info.remotes, l.host, l.repo)) return undefined
  const names = (rs: Remote[]) => rs.map((r) => `${r.name} (${shownUrl(r.url)})`).join(', ')
  return `That clone has no remote for ${l.repo} on ${l.host}${info.remotes.length ? `: its remotes are ${names(info.remotes)}` : ': it has no remote'}.`
}
