// The pull request's shared tour, as the extension looks it up (docs/pr-tours.md, Decision 4): the understanding check
// file's `journey` first, then `.code-notes/tours/<branch-slug>.json`, both read at the head commit through the
// contents API (nothing is checked out). How many steps, the commit it was written for, how far behind the head.
import { fileFor, slugOf } from '../understanding/checkFile'
import { contentsPath, type Github } from './api'
import type { PrContext } from './env'

/** Where a branch's shared tour is committed when the branch has no check file. */
export const tourFileFor = (branch: string): string => `.code-notes/tours/${slugOf(branch)}.json`

export interface SharedTour {
  steps: number
  /** The commit it was written for, when it says. */
  commit?: string
  /** Commits on the head since `commit`; null: an older head that can't be counted (a force push dropped it). */
  behind?: number | null
}

const COMMIT = /^[0-9a-f]{7,64}$/

/** The shared tour at the head commit, or undefined when the pull request has none. */
export async function sharedTour(gh: Github, ctx: PrContext): Promise<SharedTour | undefined> {
  const read = async (file: string) => parse(await gh.text(contentsPath(ctx.repo, file, ctx.head)))
  const check = await read(fileFor(ctx.headRef))
  const found = tourIn(check?.journey, check?.head) ?? tourIn(await read(tourFileFor(ctx.headRef)))
  if (!found) return undefined
  const behind = await behindBy(gh, ctx, found.commit)
  return behind === undefined ? found : { ...found, behind }
}

/** A tour object's steps and commit (`fallback`: the check file's head, which its tour was written with). */
function tourIn(tour: any, fallback?: unknown): SharedTour | undefined {
  if (!Array.isArray(tour?.steps) || !tour.steps.length) return undefined
  const commit = [tour.commit, fallback].find((c) => typeof c === 'string' && COMMIT.test(c))
  return { steps: tour.steps.length, ...(commit ? { commit } : {}) }
}

/** How many commits the head is past `commit`: undefined when it is the head (or unknown), null when uncountable. */
async function behindBy(gh: Github, ctx: PrContext, commit: string | undefined): Promise<number | null | undefined> {
  if (!commit || ctx.head.startsWith(commit)) return undefined
  const cmp = await gh.find(`/repos/${ctx.repo}/compare/${commit}...${ctx.head}`)
  return typeof cmp?.ahead_by === 'number' && cmp.ahead_by > 0 ? cmp.ahead_by : null
}

/** A JSON file's value; a file that isn't JSON is no tour. */
function parse(text: string | undefined): any {
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch {
    // A broken file (a conflict left in it): the pull request has no usable tour.
    return undefined
  }
}
