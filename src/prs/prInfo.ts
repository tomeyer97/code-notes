// GitHub's answer about a pull request: what it says (PrInfo), read from its API's JSON (no vscode: unit-tested).
import { definedOnly } from '../core/objects'
import { isCommitSha } from '../core/prLink'

/** Where a pull request is: open, closed without merging, or merged. */
export type PrState = 'open' | 'closed' | 'merged'

/** What GitHub said of the pull request (any of it may be unknown). */
export interface PrInfo {
  title?: string; state?: PrState; base?: string
  /** The head commit, the head branch and the author's login (Open Pull Request… builds its link from them). */
  head?: string; branch?: string; author?: string
}

type PullJson = { title?: unknown; state?: unknown; merged_at?: unknown; base?: { ref?: unknown }; head?: { ref?: unknown; sha?: unknown }; user?: { login?: unknown } }

/** A string field, trimmed; undefined when it isn't one. */
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** The title, state (merged counts over closed), base branch, head commit and branch and author of GitHub's pull
 *  request JSON. */
export function readPrInfo(v: unknown): PrInfo {
  const p = (v && typeof v === 'object' ? v : {}) as PullJson
  const state = p.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : p.state === 'open' ? 'open' : undefined
  const head = str(p.head?.sha)
  return definedOnly({
    title: str(p.title), state, base: str(p.base?.ref),
    head: head && isCommitSha(head) ? head : undefined, branch: str(p.head?.ref), author: str(p.user?.login),
  })
}

/** What a worktree's record keeps of it: the title, the state, the base. */
export const recordedInfo = (i: PrInfo): PrInfo => definedOnly({ title: i.title, state: i.state, base: i.base })
