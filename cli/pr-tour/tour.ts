// The pull request's shared tour, as the extension looks it up (docs/pr-tours.md, Decision 4): the understanding check
// file's `journey` first, then `.code-notes/tours/<branch-slug>.json`, both read at the head commit through the
// contents API (nothing is checked out). How many steps, who committed it, the commit it was written for, how far
// behind the head (commits that change only Code Notes' own files, such as the one that added the tour, don't count).
// A tour file that is there but can't be read, or is in a newer format, is said so: it is not "no tour".
import { VERSIONS } from '../../src/core/format/versions'
import { own } from '../understanding/changeFiles'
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
  /** Commits on the head since `commit`; null: an older head that can't be counted (a force push dropped it). */
  behind?: number | null
}

/** A tour file that is there but not usable: unreadable (where, when known), or a newer format than this release's. */
export type TourProblem =
  | { problem: 'unreadable'; file: string; line?: number }
  | { problem: 'newer'; file: string; version: number }

export type FoundTour = SharedTour | TourProblem
export const isProblem = (t: FoundTour | undefined): t is TourProblem => !!t && 'problem' in t

const COMMIT = /^[0-9a-f]{7,64}$/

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
  const [by, behind] = await Promise.all([committer(gh, ctx, file), behindBy(gh, ctx, found.commit)])
  return { ...found, ...(by ? { by } : {}), ...(behind === undefined ? {} : { behind }) }
}

/** A tour object's steps and commit (`fallback`: the check file's head, which its tour was written with). */
function tourIn(tour: any, file: string, fallback?: unknown): FoundTour | undefined {
  if (typeof tour?.version === 'number' && tour.version > VERSIONS.journey) return { problem: 'newer', file, version: tour.version }
  if (!Array.isArray(tour?.steps) || !tour.steps.length) return undefined
  const commit = [tour.commit, fallback].find((c) => typeof c === 'string' && COMMIT.test(c))
  return { steps: tour.steps.length, ...(commit ? { commit } : {}) }
}

/** The GitHub login of the last commit on the head that touched `file` (undefined: GitHub doesn't know one). */
async function committer(gh: Github, ctx: PrContext, file: string): Promise<string | undefined> {
  const list = await gh.find(`/repos/${ctx.repo}/commits?sha=${ctx.head}&path=${encodeURIComponent(file)}&per_page=1`)
  const login = Array.isArray(list) ? list[0]?.author?.login : undefined
  return typeof login === 'string' && login ? login : undefined
}

/** At most this many commits are looked at one by one; a tour further behind counts every commit. */
export const MAX_COMMITS_READ = 20

/**
 * How many commits the head is past `commit` that change more than Code Notes' own files (the tour, the check file):
 * undefined when none do (or it is the head, or unknown), null when uncountable (a force push dropped `commit`).
 */
async function behindBy(gh: Github, ctx: PrContext, commit: string | undefined): Promise<number | null | undefined> {
  if (!commit || ctx.head.startsWith(commit)) return undefined
  const cmp = await gh.find(`/repos/${ctx.repo}/compare/${commit}...${ctx.head}`)
  const ahead = cmp?.ahead_by
  if (typeof ahead !== 'number' || ahead < 1) return null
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
    const at = /line (\d+)/.exec(msg) ? Number(/line (\d+)/.exec(msg)![1]) : undefined
    const pos = /position (\d+)/.exec(msg)
    const line = at ?? (pos ? text.slice(0, Number(pos[1])).split('\n').length : undefined)
    return { ok: false, missing: false, ...(line ? { line } : {}) }
  }
}
