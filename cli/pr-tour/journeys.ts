// The repository's journeys that walk the changed code: the base branch's journeys folder (read through the contents
// API), the ones whose steps cover a clear share of the pull request's changed lines, ranked by how many they cover.
// The PR comment's alone: VS Code's PR page marks steps on changed lines (src/core/prDiffMap.ts) but names no journeys
// to start with, so there is nothing for it to disagree with.
import { parseJourney, type Journey } from '../../src/core/format/journeyModel'
import type { LineRange, StepPlace } from '../../src/core/prDiffMap'
import { contentsPath, type Github } from './api'
import type { FileChange } from './changes'
import type { PrContext } from './env'

/** A journey to name in the comment: its title, the step to start at (1-based) and that step's file and lines. */
export interface JourneyPick { title: string; step: number; file: string; range: LineRange }

/** A journey as the ranking reads it: its title and its steps' files and lines as written (no editor relocates them). */
export interface JourneySteps { title: string; steps: StepPlace[] }

/** At most this many journey files are read (one API call each). */
export const MAX_JOURNEYS = 50
/** At most this many journeys in the comment. */
export const MAX_PICKS = 3

/** The base branch's journeys (files the journey format can't read are left out), in file name order. */
export async function baseJourneys(gh: Github, ctx: PrContext): Promise<JourneySteps[]> {
  const list = await gh.find(contentsPath(ctx.repo, ctx.journeysFolder, ctx.baseSha))
  if (!Array.isArray(list)) return []
  const names = list
    .filter((e) => e?.type === 'file' && /\.json$/.test(e.name))
    .map((e) => String(e.name))
    .sort()
    .slice(0, MAX_JOURNEYS)
  const read = (name: string) => gh.text(contentsPath(ctx.repo, `${ctx.journeysFolder}/${name}`, ctx.baseSha))
  const texts = await Promise.all(names.map(read))
  return names.flatMap((name, i) => {
    const text = texts[i]
    const parsed = text === undefined ? undefined : parseJourney(text, name.replace(/\.json$/, ''))
    return parsed?.ok ? [journeySteps(parsed.value)] : []
  })
}

/** A journey's title and its steps' places. */
export const journeySteps = (j: Journey): JourneySteps => ({
  title: j.title,
  steps: j.steps.map((s) => ({ file: s.file, start: s.range.start, end: s.range.end })),
})

/**
 * A journey is named only when its steps cover at least this share of ALL the pull request's changed lines (new files
 * included), or MIN_LINES of them: a journey that touches a few incidental lines of a bigger change (a route inserted
 * beside the one it walks, a config value next to a new feature) would point the reviewer away from what the change is
 * about.
 */
export const MIN_SHARE = 0.2
export const MIN_LINES = 50

const sum = (xs: Iterable<number>) => [...xs].reduce((a, b) => a + b, 0)
/** The changed lines of the base files. */
const baseTotal = (changes: FileChange[]) => sum(changes.map((change) => sum(change.weights.values())))

/**
 * Up to `max` journeys with steps on the changed lines, weighted by lines (every changed line counts, added ones on the
 * base line above them): the journeys whose steps cover the most changed lines first (a tie: the one named first), each
 * at its step covering the most of them; a journey covering fewer than MIN_SHARE of `total` (all the changed lines,
 * added files' too; default: the base files' alone) and fewer than MIN_LINES is not named.
 */
export function rankJourneys(
  journeys: JourneySteps[],
  changes: FileChange[],
  total = baseTotal(changes),
  max = MAX_PICKS,
): JourneyPick[] {
  const enough = Math.min(MIN_LINES, total * MIN_SHARE)
  return journeys
    .map((journey, order) => ({ journey, order, ...coverage(journey, changes) }))
    .filter((c) => c.lines > 0 && c.lines >= enough)
    .sort((a, b) => b.lines - a.lines || a.order - b.order)
    .slice(0, max)
    .map(({ journey, step }) => {
      const { file, start, end } = journey.steps[step]
      return { title: journey.title, step: step + 1, file, range: { start, end } }
    })
}

/** The changed lines and their weights, by file. */
function linesByFile(changes: FileChange[]): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>()
  for (const c of changes) out.set(c.file, [...(out.get(c.file) ?? []), ...c.weights])
  return out
}

/** How many changed lines a journey's steps cover (each line once), and its step covering the most (0-based). */
export function coverage(journey: JourneySteps, changes: FileChange[]): { lines: number; step: number } {
  const byFile = linesByFile(changes)
  /** Every changed line a step covers, across steps (a line two steps cover counts once): file:line -> weight. */
  const distinct = new Map<string, number>()
  let best = { step: 0, lines: 0 }
  for (const [step, place] of journey.steps.entries()) {
    let perStep = 0
    for (const [line, weight] of byFile.get(place.file) ?? []) {
      if (line < place.start || line > place.end) continue
      perStep += weight
      distinct.set(`${place.file}:${line}`, weight)
    }
    if (perStep > best.lines) best = { step, lines: perStep }
  }
  return { lines: sum(distinct.values()), step: best.step }
}
