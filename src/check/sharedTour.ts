// One tour per pull request (docs/pr-tours.md, Decision 4): when the check is about to write its tour and the branch
// already has a shared tour (.code-notes/tours/<branch-slug>.json) of the same code, that tour becomes the check's
// `journey` instead of a second one, checked the way `questions.mjs tour-finish` checks a tour it embeds: the step
// count for the change's size, each question placed after the first step that shows its file, the file still valid.
// The same rules put a pull request's tour into a check file when its author adds it to the pull request.
// No vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { own } from '../../cli/understanding/changeFiles'
import { slugOf } from '../../cli/understanding/checkFile'
import { linesOf } from '../../cli/understanding/diff'
import { checkKind, tourSize } from '../../cli/understanding/size'
import type { Check, CheckTour, Question } from '../../cli/understanding/types'
import { validateCheck } from '../../cli/understanding/validate'
import { journeyProblem, readPrTour, sharedTourPath } from '../core/prTour'
import { gitOut } from '../platform/git'

export type Adopted = { ok: true; check: Check } | { ok: false; why: string }

/** The step after which question `q`'s answer is visible: the first in its file (or the code it also depends on);
 *  documentation and evidence questions, any step (the last). Undefined: no step shows it. */
function stepFor(q: Question & { docs?: boolean; evidence?: boolean }, steps: { file?: string }[]): number | undefined {
  const files = new Set([q.file, ...(q.also ?? []).map((x) => x.file)])
  const i = steps.findIndex((s) => !!s.file && files.has(s.file))
  if (i >= 0) return i + 1
  return q.docs || q.evidence ? steps.length : undefined
}

/** `check` with `tour` as its tour, or why the tour doesn't fit this check (the check file is then left as it was). */
export function adoptTour(check: Check, tour: Record<string, unknown>, now: Date): Adopted {
  const problem = journeyProblem(tour)
  if (problem) return { ok: false, why: problem }
  // No animations in a check's tour (as tour-finish), and no `pr`: the check file says which change it is.
  const { pr: _pr, ...rest } = tour
  const steps = (rest.steps as Record<string, unknown>[]).map(({ scene: _scene, ...s }) => s)
  const [lo, hi] = tourSize(checkKind(check), check.diffStat ? linesOf(check.diffStat) : Infinity)
  if (steps.length < lo || steps.length > hi) return { ok: false, why: `${steps.length} steps: a tour of this change has ${lo}-${hi}` }
  const questions: Question[] = []
  for (const q of check.questions) {
    const step = stepFor(q, steps as { file?: string }[])
    if (!step) return { ok: false, why: `no step shows ${q.id}'s file (${q.file})` }
    questions.push({ ...q, step })
  }
  const journey = { ...rest, steps, id: 'tour', commit: check.head, createdAt: now.toISOString() } as unknown as CheckTour
  const { noTour: _noTour, ...kept } = check
  const out: Check = { ...kept, questions, journey }
  const errs = validateCheck(out)
  return errs.length ? { ok: false, why: `the check file would not be valid: ${errs[0]}` } : { ok: true, check: out }
}

/** The same code: `from` is `to`, or only Code Journeys' own files changed between them (the commit that added the tour
 *  to the pull request, the check file itself). */
export async function sameCode(repo: string, from: string, to: string): Promise<boolean> {
  if (from === to) return true
  const out = await gitOut(repo, ['diff', '--name-only', '--no-renames', from, to], true)
  return out !== undefined && out.split('\n').filter(Boolean).every(own)
}

/** The branch's shared tour when it was written for the code of `head`; undefined otherwise (none, unreadable, or
 *  written for other code). */
export async function sharedTourFor(repo: string, branch: string, head: string): Promise<Record<string, unknown> | undefined> {
  let raw: unknown
  try { raw = JSON.parse(await fs.promises.readFile(path.join(repo, sharedTourPath(slugOf(branch))), 'utf8')) } catch { return undefined }
  const t = readPrTour(raw)
  return t.ok && (await sameCode(repo, t.pr.head, head)) ? t.tour : undefined
}

/** The check's tour taken from the branch's shared tour, when there is one of this code that fits the check. */
export async function tourFromShared(repo: string, check: Check, now: Date): Promise<Adopted | undefined> {
  const tour = await sharedTourFor(repo, check.branch, check.head)
  return tour ? adoptTour(check, tour, now) : undefined
}
