// GitHub's answer about a pull request: what it says (PrInfo), read from its API's JSON (no vscode: unit-tested).
import { forkOf, str, type PullJson } from '../core/githubJson'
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

/** Where the pull request is: merged counts over closed; undefined when GitHub doesn't say. */
function stateOf(p: PullJson): PrState | undefined {
  if (p.merged_at) return 'merged'
  if (p.state === 'closed') return 'closed'
  if (p.state === 'open') return 'open'
  return undefined
}

/** The title, state, base branch, head commit and branch, author, and whether it is a fork's (core/githubJson.ts
 *  forkOf, the Action's rule too), of GitHub's pull request JSON. */
export function readPrInfo(v: unknown): PrInfo {
  const p = (v && typeof v === 'object' ? v : {}) as PullJson
  const head = str(p.head?.sha)
  return definedOnly({
    title: str(p.title),
    state: stateOf(p),
    base: str(p.base?.ref),
    head: head && isCommitSha(head) ? head : undefined,
    branch: str(p.head?.ref),
    author: str(p.user?.login),
    fork: forkOf(p),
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
  for (const k of ['head', 'branch', 'base', 'author'] as const) {
    const v = info[k]
    if (!v || !validLinkValue(k, v) || out[k] === v) continue
    changed.push(`${k} ${out[k] ?? '(none)'} → ${v}`)
    out[k] = v
  }
  return { link: out, changed }
}
