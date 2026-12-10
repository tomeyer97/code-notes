// Why opening a pull request failed, in words the person can act on: one sentence of what failed and one of what to
// do. git's own output goes to the log, never into the message. No vscode here (unit-tested).
import { DEFAULT_HOST, prName, type PrLink, type PrLinkError } from './prLink'

/** What can go wrong between the link and the open window. */
export type PrFailureKind =
  | 'gitMissing' | 'network' | 'prNotFound' | 'repoNotFound' | 'notGitHub' | 'cloneTargetExists' | 'worktreeFolderTaken' | 'git'

/** A failure the flow stops on (thrown by its steps, shown once by the caller). `folder`: the folder it is about,
 *  when the message names one (the worktree's folder that is taken). */
export class PrFailure extends Error {
  constructor(readonly kind: PrFailureKind, readonly detail = '', readonly folder?: string) {
    super(detail ? `${kind}: ${detail}` : kind)
  }
}

/** The failure a git command's error output points at (`spawnFailed`: git itself could not be started). */
export function failureOfGit(stderr: string, spawnFailed = false): PrFailureKind {
  if (spawnFailed) return 'gitMissing'
  if (/couldn't find remote ref/i.test(stderr)) return 'prNotFound'
  if (/repository ['"]?[^'"]*['"]? not found|ERROR: Repository not found/i.test(stderr)) return 'repoNotFound'
  if (/does not appear to be a git repository|not a valid repository name/i.test(stderr)) return 'notGitHub'
  if (/could not resolve host|unable to access|connection (timed out|refused|reset)|network is unreachable|could not read from remote|timed out/i.test(stderr)) return 'network'
  return 'git'
}

/** "#42 of owner/name", with the host named when it isn't github.com ("#42 of git.example.com/owner/name"): a look-alike
 *  repository on a stranger's server must never read like the person's own. */
export const prLabel = (l: Pick<PrLink, 'pr' | 'repo' | 'host'>) =>
  l.host === DEFAULT_HOST ? prName(l) : `#${l.pr} of ${l.host}/${l.repo}`

/** The one message shown for a failure (`folder`: the PrFailure's). */
export function failureMessage(kind: PrFailureKind, l: Pick<PrLink, 'pr' | 'repo' | 'host'>, folder?: string): string {
  const what = `Couldn't open pull request ${prLabel(l)}`
  switch (kind) {
    case 'gitMissing': return `${what}: git is not installed or not on the PATH. Install git, then click the link again.`
    case 'network': return `${what}: ${l.host} could not be reached. Check your network connection and access to the repository, then click the link again.`
    // Short: a toast cuts a long line off. The button opens it on GitHub (openPr.ts).
    case 'prNotFound': return `Pull request #${l.pr} not found in ${l.host === DEFAULT_HOST ? l.repo : `${l.host}/${l.repo}`}, or no access.`
    case 'repoNotFound': return `${what}: ${l.repo} was not found on ${l.host}, or you have no access to it. Sign in to git for ${l.host}, then click the link again.`
    case 'notGitHub': return `${what}: the clone's remote is not ${l.repo} on ${l.host}. Pick a clone of that repository.`
    case 'cloneTargetExists': return `${what}: the folder to clone into already exists. Choose "I have it" and locate it, or pick another folder.`
    case 'worktreeFolderTaken': return `${what}: its worktree folder${folder ? ` (${folder})` : ''} holds something else. Move it away, then click the link again.`
    case 'git': return `${what}: git failed. The Code Journeys output has the details.`
  }
}

/** The message for a link that can't be read. */
export const brokenLinkMessage = (e: PrLinkError) =>
  `This pull request link can't be opened: its "${e.param}" is ${e.reason}. Copy the link again from the pull request.`
