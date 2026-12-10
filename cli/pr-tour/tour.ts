// The pull request's shared tour, as the extension looks it up (docs/pr-tours.md, Decision 4): the understanding check
// file's `journey` first, then `.code-notes/tours/<branch-slug>.json`, both read at the head commit through the
// contents API (nothing is checked out). How many steps, who committed it, the commit it was written for. Not how far
// behind the head it is: the workflow runs when the tour changes, not on every push, so a count would go stale (VS
// Code shows the tour's freshness when it opens).
// A tour file that is there but can't be read, or is in a newer format, is said so: it is not "no tour".
import { VERSIONS } from '../../src/core/format/versions'
import { isCommitOrShortSha } from '../../src/core/prLink'
import { fileFor, slugOf } from '../understanding/checkFile'
import { contentsPath, type Github } from './api'
import type { PrContext } from './env'

/** Where a branch's shared tour is committed when the branch has no check file. */
export const tourFileFor = (branch: string): string => `.code-notes/tours/${slugOf(branch)}.json`

export interface SharedTour {
  steps: number
  /** The login of whoever last committed the tour's file, when GitHub knows it. */
  by?: string
  /** The commit it was written for, when it says. */
  commit?: string
}

/** A tour file that is there but not usable: unreadable (where, when known), or a newer format than this release's. */
export type TourProblem =
  | { problem: 'unreadable'; file: string; line?: number }
  | { problem: 'newer'; file: string; version: number }

export type FoundTour = SharedTour | TourProblem
export const isProblem = (t: FoundTour | undefined): t is TourProblem => !!t && 'problem' in t

/** The shared tour at the head commit, why its file can't be used, or undefined when the pull request has none. */
export async function sharedTour(gh: Github, ctx: PrContext): Promise<FoundTour | undefined> {
  const read = async (file: string) => readJson(await gh.text(contentsPath(ctx.repo, file, ctx.head)))
  const checkFile = fileFor(ctx.headRef)
  const check = await read(checkFile)
  let file = checkFile
  let found = check.ok ? tourIn(check.value?.journey, file, check.value?.head) : undefined
  if (!found) {
    file = tourFileFor(ctx.headRef)
    const t = await read(file)
    found = t.ok ? tourIn(t.value, file) ?? { problem: 'unreadable', file } : t.missing ? undefined : { problem: 'unreadable', file, line: t.line }
  }
  if (!found || isProblem(found)) return found
  const by = await committer(gh, ctx, file)
  return { ...found, ...(by ? { by } : {}) }
}

/** A tour object's steps and commit (`fallback`: the check file's head, which its tour was written with). */
function tourIn(tour: any, file: string, fallback?: unknown): FoundTour | undefined {
  if (typeof tour?.version === 'number' && tour.version > VERSIONS.journey) return { problem: 'newer', file, version: tour.version }
  if (!Array.isArray(tour?.steps) || !tour.steps.length) return undefined
  const commit = [tour.commit, fallback].find((c) => typeof c === 'string' && isCommitOrShortSha(c))
  return { steps: tour.steps.length, ...(commit ? { commit } : {}) }
}

/** The GitHub login of the last commit on the head that touched `file` (undefined: GitHub doesn't know one). */
async function committer(gh: Github, ctx: PrContext, file: string): Promise<string | undefined> {
  const list = await gh.find(`/repos/${ctx.repo}/commits?sha=${ctx.head}&path=${encodeURIComponent(file)}&per_page=1`)
  const login = Array.isArray(list) ? list[0]?.author?.login : undefined
  return typeof login === 'string' && login ? login : undefined
}

type Json = { ok: true; value: any } | { ok: false; missing: boolean; line?: number }

/** A JSON file's value; not there; or not JSON (a conflict left in it), with the line JSON.parse stopped at. */
export function readJson(text: string | undefined): Json {
  if (text === undefined) return { ok: false, missing: true }
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (e) {
    // Node 22 names the line; older ones the position.
    const msg = (e as Error).message
    const at = /line (\d+)/.exec(msg) ? Number(/line (\d+)/.exec(msg)![1]) : undefined
    const pos = /position (\d+)/.exec(msg)
    const line = at ?? (pos ? text.slice(0, Number(pos[1])).split('\n').length : undefined)
    return { ok: false, missing: false, ...(line ? { line } : {}) }
  }
}
