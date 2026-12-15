// The command line: `node pr-tour.mjs comment` in a pull request workflow (action/action.yml runs it). Only GitHub API
// calls: it never checks out, builds or runs the pull request's code, so it is safe under pull_request_target.
import { validOptionals } from '../../src/core/prLink'
import { oneLine } from '../../src/core/text'
import { ApiError, github, type Github } from './api'
import { commentBody, OUTDATED_WORKFLOW, type CommentParts } from './body'
import { pullChanges } from './changes'
import { upsertComment } from './comment'
import { actionVars, resolveContext, type PrContext } from './env'
import { baseJourneys, rankJourneys } from './journeys'
import { sharedTour } from './tour'
import { VERSION } from './version'

/** 0: the comment is up to date; 2: it couldn't be (the reason is the one line printed). */
export const EXIT = { ok: 0, failed: 2 } as const

/** The action's variables (env.ts actionVars), as the help lists them. */
const varsText = () => actionVars(VERSION).map((v) => `${v.name} (${v.what}; default: ${v.fallback})`).join(',\n')

const HELP = `pr-tour.mjs ${VERSION}: keeps a "Tour this PR in VS Code" comment on a pull request (Code Journeys,
docs/pr-tours.md)

  comment    create or update the comment (in a GitHub workflow on pull_request_target or pull_request; on push, for
             the pushed branch's open pull request)

Reads GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_API_URL and GITHUB_SERVER_URL (GitHub Enterprise),
and what the action sets:
${varsText()}.
Exit 0: done; 2: the comment couldn't be updated (one line says why).`

export async function main(argv: string[], env: NodeJS.ProcessEnv, print: (line: string) => void): Promise<number> {
  const [cmd] = argv
  if (cmd === 'comment') return comment(env, print).catch((e) => refused(e, print))
  print(HELP)
  return cmd === undefined || cmd === 'help' ? EXIT.ok : EXIT.failed
}

/** The comment brought up to date. GitHub refusing a call throws an ApiError (main: `refused`). */
async function comment(env: NodeJS.ProcessEnv, print: (line: string) => void): Promise<number> {
  const r = await resolveContext(env, VERSION)
  if (r.kind === 'no-pull') {
    print(`PR tour: no open pull request from ${r.branch}; nothing to update.`)
    return EXIT.ok
  }
  if (r.kind === 'error') {
    print(`✗ PR tour: ${r.why}`)
    return EXIT.failed
  }
  const gh = github(r.ctx.api, r.ctx.token)
  const body = commentBody(await partsFor(gh, r.ctx))
  // GitHub shows it on the run: the lead sees it without opening the repository in VS Code.
  if (r.ctx.outdatedWorkflow) print(`::warning title=PR tour::${OUTDATED_WORKFLOW}`)
  print(`PR tour comment ${await upsertComment(gh, r.ctx, body)} on #${r.ctx.pr}.`)
  return EXIT.ok
}

/** GitHub refused a call (an ApiError): one line, the comment unchanged. Any other error is a bug: thrown on. */
function refused(e: unknown, print: (line: string) => void): number {
  if (!(e instanceof ApiError)) throw e
  print(`✗ PR tour: GitHub refused a call, the comment is unchanged: ${oneLine(e.message)}`)
  return EXIT.failed
}

/** The pull request as it is now: its tour, its size, and the base's journeys on its changed lines (a small change
 *  names none: they are not read then). */
async function partsFor(gh: Github, ctx: PrContext): Promise<CommentParts> {
  const changed = pullChanges(gh, ctx)
  const picks = changed.then(async (c) => (c.size.small ? [] : rankJourneys(await baseJourneys(gh, ctx), c.files, c.total)))
  const [tour, changes, journeys] = await Promise.all([sharedTour(gh, ctx), changed, picks])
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
    journeys,
    small: changes.size.small,
    web: ctx.web,
    baseSha: ctx.baseSha,
    ...(ctx.outdatedWorkflow ? { outdatedWorkflow: true } : {}),
  }
}
