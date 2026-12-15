// Where a pull request's tour comes from (docs/pr-tours.md, "Where the tour comes from"): the part the PR panel and the
// PR comment share. On the head branch, in this order:
//   (a) the understanding check file of the branch, its `journey`;
//   (b) the shared tour committed on the branch, .code-notes/tours/<branch-slug>.json, when it is this pull request's
//       (its `pr.number`: an old tour of a branch name used again is not).
// Each file is read through `read`: the extension reads its worktree (src/prs/tour/tourLookup.ts, which adds the person's
// own tour after these), the Action reads the head commit through GitHub's contents API (cli/pr-tour/tour.ts). A file
// that is there but can't be walked is passed over and said why: a newer format, a file that can't be read (with its
// line), another pull request's tour. Pure.
import { readJsonText } from './json/parseError'
import { checkFileOf, sharedTourOf } from './ownFiles'
import { isCommitOrShortSha } from './prLink'
import { readPrTour, tourProblem, type PrRef, type TourProblem } from './prTour'
import { sharedByOf } from './tourCredit'

/** A file's text, or undefined when it is not there (or can't be read). `file` is relative to the repository. */
export type ReadText = (file: string) => Promise<string | undefined>

export type TourSource = 'check' | 'shared' | 'personal'

/** A tour found: where (`file`), what it is, and the pull request it records (none in a check file). */
export interface FoundTour {
  source: TourSource; file: string; tour: Record<string, unknown>; pr?: PrRef
  /** The author's tour, refreshed by the person: a copy in the extension's storage (refreshed in place). */
  copy?: true
  /** Who shared it, as the tour says (`pr.sharedBy`, sharedByOf). */
  sharedBy?: string
  /** The commit a check file's tour was written for (the check's `head`); a pull request's tour says it in `pr`. */
  commit?: string
}

/** A file that was there but can't be walked: `newer` (a later Code Journeys reads it; `version`: its format),
 *  `broken` (fix it), `other` (it is another pull request's). */
export interface PassedOver {
  source: TourSource; file: string; why: string; kind: 'newer' | 'broken' | 'other'; line?: number; version?: number
}

/** What one place holds: a tour, a file passed over, or nothing. */
export type Seen = FoundTour | PassedOver | undefined

/** The tours found, in order, and the files passed over. */
export interface Tours { all: FoundTour[]; passedOver: PassedOver[] }

/** The pull request a tour must be of. */
export type TourOf = Pick<PrRef, 'repo' | 'number'>

const passedOver = (source: TourSource, file: string, p: TourProblem, line?: number): PassedOver =>
  ({ source, file, why: p.why, kind: p.kind, ...(line ? { line } : {}), ...(p.version ? { version: p.version } : {}) })

/** A check file's tour (its `journey`); undefined when it has none. */
export function checkFileTour(text: string, file: string): Seen {
  const r = readJsonText(text)
  if (!r.ok) return passedOver('check', file, { kind: 'broken', why: r.why }, r.line)
  const check = r.json as { journey?: unknown; head?: unknown } | null
  const journey = check?.journey
  if (journey === undefined || journey === null) return undefined
  const p = tourProblem(journey)
  if (p) return passedOver('check', file, p)
  const commit = typeof check?.head === 'string' && isCommitOrShortSha(check.head) ? check.head : undefined
  return { source: 'check', file, tour: journey as Record<string, unknown>, ...(commit ? { commit } : {}) }
}

/** A tour file of the pull request's own (shared on the branch, or personal): it must be of pull request `of`. */
export function prTourFile(text: string, file: string, source: 'shared' | 'personal', of: TourOf): Seen {
  const r = readJsonText(text)
  if (!r.ok) return passedOver(source, file, { kind: 'broken', why: r.why }, r.line)
  const t = readPrTour(r.json)
  if (!t.ok) return passedOver(source, file, t)
  if (t.pr.repo.toLowerCase() !== of.repo.toLowerCase() || t.pr.number !== of.number) {
    return { source, file, why: `it is the tour of #${t.pr.number} of ${t.pr.repo}`, kind: 'other' }
  }
  const sharedBy = sharedByOf(t.tour)
  return { source, file, tour: t.tour, pr: t.pr, ...(sharedBy ? { sharedBy } : {}) }
}

/** The places on the head branch, in order: where each is and how its text is read. */
const BRANCH_PLACES: { file: (branch: string) => string; seen: (text: string, file: string, of: TourOf) => Seen }[] = [
  { file: checkFileOf, seen: (text, file) => checkFileTour(text, file) },
  { file: sharedTourOf, seen: (text, file, of) => prTourFile(text, file, 'shared', of) },
]

/** The tours of the pull request `of` on its head `branch`: (a) then (b), each read through `read`. */
export async function branchTours(read: ReadText, branch: string, of: TourOf): Promise<Tours> {
  const out: Tours = { all: [], passedOver: [] }
  for (const place of BRANCH_PLACES) add(out, await seenAt(read, place.file(branch), (text, file) => place.seen(text, file, of)))
  return out
}

/** What `file` holds, by `seen`; undefined when it is not there. */
export async function seenAt(read: ReadText, file: string, seen: (text: string, file: string) => Seen): Promise<Seen> {
  const text = await read(file)
  return text === undefined ? undefined : seen(text, file)
}

/** `seen` added to the tours found or the files passed over. */
export function add(t: Tours, seen: Seen): void {
  if (!seen) return
  if ('tour' in seen) t.all.push(seen)
  else t.passedOver.push(seen)
}

/** The commit a tour was written for: its pull request's head, else the check's. */
export const writtenFor = (t: Pick<FoundTour, 'pr' | 'commit'>): string | undefined => t.pr?.head ?? t.commit

/** How many steps a tour has (0 when its steps can't be counted). */
export const stepCount = (t: Pick<FoundTour, 'tour'>): number => (Array.isArray(t.tour.steps) ? t.tour.steps.length : 0)
