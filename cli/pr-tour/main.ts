// The command line: `node pr-tour.mjs comment` in a pull request workflow (action/action.yml runs it). Only GitHub API
// calls: it never checks out, builds or runs the pull request's code, so it is safe under pull_request_target.
import { validLinkValue } from '../../src/core/prLink'
import { ApiError, github, type Github } from './api'
import { commentBody } from './body'
import { pullChanges } from './changes'
import { upsertComment } from './comment'
import { readContext, type PrContext } from './env'
import { baseJourneys, rankJourneys } from './journeys'
import { sharedTour } from './tour'
import { VERSION } from './version'

/** 0: the comment is up to date; 2: it couldn't be (the reason is the one line printed). */
export const EXIT = { ok: 0, failed: 2 } as const

const HELP = `pr-tour.mjs ${VERSION}: keeps a "Tour this PR in VS Code" comment on a pull request (Code Notes, docs/pr-tours.md)

  comment    create or update the comment (in a GitHub workflow on pull_request_target or pull_request)

Reads GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_API_URL and GITHUB_SERVER_URL (GitHub Enterprise),
and PR_TOUR_JOURNEYS_FOLDER (default: journeys). Exit 0: done; 2: it couldn't (one line says why).`

export async function main(argv: string[], env: NodeJS.ProcessEnv, print: (line: string) => void): Promise<number> {
  const [cmd] = argv
  if (cmd === 'comment') return comment(env, print)
  print(HELP)
  return cmd === undefined || cmd === 'help' ? EXIT.ok : EXIT.failed
}

async function comment(env: NodeJS.ProcessEnv, print: (line: string) => void): Promise<number> {
  const r = readContext(env)
  if (!r.ok) {
    print(`✗ PR tour: ${r.why}`)
    return EXIT.failed
  }
  try {
    const gh = github(r.ctx.api, r.ctx.token)
    const done = await upsertComment(gh, r.ctx, await bodyFor(gh, r.ctx))
    print(`PR tour comment ${done} on #${r.ctx.pr}.`)
    return EXIT.ok
  } catch (e) {
    if (!(e instanceof ApiError)) throw e
    print(`✗ PR tour: GitHub refused a call, the comment is unchanged: ${e.message.replace(/\s+/g, ' ').trim()}`)
    return EXIT.failed
  }
}

/** The comment for the pull request as it is now: its tour, and the base's journeys on its changed lines. */
async function bodyFor(gh: Github, ctx: PrContext): Promise<string> {
  const [tour, changes, journeys] = await Promise.all([sharedTour(gh, ctx), pullChanges(gh, ctx), baseJourneys(gh, ctx)])
  return commentBody({
    link: { repo: ctx.repo, pr: ctx.pr, head: ctx.head, host: ctx.host, ...optionalLinkParts(ctx) },
    version: VERSION, tour, login: ctx.author, journeys: rankJourneys(journeys, changes),
  })
}

/** The link's optional values that the extension accepts (one it would refuse would spoil the whole link). */
function optionalLinkParts(ctx: PrContext) {
  const keep = (k: 'branch' | 'base' | 'author', v: string) => (validLinkValue(k, v) ? { [k]: v } : {})
  return { ...keep('branch', ctx.headRef), ...keep('base', ctx.baseRef), ...keep('author', ctx.author) }
}
