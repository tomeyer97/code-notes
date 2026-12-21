// The pull request link: vscode://tomeyer97.code-journeys/pr?repo=<owner/name>&pr=<n>&head=<sha>&…, built by the PR
// comment (its CLI) and read by the extension's /pr route; and its https form, the open page with the same values in
// its fragment (docs/open/, whose script is bundled from this module: one set of rules). Every value comes from a web
// page, so each is checked here before anything uses it (a git argument, a folder name). No vscode and no DOM here:
// the CLI and the page import it too. docs/pr-tours.md describes the link.

/** What a pull request link carries. Nothing secret: the extension reads everything else from git. */
export interface PrLink {
  /** `owner/name`. */
  repo: string
  /** The pull request's number. */
  pr: number
  /** The head commit when the link was made (the fetched head may be newer). */
  head: string
  /** The head branch's name. */
  branch?: string
  /** The base branch's name. */
  base?: string
  /** The pull request author's login. */
  author?: string
  /** The forge's host name; github.com when the link names none. */
  host: string
}

/** The values a link may leave out (a comment written without them still opens). */
export const PR_LINK_OPTIONAL = ['branch', 'base', 'author'] as const
export type PrLinkOptional = (typeof PR_LINK_OPTIONAL)[number]

/** The parameters a link may carry, in the order the builder writes them. */
export const PR_LINK_PARAMS = ['repo', 'pr', 'head', ...PR_LINK_OPTIONAL, 'host'] as const
export type PrLinkParam = (typeof PR_LINK_PARAMS)[number]

/** A link that can't be used: the first parameter that is missing or wrong, and why. */
export interface PrLinkError { param: PrLinkParam; reason: 'missing' | 'invalid' }

export type PrLinkResult = { ok: true; link: PrLink } | { ok: false; error: PrLinkError }

export const DEFAULT_HOST = 'github.com'
/** The extension's own URI authority (publisher.name). */
export const LINK_AUTHORITY = 'tomeyer97.code-journeys'

/**
 * Code Journeys' GitHub repository: the action, the badge and the open page are served from it. action/action.yml and
 * docs/open/index.html can't import it: test/prTourRecipe.test.ts checks they name the same.
 */
export const REPO = 'tomeyer97/code-notes'
/** The action workflows use: `uses: <ACTION>@<ref>`. */
export const ACTION = `${REPO}/action`
/**
 * The https page a comment links to (GitHub keeps only http(s) links in a comment): it reads the link's values from
 * its fragment, checks them with parsePrFragment and opens prLinkUri. Served by GitHub Pages from docs/open/.
 */
export const OPEN_PAGE = `https://${REPO.replace('/', '.github.io/')}/open/`

// What each value may look like. GitHub's own rules, a little wider: a link we can't open is worse than one more
// character allowed, but nothing here can start an option (`-`) or leave a folder (`..`, `/`).
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const NAME = /^[A-Za-z0-9._-]{1,100}$/
const PR_NUMBER = /^[1-9][0-9]{0,8}$/
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** A full commit id (SHA-1 or SHA-256, lowercase hex): the one check every PR tours module uses. */
export const isCommitSha = (v: string) => SHA.test(v)

/** A commit as people read it: the first 7 characters, everywhere in PR tours (logs included). */
export const shortSha = (sha: string) => sha.slice(0, 7)

/** A commit as a tour file's own `commit` may name it: full, or abbreviated to 7 or more hex digits (an agent writes
 *  either). Only for reading what a tour says; a link or a git argument takes isCommitSha. */
export const isCommitOrShortSha = (v: string) => /^[0-9a-f]{7,64}$/.test(v)

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\[bot\])?$/
const HOST = /^[a-z0-9](?:[a-z0-9.-]{0,252})(?::[0-9]{1,5})?$/

/** `owner/name` as GitHub allows it (a name of only dots is no repository). */
export function validRepo(repo: string): boolean {
  const [owner, name, ...rest] = repo.split('/')
  return !rest.length && OWNER.test(owner ?? '') && NAME.test(name ?? '') && !/^\.+$/.test(name) && name.toLowerCase() !== '.git'
}

/** A branch name git would accept (git check-ref-format's rules), never one that reads as an option. */
export function validBranch(b: string): boolean {
  return b.length > 0 && b.length <= 255 && !/[\x00-\x20\x7f~^:?*[\\]/.test(b) && !b.startsWith('-')
    && !b.startsWith('/') && !b.endsWith('/') && !b.endsWith('.') && !b.endsWith('.lock')
    && !b.includes('..') && !b.includes('//') && !b.includes('@{') && b !== '@'
    && !b.split('/').some((p) => p.startsWith('.'))
}

type Check = (v: string) => boolean
const CHECKS: Record<PrLinkParam, Check> = {
  repo: validRepo,
  pr: (v) => PR_NUMBER.test(v),
  head: isCommitSha,
  branch: validBranch,
  base: validBranch,
  author: (v) => LOGIN.test(v),
  host: (v) => HOST.test(v),
}
const REQUIRED: readonly PrLinkParam[] = ['repo', 'pr', 'head']

/** `v` is a value the link's parameter `k` accepts (the comment's CLI leaves out an optional one that isn't). */
export const validLinkValue = (k: PrLinkParam, v: string): boolean => CHECKS[k](v)

/** The optional values the link accepts, the others left out (one it would refuse would spoil the whole link). */
export function validOptionals(values: Record<PrLinkOptional, string>): Partial<Pick<PrLink, PrLinkOptional>> {
  const out: Partial<Pick<PrLink, PrLinkOptional>> = {}
  for (const k of PR_LINK_OPTIONAL) if (validLinkValue(k, values[k])) out[k] = values[k]
  return out
}

/**
 * The link's query read and checked; parameters it does not know are ignored (among them the `url=` that the
 * vscode.dev/redirect page of older comments appended).
 */
export function parsePrLink(query: string): PrLinkResult {
  const p = new URLSearchParams(query)
  const got: Partial<Record<PrLinkParam, string>> = {}
  for (const k of PR_LINK_PARAMS) {
    const raw = p.get(k)
    // An empty optional value is the same as none (a comment written without a branch name).
    if (raw === null || (raw === '' && !REQUIRED.includes(k))) continue
    const v = k === 'host' ? raw.toLowerCase() : raw
    if (!CHECKS[k](v)) return { ok: false, error: { param: k, reason: raw === '' ? 'missing' : 'invalid' } }
    got[k] = v
  }
  const missing = REQUIRED.find((k) => got[k] === undefined)
  if (missing) return { ok: false, error: { param: missing, reason: 'missing' } }
  const link: PrLink = { repo: got.repo!, pr: Number(got.pr), head: got.head!, host: got.host ?? DEFAULT_HOST }
  for (const k of PR_LINK_OPTIONAL) if (got[k]) link[k] = got[k]
  return { ok: true, link }
}

/** The link's query (the default host left out). */
export function prLinkQuery(l: PrLink): string {
  const q = new URLSearchParams()
  q.set('repo', l.repo)
  q.set('pr', String(l.pr))
  q.set('head', l.head)
  for (const k of PR_LINK_OPTIONAL) if (l[k]) q.set(k, l[k]!)
  if (l.host !== DEFAULT_HOST) q.set('host', l.host)
  return q.toString()
}

/** vscode://tomeyer97.code-journeys/pr?…: the link the extension handles. */
export const prLinkUri = (l: PrLink) => `vscode://${LINK_AUTHORITY}/pr?${prLinkQuery(l)}`

/**
 * The https link a PR comment carries: the open page (`page`, an https URL validOpenPage accepted) with the link's
 * query as its fragment. A fragment never reaches a server: the page's host does not learn which pull request was opened.
 */
export const prOpenUrl = (l: PrLink, page: string = OPEN_PAGE) => `${page}#${prLinkQuery(l)}`

/** The open page's fragment (`#repo=…&pr=…`, the `#` optional) read and checked by parsePrLink's rules. */
export const parsePrFragment = (hash: string): PrLinkResult => parsePrLink(hash.replace(/^#/, ''))

/**
 * `url` as an open page the comment may link to (the action's `open-page` input: a company's own copy of the page), or
 * undefined: https only, no user name or password, no fragment of its own (the link's values go there).
 */
export function validOpenPage(url: string): string | undefined {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    // Not a URL at all: the caller says so.
    return undefined
  }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password || u.hash || url.includes('#')) return undefined
  return u.href
}

/** Whether a pull request's host is named wherever the pull request is: any host but github.com. A security rule: a
 *  look-alike repository on a stranger's server must never read like the person's own. repoLabel, prLabel and the
 *  open page's back link name it through this. */
export const namesHost = (l: Pick<PrLink, 'host'>) => l.host !== DEFAULT_HOST

/** "owner/name", or "git.example.com/owner/name" (namesHost). */
export const repoLabel = (l: Pick<PrLink, 'repo' | 'host'>) => (namesHost(l) ? `${l.host}/${l.repo}` : l.repo)

/** "#42 of owner/name", "#42 of git.example.com/owner/name": how messages and the open page name the pull request. */
export const prLabel = (l: Pick<PrLink, 'pr' | 'repo' | 'host'>) => `#${l.pr} of ${repoLabel(l)}`

/** The pull request's page on its forge. */
export const prWebUrl = (l: Pick<PrLink, 'pr' | 'repo' | 'host'>) => `https://${l.host}/${l.repo}/pull/${l.pr}`

/** Why a link can't be opened, as a clause: `its "pr" is invalid`. The extension's message and the open page's. */
export const brokenLinkReason = (e: PrLinkError) => `its "${e.param}" is ${e.reason}`
