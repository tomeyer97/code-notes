// "Add steps for the new changes" on a tour behind its head (the tour's line): the agent that writes tours
// (page/writePrTour.ts, the same run as Write) is given the tour and the new commits only, and adds steps for what
// they change. The result is the person's: their own tour, or their copy of the author's (never the author's file);
// written for the head, so the tour is no longer behind. Until then a Refresh only re-anchors the steps
// (refreshTour.ts): nobody has read the new commits into the tour. The run itself is the controller's
// (tourController.ts); no vscode here (unit-tested).
import type { PrChange } from '../../core/prTourPrompt'
import { tourShape } from './tourShape'
import { isOwn } from './ownTour'
import type { PrContext } from './prContext'
import type { PrDiff } from './tourGit'
import { stepCount, tourHash, type FoundTour } from './tourLookup'

/** How long adding steps for a few new commits takes, about (a tour's few new steps). */
export const ADD_STEPS_ESTIMATE = 'about 1 min'
/** At most this many steps are added; a tour never gets more than MAX_STEPS. */
const MAX_ADDED = 3, MAX_STEPS = 14

/** The change to give the agent: the new commits since `shown` was written, its step range (its own steps, up to
 *  MAX_ADDED more). Undefined when there is nothing to add (current, or its commit unknown). */
export function addStepsChange(shown: FoundTour, diff: Pick<PrDiff, 'base' | 'from' | 'added' | 'removed' | 'docsOnly'>, ref: PrChange['ref']): PrChange | undefined {
  const written = shown.pr?.head ?? shown.commit
  if (!written || written === ref.head) return undefined
  const n = stepCount(shown)
  const { kind } = tourShape(diff)
  return { ref, base: diff.base, from: diff.from, kind, steps: [n, Math.min(MAX_STEPS, Math.max(n, n + MAX_ADDED))], since: { commit: written, tour: shown.file } }
}

/** Where the steps added go, and what that file keeps: the person's own tour; for the author's tour, the person's copy
 *  of it (which tour it is a copy of, who shared it). */
export function addStepsTarget(shown: FoundTour, ctx: Pick<PrContext, 'personalFile' | 'copyFile'>): { file: string; keep: Record<string, unknown> } {
  if (isOwn(shown)) return { file: ctx.personalFile, keep: {} }
  const copyOf = shown.copy ? shown.tour.copyOf : tourHash(shown.tour)
  return { file: ctx.copyFile, keep: { copyOf, ...(shown.tour.pr ? { pr: shown.tour.pr } : {}) } }
}
