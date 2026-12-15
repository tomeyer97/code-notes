// The one comment on the pull request: found again by its marker (any page of the comments), updated in place, or
// created on the first run. Never a second one.
import type { Github } from './api'
import { MARKER } from './body'
import type { PrContext } from './env'

export type Upserted = 'created' | 'updated' | 'unchanged'

export async function upsertComment(gh: Github, ctx: PrContext, body: string): Promise<Upserted> {
  const issue = `/repos/${ctx.repo}/issues`
  const comments = await gh.all(`${issue}/${ctx.pr}/comments`)
  const mine = comments.find((c) => typeof c?.body === 'string' && c.body.includes(MARKER))
  if (!mine) {
    await gh.call('POST', `${issue}/${ctx.pr}/comments`, { body })
    return 'created'
  }
  if (mine.body === body) return 'unchanged'
  await gh.call('PATCH', `${issue}/comments/${mine.id}`, { body })
  return 'updated'
}
