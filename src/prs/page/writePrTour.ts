// "Write a tour of this PR": the journey writer (Claude Code with the code-journey skill, src/write/claudeRun.ts) with a
// change-sized prompt; the tour it writes into the staging folder is checked like a check's tour (stagedTour.ts) and
// saved as the person's own tour of the pull request (tourLookup.ts, place c). One progress notification while it runs.
import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { copyPrompt, TOUR_SLUG, writePrompt, type PrChange } from '../../core/prTourPrompt'
import { withPr } from '../../core/prTour'
import { log } from '../../platform/host'
import { journeyJob, journeyPy, prepareJourneyRun, reportNotReady, runJourneySkill, type JourneyRunReady } from '../../write/claudeRun'
import { savePersonalTour } from '../tour/personalTour'
import { stepCountProblem, tourCheckProblems } from './stagedTour'

export type WriteOutcome = { kind: 'written' } | { kind: 'not-started' } | { kind: 'cancelled' } | { kind: 'failed'; why: string }

/** Writes the tour of `change` with Claude Code into `output` (the personal tour's absolute path, or the person's copy
 *  of the author's tour). `skill`: the skill's folder a copied prompt names (without Claude Code, the prompt goes on
 *  the clipboard). `keep`: fields the tour keeps whatever the agent wrote (a copy's `copyOf`, who shared it). */
export async function writePrTour(
  folder: vscode.WorkspaceFolder, change: PrChange, output: string, skill: string, keep: Record<string, unknown> = {},
): Promise<WriteOutcome> {
  const ready = await prepareJourneyRun(folder, {
    what: 'write tours',
    ownAgent: { prompt: copyPrompt({ ...change, output, skill, cwd: folder.uri.fsPath }), notice: 'Copied a prompt for your agent to write the tour' },
  })
  if (!ready.ok) {
    reportNotReady(ready)
    return { kind: 'not-started' }
  }
  const n = change.ref.number
  const job = journeyJob(ready, 'write', `Tour of pull request #${n}`)
  const doing = change.since ? 'adding steps for the new changes to its tour' : 'writing its tour'
  log().info(`pull request #${n}: Claude (${job.model}) is ${doing} (${change.steps.join('-')} steps)`)
  const prompt = writePrompt({ ...change, skill: ready.skill, bundled: ready.bundled, stage: ready.staging.stage })
  const title = change.since ? `Adding steps to the tour of #${n}` : `Writing the tour of #${n}`
  const res = await runJourneySkill(job, title, ready, { prompt })
  try {
    if (res.cancelled) return { kind: 'cancelled' }
    if (res.error) return { kind: 'failed', why: res.error.split('\n')[0].slice(0, 160) }
    return await keepStaged(ready, change, output, job.model, keep)
  } finally {
    ready.staging.cleanup()
  }
}

/** The staged tour, stamped with the model, checked, then saved with its `pr` at `output`. */
async function keepStaged(r: JourneyRunReady, change: PrChange, output: string, model: string, keep: Record<string, unknown>): Promise<WriteOutcome> {
  const staged = path.join(r.staging.dir, `${TOUR_SLUG}.json`)
  let tour: Record<string, unknown>
  try { tour = JSON.parse(await fs.promises.readFile(staged, 'utf8')) } catch { return { kind: 'failed', why: 'Claude wrote no tour' } }
  const chk = await journeyPy(r.skill, r.repo, r.staging.stage, ['check', r.repo, TOUR_SLUG, 'quiet'])
  const problems = tourCheckProblems(chk.out)
  if (problems.length) {
    log().error(`pull request #${change.ref.number}: the tour didn't pass journey.py check:\n${problems.join('\n')}`)
    return { kind: 'failed', why: problems[0] }
  }
  const steps = Array.isArray(tour.steps) ? tour.steps.length : 0
  const count = stepCountProblem(steps, change.steps)
  if (count) return { kind: 'failed', why: count }
  await savePersonalTour(output, withPr({ ...tour, ...keep, model, createdAt: new Date().toISOString() }, change.ref))
  return { kind: 'written' }
}
