// A pull request's tour (docs/pr-tours.md, "Where the tour comes from"): a journey of the change (journey format v2)
// plus `"pr": {host, repo, number, head}`, the pull request and the commit it was written for. Where such a tour is
// kept, how it is read and checked, and the few words and rules about it. No vscode here (unit-tested).
import { FORMAT_VERSION, readJourney } from './format/journeyModel'
import { SHARED_TOURS_DIR } from './ownFiles'
import { isCommitSha, shortSha, validLinkValue, validRepo } from './prLink'

/** The pull request a tour is of, and the head commit it was written for. */
export interface PrRef { host: string; repo: string; number: number; head: string }

export { SHARED_TOURS_DIR }

/** The .gitattributes line that marks shared tours generated: GitHub collapses them in Files changed and leaves them
 *  out of language stats. Sharing a tour and Add PR Tours to This Repo both add it. */
export const GENERATED_TOURS = `${SHARED_TOURS_DIR}/** linguist-generated=true`

/** `attrs` (a .gitattributes' text) with GENERATED_TOURS added on its own line; undefined when shared tours are marked
 *  generated already (any line of theirs with linguist-generated). */
export function withGeneratedTours(attrs: string): string | undefined {
  if (attrs.split('\n').some((l) => l.trim().startsWith(`${SHARED_TOURS_DIR}/`) && /linguist-generated/.test(l))) return undefined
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

/** How a tour stands against the head: N commits behind; its commit rewritten (a force-push: no count means
 *  anything); or `unknown` (behind, but how far can't be told: GitHub can't compare). The PR panel's and the PR
 *  comment's words for it are behindText's. */
export interface TourBehind { count: number; rewritten: boolean; unknown?: boolean }

/** "3 commits behind", "written before a force-push", "written for an earlier commit"; '' when current. */
export function behindText(b: TourBehind | undefined): string {
  if (!b) return ''
  if (b.rewritten) return 'written before a force-push'
  if (b.unknown) return 'written for an earlier commit'
  return b.count ? `${b.count} commit${b.count === 1 ? '' : 's'} behind` : ''
}

/** "Written with Claude for a1b2c3d": either part left out when unknown. */
const writtenLine = (sha: string, agent = '') => `Written${agent ? ` with ${agent}` : ''}${sha ? ` for ${sha}` : ''}`

/** The agent a tour was written with, in plain words: "Claude" for any Claude model (its code name means nothing to a
 *  reader), another agent's name as written, '' when unknown. */
export function agentOf(model: unknown): string {
  if (typeof model !== 'string' || !model.trim() || /^placeholder$/i.test(model)) return ''
  return /^(claude|sonnet|opus|haiku|fable)\b/i.test(model) ? 'Claude' : model.trim()
}

/** Whose a shared tour is: ONE rule for the PR comment (cli/pr-tour/tour.ts) and the panel (src/prs/tour/tourBar.ts).
 *  Who shared it, as the tour says (`pr.sharedBy`: written by the author's VS Code, their GitHub name when known, else
 *  their login), else the pull request's author: their GitHub name when known, else their login. Never who committed
 *  the file (a reformat would take the credit). Undefined when none of them is known. */
export function tourCredit(o: { sharedBy?: string; author?: string; authorName?: string }): string | undefined {
  const name = [o.sharedBy, o.authorName, o.author].map((n) => (n ? oneName(n) : '')).find(Boolean)
  return name || undefined
}

/** A name on one line, without `@` (named, never mentioned in the PR comment), at most 100 characters. */
const oneName = (n: string) => n.replace(/@/g, '').replace(/\s+/g, ' ').trim().slice(0, 100)

/** "Tour by Ann Lee": the credit's words, the same in the PR comment and the panel. */
export const tourBy = (name: string | undefined) => (name ? `Tour by ${name}` : 'Tour')

/** What a tour's byline says: where the tour is from, who shared it, the agent, its commit and how it stands. */
export interface TourBylineFacts {
  /** `copy`: the person's refreshed copy of the author's tour (theirs now: never "Tour by"). */
  source: 'check' | 'shared' | 'personal' | 'copy'
  /** Whose it is (a shared tour, or the tour a copy is of): tourCredit. */
  by?: string
  /** The model it was written with (agentOf names it). */
  model?: unknown
  /** The commit it was written for. */
  head?: string
  behind?: TourBehind
}

/** The tour's byline: whose it is, written with what, for which commit, and how it stands.
 *  Personal: "Written with Claude for a1b2c3d · 3 commits behind". Shared: "Tour by Ann · written with Claude · for
 *  a1b2c3d · written before a force-push". A copy: "Refreshed from Ann's tour · for a1b2c3d". */
export function tourByline(o: TourBylineFacts): string {
  const agent = agentOf(o.model)
  const sha = o.head ? shortSha(o.head) : ''
  const stand = behindText(o.behind)
  if (o.source === 'personal') return [writtenLine(sha, agent), stand].filter(Boolean).join(' · ')
  const parts = [
    o.source === 'copy' ? `Refreshed from ${o.by ? `${o.by}'s tour` : 'the author\'s tour'}` : tourBy(o.by),
    agent ? `written with ${agent}` : '',
    sha ? `for ${sha}` : '',
    stand,
  ]
  return parts.filter(Boolean).join(' · ')
}

/** Who may add a tour to the pull request. Its head branch must be in the clone's repository (a fork's branch is
 *  someone else's to push to). Then: the GitHub account VS Code is signed in with is the link's author (any case); not
 *  signed in, the person's git identity wrote a commit of the pull request (the push decides the rest). */
export function canShareTour(o: { login?: string; author?: string; sameRepo: boolean; committedHere?: boolean }): boolean {
  if (!o.sameRepo) return false
  if (o.login) return !!o.author && o.login.toLowerCase() === o.author.toLowerCase()
  return !!o.committedHere
}

/** How long writing a tour of `hi` steps takes, about ("about 3 min"; measured: 3 steps ~1 min, 10 steps ~2.5 min). */
export const writeEstimate = (hi: number) => `about ${Math.max(1, Math.ceil(0.5 + hi * 0.2))} min`

/** Who shared a tour (`pr.sharedBy`: written when it is added to the pull request), if it says, as tourCredit reads
 *  it. The panel and the comment both read it here. */
export function sharedByOf(tour: unknown): string | undefined {
  const by = ((tour as { pr?: { sharedBy?: unknown } } | null)?.pr)?.sharedBy
  return typeof by === 'string' ? oneName(by) || undefined : undefined
}

/** The tour as it is shared or saved: `pr` set to `ref` (any `pr` it had replaced; who shared it kept). */
export function withPr(tour: Record<string, unknown>, ref: PrRef): Record<string, unknown> {
  const sharedBy = sharedByOf(tour)
  return { ...tour, pr: { ...ref, ...(sharedBy ? { sharedBy } : {}) } }
}
