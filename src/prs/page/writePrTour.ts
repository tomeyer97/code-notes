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

/** Writes the tour of `change` with Claude Code into `output` (the personal tour's absolute path). `skill`: the skill's
 *  folder a copied prompt names (without Claude Code, the prompt goes on the clipboard). */
export async function writePrTour(folder: vscode.WorkspaceFolder, change: PrChange, output: string, skill: string): Promise<WriteOutcome> {
  const ready = await prepareJourneyRun(folder, {
    what: 'write tours',
    ownAgent: { prompt: copyPrompt({ ...change, output, skill }), notice: 'Copied a prompt for your agent to write the tour' },
  })
  if (!ready.ok) {
    reportNotReady(ready)
    return { kind: 'not-started' }
  }
  const n = change.ref.number
  const job = journeyJob(ready, 'write', `Tour of pull request #${n}`)
  log().info(`pull request #${n}: Claude (${job.model}) is writing its tour (${change.steps.join('-')} steps)`)
  const prompt = writePrompt({ ...change, skill: ready.skill, bundled: ready.bundled, stage: ready.staging.stage })
  const res = await runJourneySkill(job, `Writing the tour of #${n}`, ready, { prompt })
  try {
    if (res.cancelled) return { kind: 'cancelled' }
    if (res.error) return { kind: 'failed', why: res.error.split('\n')[0].slice(0, 160) }
    return await keepStaged(ready, change, output, job.model)
  } finally {
    ready.staging.cleanup()
  }
}

/** The staged tour, stamped with the model, checked, then saved with its `pr` at `output`. */
async function keepStaged(r: JourneyRunReady, change: PrChange, output: string, model: string): Promise<WriteOutcome> {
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
  await savePersonalTour(output, withPr({ ...tour, model, createdAt: new Date().toISOString() }, change.ref))
  return { kind: 'written' }
}
