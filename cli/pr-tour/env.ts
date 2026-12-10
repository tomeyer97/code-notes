// What the comment is about, read from the workflow's environment: the event file GitHub writes, the repository, the
// token, the API and web addresses (GitHub Enterprise sets its own), the action's own ref and inputs (ACTION_VARS, the
// one list of them: the CLI's help prints it). The event is a pull request's (opened, reopened, ready for review), or a
// push that changed a shared tour: then the pull request is the open one of the pushed branch (resolveContext looks it
// up through the pulls API).
import fs from 'node:fs'
import { forkOf, type PullJson } from '../../src/core/githubJson'
import { isCommitSha, OPEN_PAGE, validOpenPage, validRepo } from '../../src/core/prLink'
import { releaseTag } from '../../src/core/prTourRecipe'
import { github, type Github } from './api'

/** The pull request and where to reach GitHub: everything the comment needs. */
export interface PrContext {
  /** `owner/name` of the base repository (where the comment goes). */
  repo: string
  pr: number
  /** The head commit, and the head and base branch names. */
  head: string
  headRef: string
  baseRef: string
  /** The base branch's commit: its journeys are read there. */
  baseSha: string
  /** The pull request author's login. */
  author: string
  /** The forge's host name (github.com, or a GitHub Enterprise host), for the link. */
  host: string
  /** The REST API's base URL. */
  api: string
  /** The web address's origin (`https://github.com`), for links to files. */
  web: string
  /** The ref the action runs from (a tag, a branch or a commit): the badge is read from there. */
  actionRef: string
  token: string
  /** The repository's journeys folder (codeNotes.journeys.folder). */
  journeysFolder: string
  /** The https page the badge links to (the action's `open-page` input; Code Journeys' own page by default). */
  openPage: string
  /** The workflow that started this run is older than this version's: it ran on a plain push (`synchronize`, which
   *  this version's triggers leave out). */
  outdatedWorkflow?: boolean
}

/** The pull request's own part of the context: from the event's pull request, or the pulls API's. */
type PullPart = Pick<PrContext, 'pr' | 'head' | 'headRef' | 'baseRef' | 'baseSha' | 'author'>
/** The rest of the context: the repository, where to reach GitHub, the action's inputs. */
export type ContextBase = Omit<PrContext, keyof PullPart>

/** The context, or why there is none. */
export type Resolved = { kind: 'pr'; ctx: PrContext } | { kind: 'error'; why: string }
/** What the environment says: the context; a push to `branch`, whose open pull request completes `base`; or why neither. */
export type ContextResult = Resolved | { kind: 'push'; branch: string; base: ContextBase }

/** codeNotes.journeys.folder's default (package.json): the folder read unless the action's input names another. */
export const DEFAULT_JOURNEYS_FOLDER = 'journeys'
/** The variable the action sets from its `journeys-folder` input. */
export const JOURNEYS_VAR = 'PR_TOUR_JOURNEYS_FOLDER'
/** The variable the action sets to its own ref (`github.action_ref`); GITHUB_ACTION_REF is read when it is empty. */
export const ACTION_REF_VAR = 'PR_TOUR_ACTION_REF'
/** The variable the action sets from its `open-page` input; empty means Code Journeys' own page. */
export const OPEN_PAGE_VAR = 'PR_TOUR_OPEN_PAGE'

/** The variables action/action.yml sets for the CLI, what each is and its default (for `version`): read here, listed
 *  in the CLI's help, and test/prTourRecipe.test.ts checks action.yml sets exactly these. */
export const actionVars = (version: string): { name: string; what: string; fallback: string }[] => [
  { name: JOURNEYS_VAR, what: 'the journeys folder', fallback: DEFAULT_JOURNEYS_FOLDER },
  { name: ACTION_REF_VAR, what: 'the badge\'s ref', fallback: releaseTag(version) },
  { name: OPEN_PAGE_VAR, what: 'the https page the badge links to', fallback: OPEN_PAGE },
]

/** A git ref as a URL path: a tag, a branch (with slashes) or a commit; nothing that leaves the path. */
const REF = /^(?!.*\.\.)(?!\/)[\w./-]{1,255}$/
/** A folder inside the repository: plain path segments (letters, digits, `_`, `.`, `-`), none of them `.` or `..`. */
function isFolderInside(folder: string): boolean {
  return folder.split('/').every((part) => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..')
}

/** The context from `env`, or why there is none (one line). */
export function readContext(env: NodeJS.ProcessEnv, version: string): ContextResult {
  const token = env.GITHUB_TOKEN
  if (!token) return fail('GITHUB_TOKEN is not set (the action passes its token input)')
  const repo = env.GITHUB_REPOSITORY ?? ''
  if (!validRepo(repo)) return fail('GITHUB_REPOSITORY is not set to owner/name')
  const ev = readEvent(env.GITHUB_EVENT_PATH)
  if (typeof ev === 'string') return fail(ev)
  const folder = (env[JOURNEYS_VAR] || DEFAULT_JOURNEYS_FOLDER).replace(/\/+$/, '')
  if (!isFolderInside(folder)) return fail(`journeys-folder "${folder}" is not a folder inside the repository`)
  const page = env[OPEN_PAGE_VAR]?.trim() || OPEN_PAGE
  const openPage = validOpenPage(page)
  if (!openPage) return fail(`open-page "${page}" is not an https URL (without a #fragment)`)
  const web = webOf(env.GITHUB_SERVER_URL)
  if (!web) return fail(`GITHUB_SERVER_URL "${env.GITHUB_SERVER_URL}" is not a URL`)
  const base: ContextBase = {
    repo,
    host: web.host,
    web: web.origin,
    api: (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, ''),
    token,
    journeysFolder: folder,
    actionRef: actionRef(env, version),
    openPage,
  }
  if ('branch' in ev) return { kind: 'push', branch: ev.branch, base }
  return contextFromPull(ranOnPlainPush(ev) ? { ...base, outdatedWorkflow: true } : base, ev.pull)
}

/** The workflow that started this run is older than this version's: this version's triggers leave a plain push to the
 *  pull request (`synchronize`) out (a push runs it only when it changes a shared tour), an older one ran on each. */
const ranOnPlainPush = (ev: { action?: string }) => ev.action === 'synchronize'

/** The context of the pull request `pull` (the event's, or the pulls API's answer for a push), or why it can't be used. */
export function contextFromPull(base: ContextBase, pull: unknown): Resolved {
  const part = pullPart(pull)
  return typeof part === 'string' ? fail(part) : { kind: 'pr', ctx: { ...base, ...part } }
}

/**
 * The ref the action runs from (`uses: …/action@<ref>`), so the badge comes from the same tag, branch or commit as the
 * code; `v<version>` (this build's release tag) when the runner doesn't say or says something unusable.
 */
export function actionRef(env: NodeJS.ProcessEnv, version: string): string {
  const ref = (env[ACTION_REF_VAR] || env.GITHUB_ACTION_REF || '').replace(/^refs\/(?:heads|tags)\//, '')
  return REF.test(ref) ? ref : releaseTag(version)
}

/** The event file's pull request, or the branch a push went to, or why neither can be read. */
function readEvent(file: string | undefined): { pull: unknown; action?: string } | { branch: string } | string {
  if (!file) return 'GITHUB_EVENT_PATH is not set: run it in a GitHub workflow'
  let ev: any
  try {
    ev = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    return `can't read the event file: ${(e as Error).message}`
  }
  if (ev?.pull_request) return { pull: ev.pull_request, ...(typeof ev.action === 'string' ? { action: ev.action } : {}) }
  const ref = typeof ev?.ref === 'string' ? ev.ref : ''
  if (ref.startsWith('refs/heads/') && ref.length > 'refs/heads/'.length) return { branch: ref.slice('refs/heads/'.length) }
  return 'not a pull request event or a push to a branch: run it on pull_request_target (or pull_request) and push'
}

/** A pull request object (the event's, or the pulls API's) as the context's fields, or why it can't be used. */
function pullPart(p: any): PullPart | string {
  const part: PullPart = {
    pr: Number(p?.number),
    head: String(p?.head?.sha ?? ''),
    headRef: String(p?.head?.ref ?? ''),
    baseRef: String(p?.base?.ref ?? ''),
    baseSha: String(p?.base?.sha ?? ''),
    author: String(p?.user?.login ?? ''),
  }
  if (!Number.isInteger(part.pr) || part.pr < 1) return 'the event has no pull request number'
  if (!isCommitSha(part.head) || !isCommitSha(part.baseSha)) return 'the event has no head or base commit'
  return part
}

/** The web address's host (and port) and origin; github.com when unset. */
function webOf(server: string | undefined): { host: string; origin: string } | undefined {
  try {
    const u = new URL(server || 'https://github.com')
    return { host: u.host.toLowerCase(), origin: u.origin }
  } catch {
    // Not a URL: the caller says so.
    return undefined
  }
}

const fail = (why: string): Resolved => ({ kind: 'error', why })

// ---------- a push: its branch's open pull request ----------

/**
 * The pull request this run is about: the event's; on a push that changed a shared tour, the pushed branch's open pull
 * request (`no-pull`: it has none). Throws an ApiError when GitHub refuses the lookup.
 */
export async function resolveContext(env: NodeJS.ProcessEnv, version: string): Promise<Resolved | { kind: 'no-pull'; branch: string }> {
  const read = readContext(env, version)
  if (read.kind !== 'push') return read
  const pull = await pullOfPush(github(read.base.api, read.base.token), read.base.repo, read.branch)
  return pull ? contextFromPull(read.base, pull) : { kind: 'no-pull', branch: read.branch }
}

/** The pull request's head is `branch` of `repo` itself: not a fork's (src/core/githubJson.ts forkOf, the extension's
 *  rule: any case; a deleted head repository is a fork's), whose branch of the same name is someone else's. */
const isBranchOf = (repo: string, branch: string) => (p: PullJson | null | undefined) =>
  !!p && p.head?.ref === branch && forkOf(p, repo) === false

/** The open pull request whose head is `branch` of `repo` itself (a fork's branch is not pushed here), if any. */
async function pullOfPush(gh: Github, repo: string, branch: string): Promise<PullJson | undefined> {
  const owner = repo.split('/')[0]
  const query = new URLSearchParams({ state: 'open', head: `${owner}:${branch}`, per_page: '10' })
  const pulls = await gh.find(`/repos/${repo}/pulls?${query}`)
  return Array.isArray(pulls) ? pulls.find(isBranchOf(repo, branch)) : undefined
}
