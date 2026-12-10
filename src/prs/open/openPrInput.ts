// What "Code Journeys: Open Pull Request…" is given, read: a number ("42", "#42") of the open folder's repository, or a
// pull request's link (https://github.com/owner/name/pull/42, anything after the number ignored; another host's too;
// without https://, or with www., as typed from memory or copied from a chat's preview).
// No vscode here (unit-tested).
import { validRepo } from '../../core/prLink'
import type { RemoteRepo } from '../../core/gitRemote'

/** The pull request asked for. */
export interface PrAsked extends RemoteRepo { pr: number }

const NUMBER = /^#?([1-9][0-9]{0,8})$/
const LINK = /^(?:https?:\/\/)?([^/\s]+\.[^/\s]+)\/([^/\s]+\/[^/\s]+)\/pull\/([1-9][0-9]{0,8})(?:[/?#].*)?$/i
/** A link to a repository's other page (an issue, its files). */
const REPO_LINK = /^(?:https?:\/\/)?([^/\s]+\.[^/\s]+)\/([^/\s]+\/[^/\s?#]+)(?:[/?#].*)?$/i

/** "www.github.com" is github.com. */
const hostOf = (h: string) => h.toLowerCase().replace(/^www\./, '')

/** The pull request in `text`, or why it can't be read. `here`: the open folder's repository (for a bare number). */
export function readPrInput(text: string, here?: RemoteRepo): PrAsked | string {
  const t = text.trim()
  const n = NUMBER.exec(t)
  if (n) return here ? { ...here, pr: Number(n[1]) } : 'Open a clone of the repository first, or paste the pull request\'s link.'
  const l = LINK.exec(t)
  if (l && validRepo(l[2])) return { host: hostOf(l[1]), repo: l[2], pr: Number(l[3]) }
  const other = REPO_LINK.exec(t)
  if (other && validRepo(other[2])) return `That's a link to ${other[2]}, not to a pull request.`
  return here ? 'A number (42 or #42) or a pull request\'s link.' : 'A pull request\'s link (https://github.com/owner/name/pull/42).'
}
