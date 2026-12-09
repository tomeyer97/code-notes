// The repository's journeys that walk the changed code: the base branch's journeys folder (read through the contents
// API), the ones with a step on a changed line, ranked by the "See also" rule (src/core/list/seeAlso.ts).
import { parseJourney, type Journey } from '../../src/core/format/journeyModel'
import type { ListItem } from '../../src/core/list/journeyList'
import { overlaps } from '../../src/core/list/place'
import { seeAlso } from '../../src/core/list/seeAlso'
import { contentsPath, type Github } from './api'
import type { FileChange } from './changes'
import type { PrContext } from './env'

/** A journey to name in the comment: its title and the step to start at (1-based). */
export interface JourneyPick { title: string; step: number }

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
 * Up to `max` journeys with a step on a changed line. Each round, every changed span asks seeAlso which journey shows
 * it best; the journey best for the most spans is next (a tie: the one named first, in diff order), at the step seeAlso
 * chose for its first span. Then it leaves the race and the rest are asked again.
 */
export function rankJourneys(items: ListItem[], changes: FileChange[], max = MAX_PICKS): JourneyPick[] {
  let left = items.filter((it) => onChanges(it, changes))
  const picks: JourneyPick[] = []
  while (picks.length < max && left.length) {
    const votes = new Map<string, { n: number; step: number }>()
    for (const c of changes) {
      for (const span of c.spans) {
        const best = seeAlso(left, [c.file], span)
        const it = best && left.find((x) => x.key === best.key)
        if (!best || !it?.ranges || !overlaps(it.ranges[best.step - 1], span)) continue
        const v = votes.get(best.key)
        if (v) v.n++
        else votes.set(best.key, { n: 1, step: best.step })
      }
    }
    // Never empty (a journey left has a step on some span, and seeAlso puts a step on the lines first): a guard.
    if (!votes.size) break
    const [key, top] = [...votes].reduce((a, b) => (b[1].n > a[1].n ? b : a))
    picks.push({ title: left.find((x) => x.key === key)!.title, step: top.step })
    left = left.filter((x) => x.key !== key)
  }
  return picks
}

/** A step of the journey sits on a changed line. */
function onChanges(it: ListItem, changes: FileChange[]): boolean {
  return it.files.some((f, i) => {
    const r = it.ranges?.[i]
    return !!r && changes.some((c) => c.file === f && c.spans.some((s) => overlaps(r, s)))
  })
}
