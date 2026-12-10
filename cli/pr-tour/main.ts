// The command line: `node pr-tour.mjs comment` in a pull request workflow (action/action.yml runs it). Only GitHub API
// calls: it never checks out, builds or runs the pull request's code, so it is safe under pull_request_target.
import { OPEN_PAGE, validLinkValue } from '../../src/core/prLink'
import { ApiError, github, type Github } from './api'
import { checkRunText, commentBody, type CommentParts } from './body'
import { pullChanges } from './changes'
import { upsertCheckRun } from './checkRun'
import { upsertComment } from './comment'
import { readContext, type PrContext, type Resolved } from './env'
import { baseJourneys, rankJourneys } from './journeys'
import { sharedTour } from './tour'
import { VERSION } from './version'

/** 0: the comment is up to date; 2: it couldn't be (the reason is the one line printed). */
export const EXIT = { ok: 0, failed: 2 } as const

const HELP = `pr-tour.mjs ${VERSION}: keeps a "Tour this PR in VS Code" comment and check run on a pull request (Code Notes,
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
  const read = readContext(env, VERSION)
  let r: Resolved
  if (read.ok === 'push') {
    const push = read
    // A push that changed a shared tour: the comment of the branch's open pull request, if it has one.
    let pull: unknown
    try {
      pull = await pullOfPush(github(push.api, push.token), env.GITHUB_REPOSITORY ?? '', push.branch)
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      print(`✗ PR tour: GitHub refused a call, the comment is unchanged: ${oneLine(e.message)}`)
      return EXIT.failed
    }
    if (!pull) {
      print(`PR tour: no open pull request from ${push.branch}; nothing to update.`)
      return EXIT.ok
    }
    r = push.complete(pull)
  } else {
    r = read
  }
  if (!r.ok) {
    print(`✗ PR tour: ${r.why}`)
    return EXIT.failed
  }
  const gh = github(r.ctx.api, r.ctx.token)
  let parts: CommentParts
  try {
    parts = await partsFor(gh, r.ctx)
    const done = await upsertComment(gh, r.ctx, commentBody(parts))
    print(`PR tour comment ${done} on #${r.ctx.pr}.`)
  } catch (e) {
    if (!(e instanceof ApiError)) throw e
    print(`✗ PR tour: GitHub refused a call, the comment is unchanged: ${oneLine(e.message)}`)
    return EXIT.failed
  }
  try {
    print(`PR tour check run ${await upsertCheckRun(gh, r.ctx, checkRunText(parts))}.`)
  } catch (e) {
    if (!(e instanceof ApiError)) throw e
    // The comment is there: a missing check run is a warning (an older workflow without `checks: write`), not a failure.
    const why = e.status === 403 ? 'the workflow needs `checks: write` in its permissions' : oneLine(e.message)
    print(`::warning::PR tour: no check run (${why}); the comment is up to date.`)
  }
  return EXIT.ok
}

/** The open pull request whose head is `branch` of `repo` itself (a fork's branch is not pushed here), if any. */
async function pullOfPush(gh: Github, repo: string, branch: string): Promise<unknown> {
  const owner = repo.split('/')[0]
  const pulls = await gh.find(`/repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=10`)
  return Array.isArray(pulls) ? pulls.find((p: any) => p?.head?.ref === branch && p?.head?.repo?.full_name === repo) : undefined
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The pull request as it is now: its tour, its size, and the base's journeys on its changed lines. */
async function partsFor(gh: Github, ctx: PrContext): Promise<CommentParts> {
  const [tour, changes, journeys] = await Promise.all([sharedTour(gh, ctx), pullChanges(gh, ctx), baseJourneys(gh, ctx)])
  return {
    link: { repo: ctx.repo, pr: ctx.pr, head: ctx.head, host: ctx.host, ...optionalLinkParts(ctx) },
    ref: ctx.actionRef, openPage: ctx.openPage, tour, small: changes.size.small,
    journeys: changes.size.small ? [] : rankJourneys(journeys, changes.files), web: ctx.web, baseSha: ctx.baseSha,
  }
}

/** The link's optional values that the extension accepts (one it would refuse would spoil the whole link). */
function optionalLinkParts(ctx: PrContext) {
  const keep = (k: 'branch' | 'base' | 'author', v: string) => (validLinkValue(k, v) ? { [k]: v } : {})
  return { ...keep('branch', ctx.headRef), ...keep('base', ctx.baseRef), ...keep('author', ctx.author) }
}
