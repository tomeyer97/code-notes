// The "PR tour" check run on the head commit: the same link and status as the comment, where reviewers look (the merge
// box, the Checks tab, beside Files changed). One per commit: found again by name, updated in place. Its conclusion
// always passes, so it never blocks merging. Needs `checks: write` in the workflow.
import type { Github } from './api'
import { CHECK_NAME, type CheckRunText } from './body'
import type { PrContext } from './env'
import type { Upserted } from './comment'

export async function upsertCheckRun(gh: Github, ctx: PrContext, t: CheckRunText): Promise<Upserted> {
  const want = {
    name: CHECK_NAME, details_url: t.detailsUrl, status: 'completed', conclusion: t.conclusion,
    output: { title: t.title, summary: t.summary },
  }
  const query = `check_name=${encodeURIComponent(CHECK_NAME)}`
  const found = await gh.find(`/repos/${ctx.repo}/commits/${ctx.head}/check-runs?${query}`)
  const mine = (Array.isArray(found?.check_runs) ? found.check_runs : []).find((c: any) => c?.name === CHECK_NAME)
  if (!mine) {
    await gh.call('POST', `/repos/${ctx.repo}/check-runs`, { ...want, head_sha: ctx.head })
    return 'created'
  }
  const same = mine.details_url === t.detailsUrl && mine.conclusion === t.conclusion
    && mine.output?.title === t.title && mine.output?.summary === t.summary
  if (same) return 'unchanged'
  await gh.call('PATCH', `/repos/${ctx.repo}/check-runs/${mine.id}`, want)
  return 'updated'
}
