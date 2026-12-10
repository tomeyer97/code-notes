// GitHub's answer about a pull request: what it says (PrInfo), read from its API's JSON (no vscode: unit-tested).
import { definedOnly } from '../core/objects'
import { isCommitSha, validLinkValue, type PrLink } from '../core/prLink'

/** Where a pull request is: open, closed without merging, or merged. */
export type PrState = 'open' | 'closed' | 'merged'

/** What GitHub said of the pull request (any of it may be unknown). */
export interface PrInfo {
  title?: string; state?: PrState; base?: string
  /** The head commit, the head branch and the author's login (Open Pull Request… builds its link from them). */
  head?: string; branch?: string; author?: string
  /** The head branch is in another repository than the base (a fork's; its repository deleted counts). */
  fork?: boolean
}

type RepoJson = { full_name?: unknown } | null
type PullJson = {
  title?: unknown; state?: unknown; merged_at?: unknown; base?: { ref?: unknown; repo?: RepoJson }
  head?: { ref?: unknown; sha?: unknown; repo?: RepoJson }; user?: { login?: unknown }
}

/** A fork's pull request, as the JSON says: its head repository is another than the base's, or gone (null). Undefined
 *  when the JSON doesn't say. */
function forkOf(p: PullJson): boolean | undefined {
  const base = str(p.base?.repo?.full_name)
  if (!p.head || !('repo' in p.head) || !base) return undefined
  const head = p.head.repo === null ? undefined : str(p.head.repo?.full_name)
  return head === undefined ? true : head.toLowerCase() !== base.toLowerCase()
}

/** A string field, trimmed; undefined when it isn't one. */
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** The title, state (merged counts over closed), base branch, head commit and branch, author, and whether it is a
 *  fork's, of GitHub's pull request JSON. */
export function readPrInfo(v: unknown): PrInfo {
  const p = (v && typeof v === 'object' ? v : {}) as PullJson
  const state = p.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : p.state === 'open' ? 'open' : undefined
  const head = str(p.head?.sha)
  return definedOnly({
    title: str(p.title), state, base: str(p.base?.ref),
    head: head && isCommitSha(head) ? head : undefined, branch: str(p.head?.ref), author: str(p.user?.login), fork: forkOf(p),
  })
}

/** What a worktree's record keeps of it: the title, the state, the base. */
export const recordedInfo = (i: PrInfo): PrInfo => definedOnly({ title: i.title, state: i.state, base: i.base })

/** The link's values are hints (a link made before a push, an old or edited one): what GitHub says wins when it can be
 *  asked (`info`): the head commit, the head and base branches, the author. `changed`: the values GitHub corrected, for
 *  the log. */
export function linkWithGitHub(link: PrLink, info: PrInfo | undefined): { link: PrLink; changed: string[] } {
  if (!info) return { link, changed: [] }
  const out: PrLink = { ...link }
  const changed: string[] = []
  const take = (k: 'head' | 'branch' | 'base' | 'author', v: string | undefined, ok: boolean) => {
    if (!v || !ok || out[k] === v) return
    changed.push(`${k} ${out[k] ?? '(none)'} → ${v}`)
    out[k] = v
  }
  take('head', info.head, !!info.head && isCommitSha(info.head))
  take('branch', info.branch, !!info.branch && validLinkValue('branch', info.branch))
  take('base', info.base, !!info.base && validLinkValue('base', info.base))
  take('author', info.author, !!info.author && validLinkValue('author', info.author))
  return { link: out, changed }
}
