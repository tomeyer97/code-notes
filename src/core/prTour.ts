// A pull request's tour as a file (docs/pr-tours.md, "Where the tour comes from"): a journey of the change (journey
// format v2) plus `"pr": {host, repo, number, head}`, the pull request and the commit it was written for. Where such a
// file is kept, the .gitattributes line that marks shared ones generated, how one is read and checked, and how it is
// written with its `pr`. Whose it is: tourCredit.ts; its byline: tourByline.ts. No vscode here (unit-tested).
import { FORMAT_VERSION, readJourney } from './format/journeyModel'
import { SHARED_TOURS_DIR } from './ownFiles'
import { isCommitSha, validLinkValue, validRepo } from './prLink'
import { sharedByField } from './tourCredit'

/** The pull request a tour is of, and the head commit it was written for. */
export interface PrRef { host: string; repo: string; number: number; head: string }

export { SHARED_TOURS_DIR }

/** The .gitattributes line that marks shared tours generated: GitHub collapses them in Files changed and leaves them
 *  out of language stats. Sharing a tour and Add PR Tours to This Repo both add it. */
export const GENERATED_TOURS = `${SHARED_TOURS_DIR}/** linguist-generated=true`

/** What GENERATED_TOURS does, as the messages say it. */
export const COLLAPSED = 'collapsed on GitHub'

/** `attrs` (a .gitattributes' text, '' when there is none) marks shared tours generated: a line of theirs with
 *  linguist-generated. */
export const toursMarked = (attrs: string): boolean =>
  attrs.split('\n').some((l) => l.trim().startsWith(`${SHARED_TOURS_DIR}/`) && /linguist-generated/.test(l))

/** `attrs` with GENERATED_TOURS added on its own line; undefined when shared tours are marked generated already. */
export function withGeneratedTours(attrs: string): string | undefined {
  if (toursMarked(attrs)) return undefined
  return `${attrs}${attrs && !attrs.endsWith('\n') ? '\n' : ''}${GENERATED_TOURS}\n`
}
/** Personal tours, inside the notes folder (never committed: the folder has its own .gitignore). */
export const PERSONAL_TOURS_DIR = 'pr-tours'

/** The shared tour of the branch whose slug is `slug`, relative to the repository. */
export const sharedTourPath = (slug: string) => `${SHARED_TOURS_DIR}/${slug}.json`

/** The personal tour of a pull request, relative to the repository: keyed by host + repository + number. A host's
 *  port (`:8443`) is written `_8443`: a colon is no file name on Windows. */
export function personalTourPath(notesFolder: string, ref: Pick<PrRef, 'host' | 'repo' | 'number'>): string {
  return `${notesFolder}/${PERSONAL_TOURS_DIR}/${ref.host.replace(/:/g, '_')}/${ref.repo}/${ref.number}.json`
}

/** A tour's `pr` field read and checked, or why it can't be used. */
export function readPrRef(v: unknown): PrRef | string {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return '"pr" must be { "host", "repo", "number", "head" }'
  const p = v as Record<string, unknown>
  if (typeof p.host !== 'string' || !validLinkValue('host', p.host)) return '"pr.host" must be a host name (github.com)'
  if (typeof p.repo !== 'string' || !validRepo(p.repo)) return '"pr.repo" must be owner/name'
  if (!Number.isInteger(p.number) || (p.number as number) < 1) return '"pr.number" must be the pull request\'s number'
  if (typeof p.head !== 'string' || !isCommitSha(p.head)) return '"pr.head" must be a full commit sha'
  return { host: p.host, repo: p.repo, number: p.number as number, head: p.head }
}

export type PrTourRead = { ok: true; tour: Record<string, unknown>; pr: PrRef } | ({ ok: false } & TourProblem)

/**
 * A pull request's tour file checked like a check's tour (the journey reader leaves no step out, at least one step)
 * plus its `pr` field.
 */
export function readPrTour(v: unknown): PrTourRead {
  const problem = tourProblem(v)
  if (problem) return { ok: false, ...problem }
  const pr = readPrRef((v as Record<string, unknown>).pr)
  return typeof pr === 'string' ? { ok: false, kind: 'broken', why: pr } : { ok: true, tour: v as Record<string, unknown>, pr }
}

/** What a tour in a later format needs, as the PR page, the sidebar and the PR comment say it. */
export const NEEDS_NEWER = 'needs a newer Code Journeys'

/** Why a tour can't be walked, and of which kind: `newer` (a later format, `version`: a newer Code Journeys reads it),
 *  `broken`. */
export interface TourProblem { kind: 'newer' | 'broken'; why: string; version?: number }

/** Why `v` is no tour to walk (a journey the reader refuses, steps it leaves out, no steps), else undefined. */
export function tourProblem(v: unknown): TourProblem | undefined {
  const read = readJourney(v, 'tour')
  if (!read.ok) {
    const version = (v as { version?: unknown } | null)?.version
    const newer = typeof version === 'number' && version > FORMAT_VERSION
    return newer ? { kind: 'newer', why: read.why, version } : { kind: 'broken', why: read.why }
  }
  if (read.value.stepsLeftOut.length) return { kind: 'broken', why: read.value.stepsLeftOut[0] }
  return read.value.journey.steps.length ? undefined : { kind: 'broken', why: 'the tour has no steps' }
}

/** tourProblem's words only. */
export const journeyProblem = (v: unknown): string | undefined => tourProblem(v)?.why

/** The tour as it is shared or saved: `pr` set to `ref` (any `pr` it had replaced), with who shared it: `sharedBy`
 *  (sharing it now) over the one it had. */
export function withPr(tour: Record<string, unknown>, ref: PrRef, sharedBy?: string): Record<string, unknown> {
  return { ...tour, pr: { ...ref, ...sharedByField(tour, sharedBy) } }
}
