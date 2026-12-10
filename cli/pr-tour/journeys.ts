// The repository's journeys that walk the changed code: the base branch's journeys folder (read through the contents
// API), the ones whose steps cover enough of the changed lines, ranked by how many they cover.
import { parseJourney, type Journey } from '../../src/core/format/journeyModel'
import type { ListItem } from '../../src/core/list/journeyList'
import type { Span } from '../../src/core/list/place'
import { contentsPath, type Github } from './api'
import type { FileChange } from './changes'
import type { PrContext } from './env'

/** A journey to name in the comment: its title, the step to start at (1-based) and that step's file and lines. */
export interface JourneyPick { title: string; step: number; file: string; range: Span }

/** At most this many journey files are read (one API call each). */
export const MAX_JOURNEYS = 50
/** At most this many journeys in the comment. */
export const MAX_PICKS = 3

/** The base branch's journeys (files the journey format can't read are left out), in file name order. */
export async function baseJourneys(gh: Github, ctx: PrContext): Promise<ListItem[]> {
  const list = await gh.find(contentsPath(ctx.repo, ctx.journeysFolder, ctx.baseSha))
  if (!Array.isArray(list)) return []
  const files = list.filter((e) => e?.type === 'file' && /\.json$/.test(e.name)).map((e) => String(e.name)).sort().slice(0, MAX_JOURNEYS)
  const texts = await Promise.all(files.map((n) => gh.text(contentsPath(ctx.repo, `${ctx.journeysFolder}/${n}`, ctx.baseSha))))
  return files.flatMap((name, i) => {
    const parsed = texts[i] === undefined ? undefined : parseJourney(texts[i]!, name.replace(/\.json$/, ''))
    return parsed?.ok ? [journeyItem(name, parsed.value)] : []
  })
}

/** A journey as the list ranks it: its steps' files and lines as written (no editor to relocate them here). */
export function journeyItem(key: string, j: Journey): ListItem {
  return {
    key, kind: 'journey', title: j.title, question: j.question, summary: j.summary,
    files: j.steps.map((s) => s.file), stepTitles: j.steps.map((s) => s.title), ranges: j.steps.map((s) => s.range),
    steps: j.steps.length, stale: 0, isNew: false, resume: 0,
  }
}

/**
 * A journey is named only when its steps cover at least this share of the pull request's changed lines (or MIN_LINES
 * of them): a journey that touches a few incidental lines of a bigger change (a config value next to a new feature)
 * would point the reviewer away from what the change is about.
 */
export const MIN_SHARE = 0.1
export const MIN_LINES = 50

/**
 * Up to `max` journeys with steps on the changed lines, weighted by lines (every changed line counts, added ones on the
 * base line above them): the journeys whose steps cover the most changed lines first (a tie: the one named first), each
 * at its step covering the most of them; a journey covering fewer than MIN_SHARE of all changed lines (and fewer than
 * MIN_LINES) is not named.
 */
export function rankJourneys(items: ListItem[], changes: FileChange[], max = MAX_PICKS): JourneyPick[] {
  const total = changes.reduce((n, c) => n + [...c.weights.values()].reduce((a, b) => a + b, 0), 0)
  const enough = Math.min(MIN_LINES, total * MIN_SHARE)
  return items
    .map((it, i) => ({ it, i, ...coverage(it, changes) }))
    .filter((c) => c.n > 0 && c.n >= enough)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, max)
    .map(({ it, step }) => ({ title: it.title, step: step + 1, file: it.files[step], range: it.ranges![step] }))
}

/** How many changed lines a journey's steps cover (each line once), and its step covering the most (0-based). */
export function coverage(it: ListItem, changes: FileChange[]): { n: number; step: number } {
  const lines = new Map<string, number>()
  let step = 0, stepBest = 0
  it.files.forEach((f, i) => {
    const r = it.ranges?.[i]
    if (!r) return
    let here = 0
    for (const c of changes) {
      if (c.file !== f) continue
      for (const [line, w] of c.weights) {
        if (line < r.start || line > r.end) continue
        here += w
        lines.set(`${f}:${line}`, w)
      }
    }
    if (here > stepBest) [step, stepBest] = [i, here]
  })
  return { n: [...lines.values()].reduce((a, b) => a + b, 0), step }
}
