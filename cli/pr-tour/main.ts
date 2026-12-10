// The command line: `node pr-tour.mjs comment` in a pull request workflow (action/action.yml runs it). Only GitHub API
// calls: it never checks out, builds or runs the pull request's code, so it is safe under pull_request_target.
import { OPEN_PAGE, validOptionals } from '../../src/core/prLink'
import { ApiError, github, type Github } from './api'
import { checkRunText, commentBody, type CommentParts } from './body'
import { pullChanges } from './changes'
import { upsertCheckRun } from './checkRun'
import { upsertComment } from './comment'
import { contextFromPull, readContext, type PrContext, type Resolved } from './env'
import { baseJourneys, rankJourneys } from './journeys'
import { sharedTour } from './tour'
import { VERSION } from './version'

/** 0: the comment is up to date; 2: it couldn't be (the reason is the one line printed). */
export const EXIT = { ok: 0, failed: 2 } as const

const HELP = `pr-tour.mjs ${VERSION}: keeps a "Tour this PR in VS Code" comment and check run on a pull request (Code Journeys,
docs/pr-tours.md)

  comment    create or update the comment and the "PR tour" check run (in a GitHub workflow on pull_request_target
             or pull_request; on push, for the pushed branch's open pull request)

Reads GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_API_URL and GITHUB_SERVER_URL (GitHub Enterprise),
PR_TOUR_JOURNEYS_FOLDER (default: journeys), PR_TOUR_ACTION_REF (the badge's ref; default: v${VERSION}) and
PR_TOUR_OPEN_PAGE (the https page the badge links to; default: ${OPEN_PAGE}).
Exit 0: done (a refused check run is a warning); 2: the comment couldn't be updated (one line says why).`

export async function main(argv: string[], env: NodeJS.ProcessEnv, print: (line: string) => void): Promise<number> {
  const [cmd] = argv
  if (cmd === 'comment') return comment(env, print)
  print(HELP)
  return cmd === undefined || cmd === 'help' ? EXIT.ok : EXIT.failed
}

async function comment(env: NodeJS.ProcessEnv, print: (line: string) => void): Promise<number> {
  const refused = (e: unknown) => onApiError(e, (err) => {
    print(`✗ PR tour: GitHub refused a call, the comment is unchanged: ${oneLine(err.message)}`)
    return EXIT.failed
  })
  let r: Awaited<ReturnType<typeof resolveContext>>
  try {
    r = await resolveContext(env)
  } catch (e) {
    return refused(e)
  }
  if (r.kind === 'no-pull') {
    print(`PR tour: no open pull request from ${r.branch}; nothing to update.`)
    return EXIT.ok
  }
  if (r.kind === 'error') {
    print(`✗ PR tour: ${r.why}`)
    return EXIT.failed
  }
  const gh = github(r.ctx.api, r.ctx.token)
  let parts: CommentParts
  try {
    parts = await partsFor(gh, r.ctx)
    print(`PR tour comment ${await upsertComment(gh, r.ctx, commentBody(parts))} on #${r.ctx.pr}.`)
  } catch (e) {
    return refused(e)
  }
  try {
    print(`PR tour check run ${await upsertCheckRun(gh, r.ctx, checkRunText(parts))}.`)
  } catch (e) {
    // The comment is there: a missing check run is a warning (an older workflow without `checks: write`), not a failure.
    onApiError(e, (err) => {
      const why = err.status === 403 ? 'the workflow needs `checks: write` in its permissions' : oneLine(err.message)
      print(`::warning::PR tour: no check run (${why}); the comment is up to date.`)
    })
  }
  return EXIT.ok
}

/** `handle(e)` when GitHub refused a call (an ApiError); any other error is a bug: thrown on. */
function onApiError<T>(e: unknown, handle: (e: ApiError) => T): T {
  if (!(e instanceof ApiError)) throw e
  return handle(e)
}

/**
 * The pull request this run is about: the event's; on a push that changed a shared tour, the pushed branch's open pull
 * request (`no-pull`: it has none). Throws an ApiError when GitHub refuses the lookup.
 */
async function resolveContext(env: NodeJS.ProcessEnv): Promise<Resolved | { kind: 'no-pull'; branch: string }> {
  const read = readContext(env, VERSION)
  if (read.kind !== 'push') return read
  const pull = await pullOfPush(github(read.base.api, read.base.token), read.base.repo, read.branch)
  return pull ? contextFromPull(read.base, pull) : { kind: 'no-pull', branch: read.branch }
}

/** A pull request as the pulls API lists it: the fields pullOfPush reads. */
interface ListedPull { head?: { ref?: string; repo?: { full_name?: string } | null } }

/** The pull request's head is `branch` of `repo` itself (a fork's branch of the same name is someone else's). */
const isBranchOf = (repo: string, branch: string) => (p: ListedPull | null | undefined) =>
  p?.head?.ref === branch && p?.head?.repo?.full_name === repo

/** The open pull request whose head is `branch` of `repo` itself (a fork's branch is not pushed here), if any. */
async function pullOfPush(gh: Github, repo: string, branch: string): Promise<ListedPull | undefined> {
  const owner = repo.split('/')[0]
  const query = new URLSearchParams({ state: 'open', head: `${owner}:${branch}`, per_page: '10' })
  const pulls = await gh.find(`/repos/${repo}/pulls?${query}`)
  return Array.isArray(pulls) ? pulls.find(isBranchOf(repo, branch)) : undefined
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The pull request as it is now: its tour, its size, and the base's journeys on its changed lines. */
async function partsFor(gh: Github, ctx: PrContext): Promise<CommentParts> {
  const [tour, changes, journeys] = await Promise.all([sharedTour(gh, ctx), pullChanges(gh, ctx), baseJourneys(gh, ctx)])
  return {
    link: {
      repo: ctx.repo,
      pr: ctx.pr,
      head: ctx.head,
      host: ctx.host,
      ...validOptionals({ branch: ctx.headRef, base: ctx.baseRef, author: ctx.author }),
    },
    ref: ctx.actionRef,
    openPage: ctx.openPage,
    tour,
    journeys: changes.size.small ? [] : rankJourneys(journeys, changes.files),
    small: changes.size.small,
    web: ctx.web,
    baseSha: ctx.baseSha,
  }
}
