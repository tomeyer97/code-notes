// The pull request's shared tour, as the extension looks it up (docs/pr-tours.md, Decision 4): the understanding check
// file's `journey` first, then `.code-notes/tours/<branch-slug>.json`, both read at the head commit through the
// contents API (nothing is checked out). How many steps, whose it is (the `sharedBy` the author's VS Code wrote into its
// `pr`, else the pull request's author: never whoever last committed the file, a reformat would take the credit), and
// how far behind the head it was when this ran (in words; commits that change only Code Journeys' own files, such as
// the one that shared the tour, don't count).
// A tour file that is there but can't be read, or is in a newer format, is said so: it is not "no tour".
import { VERSIONS } from '../../src/core/format/versions'
import { own } from '../understanding/changeFiles'
import { isCommitOrShortSha } from '../../src/core/prLink'
import { fileFor, slugOf } from '../understanding/checkFile'
import { contentsPath, type Github } from './api'
import type { PrContext } from './env'

/** Where a branch's shared tour is committed when the branch has no check file. */
export const tourFileFor = (branch: string): string => `.code-notes/tours/${slugOf(branch)}.json`

export interface SharedTour {
  steps: number
  /** Whose tour it is: the name it was shared under, else the pull request author's login. */
  by?: string
  /** The commit it was written for, when it says. */
  commit?: string
  /** How far behind the head: code commits since `commit`; `rewritten` (a force-push dropped it); `unknown` (GitHub
   *  can't compare). Undefined: current (or no commit to compare). */
  behind?: number | 'rewritten' | 'unknown'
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

  /** The check file's journey, written for its head; undefined when it has none (or can't be read: the tour file then). */
  const inCheckFile = async (): Promise<Located | undefined> => {
    const file = fileFor(ctx.headRef)
    const check = await read(file)
    const tour = check.ok ? tourIn(check.value?.journey, file, check.value?.head) : undefined
    return tour && { tour, file }
  }

  /** The branch's tour file; one that is there but holds no tour is unreadable. */
  const inTourFile = async (): Promise<Located | undefined> => {
    const file = tourFileFor(ctx.headRef)
    const t = await read(file)
    if (t.ok) return { tour: tourIn(t.value, file) ?? { problem: 'unreadable', file }, file }
    if (t.missing) return undefined
    return { tour: { problem: 'unreadable', file, line: t.line }, file }
  }

  const found = (await inCheckFile()) ?? (await inTourFile())
  if (!found || isProblem(found.tour)) return found?.tour
  const by = found.tour.by ?? (ctx.author || undefined)
  const behind = await behindBy(gh, ctx, found.tour.commit)
  return { ...found.tour, ...(by ? { by } : {}), ...(behind === undefined ? {} : { behind }) }
}

/** A tour found, and the file it is in. */
type Located = { tour: FoundTour; file: string }

/** A tour object's steps, commit (`fallback`: the check file's head, which its tour was written with) and sharer. */
function tourIn(tour: any, file: string, fallback?: unknown): FoundTour | undefined {
  const version = tour?.version
  if (typeof version === 'number' && version > VERSIONS.journey) return { problem: 'newer', file, version }
  if (!Array.isArray(tour?.steps) || !tour.steps.length) return undefined
  const commit = [tour.commit, fallback].find((c) => typeof c === 'string' && isCommitOrShortSha(c))
  const by = sharedBy(tour.pr?.sharedBy)
  return { steps: tour.steps.length, ...(commit ? { commit } : {}), ...(by ? { by } : {}) }
}

/** The `pr.sharedBy` name on one line, without `@` (named, never mentioned); undefined when it is not a usable string. */
export function sharedBy(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const name = v.replace(/@/g, '').replace(/\s+/g, ' ').trim()
  return name ? name : undefined
}

/** At most this many commits are looked at one by one; a tour further behind counts every commit. */
export const MAX_COMMITS_READ = 20

/** How far the head is past `commit` (SharedTour.behind); undefined when it is the head or nothing but own files moved. */
async function behindBy(gh: Github, ctx: PrContext, commit: string | undefined): Promise<SharedTour['behind']> {
  if (!commit || ctx.head.startsWith(commit)) return undefined
  const cmp = await gh.find(`/repos/${ctx.repo}/compare/${commit}...${ctx.head}`)
  if (!cmp) return 'unknown'
  if (cmp.status === 'diverged' || cmp.status === 'behind') return 'rewritten'
  const ahead = cmp.ahead_by
  if (typeof ahead !== 'number' || ahead < 1) return undefined
  // The whole range changes only own files (the compare lists at most 300): nothing a tour walks moved.
  if (Array.isArray(cmp.files) && cmp.files.length < 300 && cmp.files.every((f: any) => own(String(f?.filename)))) return undefined
  const commits: any[] = Array.isArray(cmp.commits) ? cmp.commits : []
  if (commits.length !== ahead || ahead > MAX_COMMITS_READ) return ahead
  let n = 0
  for (const c of commits) {
    const files = (await gh.find(`/repos/${ctx.repo}/commits/${c?.sha}`))?.files
    if (!Array.isArray(files) || !files.length || files.some((f: any) => !own(String(f?.filename)))) n++
  }
  return n || undefined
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
    const named = /line (\d+)/.exec(msg)
    const pos = /position (\d+)/.exec(msg)
    const line = named ? Number(named[1]) : pos ? text.slice(0, Number(pos[1])).split('\n').length : undefined
    return { ok: false, missing: false, ...(line ? { line } : {}) }
  }
}
