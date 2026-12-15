// The pull request's shared tour, looked up as the extension looks it up (src/core/prTourLookup.ts: the understanding
// check file's `journey` first, then `.code-notes/tours/<branch-slug>.json`, checked by the same rules), both read at
// the head commit through the contents API (nothing is checked out). How many steps, whose it is (src/core/tourCredit.ts:
// the panel's rule), and how far behind the head it was when this ran (commits that change only Code
// Journeys' own files, such as the one that shared the tour, don't count).
// A tour file that is there but can't be walked is said so: it is not "no tour". Another pull request's tour is.
import { profileName } from '../../src/core/githubJson'
import { isOwnFile, movesTour } from '../../src/core/ownFiles'
import type { TourBehind } from '../../src/core/tourByline'
import { tourCredit } from '../../src/core/tourCredit'
import { branchTours, stepCount, writtenFor, type PassedOver } from '../../src/core/prTourLookup'
import { contentsPath, type Github } from './api'
import type { PrContext } from './env'

/** The tour as the comment says it. */
export interface SharedTour {
  steps: number
  /** Whose tour it is (tourCredit). */
  by?: string
  /** How far behind the head; undefined: current (or no commit to compare). */
  behind?: TourBehind
}

/** A tour found, or why the file where one is can't be used. */
export type FoundTour = SharedTour | PassedOver
export const isProblem = (t: FoundTour | undefined): t is PassedOver => !!t && 'why' in t

/** The shared tour at the head commit, why its file can't be used, or undefined when the pull request has none. */
export async function sharedTour(gh: Github, ctx: PrContext): Promise<FoundTour | undefined> {
  const read = (file: string) => gh.text(contentsPath(ctx.repo, file, ctx.head))
  const tours = await branchTours(read, ctx.headRef, { repo: ctx.repo, number: ctx.pr })
  const found = tours.all[0]
  if (!found) return tours.passedOver.find((p) => p.kind !== 'other')
  const by = await tourCredit(found, ctx.author, (login) => nameOf(gh, login))
  const behind = await behindBy(gh, ctx, writtenFor(found))
  return { steps: stepCount(found), ...(by ? { by } : {}), ...(behind ? { behind } : {}) }
}

/** A login's GitHub name (src/core/githubJson.ts profileName, the extension's rule too), when it has one; a failed
 *  call is no name, never a failed job. */
export async function nameOf(gh: Github, login: string): Promise<string | undefined> {
  if (!login) return undefined
  try {
    return profileName(await gh.find(`/users/${encodeURIComponent(login)}`))
  } catch {
    return undefined
  }
}

/** At most this many commits are looked at one by one; a tour further behind counts every commit. */
export const MAX_COMMITS_READ = 20
/** The compare API lists at most this many files: a list this long may leave some out. */
const COMPARE_FILES_CAP = 300

const commitsBehind = (count: number): TourBehind => ({ count, rewritten: false })
const filenames = (files: any[]): string[] => files.map((f) => String(f?.filename))

/** How far the head is past `commit` (SharedTour.behind), counted as the panel counts it (src/core/ownFiles.ts
 *  movesTour: commits that change only Code Journeys' own files don't count); undefined when it is the head or
 *  nothing but own files moved. */
async function behindBy(gh: Github, ctx: PrContext, commit: string | undefined): Promise<TourBehind | undefined> {
  if (!commit || ctx.head.startsWith(commit)) return undefined
  const cmp = await gh.find(`/repos/${ctx.repo}/compare/${commit}...${ctx.head}`)
  if (!cmp) return { count: 0, rewritten: false, unknown: true }
  if (cmp.status === 'diverged' || cmp.status === 'behind') return { count: 0, rewritten: true }
  const ahead = cmp.ahead_by
  if (typeof ahead !== 'number' || ahead < 1) return undefined
  // The whole range (its file list complete) changes only own files: nothing a tour walks moved.
  const files = Array.isArray(cmp.files) && cmp.files.length < COMPARE_FILES_CAP ? filenames(cmp.files) : undefined
  if (files?.every(isOwnFile)) return undefined
  const commits: any[] = Array.isArray(cmp.commits) ? cmp.commits : []
  if (commits.length !== ahead || ahead > MAX_COMMITS_READ) return commitsBehind(ahead)
  let n = 0
  for (const c of commits) {
    const changed = (await gh.find(`/repos/${ctx.repo}/commits/${c?.sha}`))?.files
    if (!Array.isArray(changed) || movesTour(filenames(changed))) n++
  }
  return n ? commitsBehind(n) : undefined
}
