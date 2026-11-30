// steps.show: a controller's steps walked as a tour of their own, with the walk, card, marks, links and value hints of
// a journey, and no map. The steps are checked against their files first; a step that can't be shown is left out and
// said in the result's `problems`.
import type { StepsShowResult } from '../protocol/bridge'
import { readStepList, readStepsShow } from '../core/bridge/requests'
import { captureStepAnchor } from '../journeys/steps'
import { HandlerContext, RequestError, valid } from './failure'
import { tour } from './ports'
import { stepFiles } from './stepFiles'

export async function showSteps(params: unknown, c: HandlerContext): Promise<StepsShowResult> {
  const steps = valid(readStepList(params))
  const folder = (params as { folder?: unknown }).folder
  const files = await stepFiles(typeof folder === 'string' ? folder : undefined, steps)
  const read = valid(readStepsShow(params, { controller: c.controller.name, file: files.file, capture: captureStepAnchor }))
  const made = await c.tours.show(files.folder, read.journey, c.controller.name)
  if (!made.ok) throw new RequestError(`the steps can't be shown: ${made.why}`)
  const lj = made.value
  // The explanation of a reveal gives way to the tour.
  c.hint.dismiss()
  await tour().goToStep(lj, read.start)
  return { id: lj.j.id, step: read.start, steps: lj.j.steps.length, marks: read.marks, problems: read.problems }
}
