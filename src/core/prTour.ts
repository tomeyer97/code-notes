// A pull request's tour (docs/pr-tours.md, "Where the tour comes from"): a journey of the change (journey format v2)
// plus `"pr": {host, repo, number, head}`, the pull request and the commit it was written for. Where such a tour is
// kept, how it is read and checked, and the few words and rules about it. No vscode here (unit-tested).
import { readJourney } from './format/journeyModel'
import { validRepo } from './prLink'

/** The pull request a tour is of, and the head commit it was written for. */
export interface PrRef { host: string; repo: string; number: number; head: string }

/** Shared tours, committed on the pull request's branch: `<this>/<branch-slug>.json` (docs/journey-format.md). */
export const SHARED_TOURS_DIR = '.code-notes/tours'
/** Personal tours, inside the notes folder (never committed: the folder has its own .gitignore). */
export const PERSONAL_TOURS_DIR = 'pr-tours'

/** The shared tour of the branch whose slug is `slug`, relative to the repository. */
export const sharedTourPath = (slug: string) => `${SHARED_TOURS_DIR}/${slug}.json`

/** The personal tour of a pull request, relative to the repository: keyed by host + repository + number. A host's
 *  port (`:8443`) is written `_8443`: a colon is no file name on Windows. */
export function personalTourPath(notesFolder: string, ref: Pick<PrRef, 'host' | 'repo' | 'number'>): string {
  return `${notesFolder}/${PERSONAL_TOURS_DIR}/${ref.host.replace(/:/g, '_')}/${ref.repo}/${ref.number}.json`
}

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const HOST = /^[a-z0-9](?:[a-z0-9.-]{0,252})(?::[0-9]{1,5})?$/

/** A tour's `pr` field read and checked, or why it can't be used. */
export function readPrRef(v: unknown): PrRef | string {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return '"pr" must be { "host", "repo", "number", "head" }'
  const p = v as Record<string, unknown>
  if (typeof p.host !== 'string' || !HOST.test(p.host)) return '"pr.host" must be a host name (github.com)'
  if (typeof p.repo !== 'string' || !validRepo(p.repo)) return '"pr.repo" must be owner/name'
  if (!Number.isInteger(p.number) || (p.number as number) < 1) return '"pr.number" must be the pull request\'s number'
  if (typeof p.head !== 'string' || !SHA.test(p.head)) return '"pr.head" must be a full commit sha'
  return { host: p.host, repo: p.repo, number: p.number as number, head: p.head }
}

export type PrTourRead = { ok: true; tour: Record<string, unknown>; pr: PrRef } | { ok: false; why: string }

/**
 * A pull request's tour file checked like a check's tour (the journey reader leaves no step out, at least one step)
 * plus its `pr` field.
 */
export function readPrTour(v: unknown): PrTourRead {
  const problem = journeyProblem(v)
  if (problem) return { ok: false, why: problem }
  const pr = readPrRef((v as Record<string, unknown>).pr)
  return typeof pr === 'string' ? { ok: false, why: pr } : { ok: true, tour: v as Record<string, unknown>, pr }
}

/** Why `v` is no tour to walk (a journey the reader refuses, steps it leaves out, no steps), else undefined. */
export function journeyProblem(v: unknown): string | undefined {
  const read = readJourney(v, 'tour')
  if (!read.ok) return read.why
  if (read.value.stepsLeftOut.length) return read.value.stepsLeftOut[0]
  return read.value.journey.steps.length ? undefined : 'the tour has no steps'
}

/** "Written for a1b2c3d · 3 commits behind": the bar over a personal tour of an older head. */
export function behindLine(head: string, behind: number): string {
  return `Written for ${head.slice(0, 7)} · ${behind} commit${behind === 1 ? '' : 's'} behind`
}

/** Who may add a tour to the pull request: the signed-in GitHub account is the link's author, and the head branch is
 *  in the clone's repository (a fork's branch is someone else's to push to). Logins compare in any case. */
export function canShareTour(o: { login?: string; author?: string; sameRepo: boolean }): boolean {
  return !!o.login && !!o.author && o.login.toLowerCase() === o.author.toLowerCase() && o.sameRepo
}

/** The tour as it is shared or saved: `pr` set to `ref` (any `pr` it had replaced). */
export const withPr = (tour: Record<string, unknown>, ref: PrRef): Record<string, unknown> => ({ ...tour, pr: { ...ref } })
