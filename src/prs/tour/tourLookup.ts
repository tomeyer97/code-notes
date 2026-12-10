// Where a pull request's tour comes from (docs/pr-tours.md, "Where the tour comes from"), in this order:
//   (a) the understanding check file of the head branch, its `journey`;
//   (b) the shared tour committed on the branch, .code-notes/tours/<branch-slug>.json, when it is this pull request's
//       (its `pr.number`: an old tour of a branch name used again is not);
//   (c) the person's own tour, outside the worktree (the extension's storage), keyed by host + repository + number;
//   (d) none: the panel offers to write one.
// The author's tour refreshed by the person is a copy beside the personal tour (<number>.author.json): it stands in for
// the author's tour it was copied from while that is unchanged (an author's newer tour wins). The person's own tour is
// never overwritten by it.
// The first is shown; the others found stay reachable (the author's tour and your own, both). A file that is there
// but can't be walked is passed over and said why: a newer format, or a file that can't be read (with its line). No
// vscode here (unit-tested).
import { createHash } from 'crypto'
import * as path from 'path'
import { fileFor, slugOf } from '../../../cli/understanding/checkFile'
import { readPrTour, sharedByOf, sharedTourPath, tourProblem, type PrRef, type TourProblem } from '../../core/prTour'
import { readJson } from '../../platform/jsonFile'

export type TourSource = 'check' | 'shared' | 'personal'

/** A tour found: where (`file`, absolute), what it is, and the pull request it records (none in a check file). */
export interface FoundTour {
  source: TourSource; file: string; tour: Record<string, unknown>; pr?: PrRef
  /** The author's tour, refreshed by the person: a copy in the extension's storage (refreshed in place). */
  copy?: true
  /** Who shared it, as the tour says (`pr.sharedBy`). */
  sharedBy?: string
}

/** A file that was there but can't be walked: `newer` (a later Code Journeys reads it), `broken` (fix it), `other` (it is
 *  another pull request's). */
export interface PassedOver { source: TourSource; file: string; why: string; kind: 'newer' | 'broken' | 'other'; line?: number }

export interface LookupResult {
  /** The tour shown: the first found. */
  found?: FoundTour
  /** Every tour found, in order (the first is `found`). */
  all: FoundTour[]
  passedOver: PassedOver[]
}

export interface LookupInput {
  worktree: string
  /** The head branch's name; without it (a link without `branch`) only the personal tour is looked for. */
  branch?: string
  /** The folder of personal tours (absolute, outside the worktree: a worktree is thrown away). */
  personalDir: string
  ref: Pick<PrRef, 'host' | 'repo' | 'number'>
}

/** What a place found: nothing, a tour, or a file passed over. */
type Seen = FoundTour | Omit<PassedOver, 'source'> | undefined
type Place = { source: TourSource; at: (i: LookupInput) => Promise<Seen> }

/** A tour file passed over: `p` says why, and whether a newer Code Journeys would read it. */
const problem = (file: string, p: TourProblem, line?: number): Omit<PassedOver, 'source'> =>
  ({ file, why: p.why, kind: p.kind, ...(line ? { line } : {}) })

/** A file that isn't JSON. */
const notJson = (r: { why: string }): TourProblem => ({ kind: 'broken', why: r.why })

const inCheckFile: Place['at'] = async (i) => {
  if (!i.branch) return undefined
  const file = path.join(i.worktree, fileFor(i.branch))
  const r = await readJson(file)
  if (!r) return undefined
  if (!r.ok) return problem(file, notJson(r), r.line)
  const journey = (r.json as { journey?: unknown } | null)?.journey
  if (journey === undefined || journey === null) return undefined
  const p = tourProblem(journey)
  return p ? problem(file, p) : { source: 'check', file, tour: journey as Record<string, unknown> }
}

/** A tour file of the pull request's own: shared on the branch, or personal. Either must be of this pull request. */
const tourFile = (source: 'shared' | 'personal', at: (i: LookupInput) => string | undefined): Place['at'] => async (i) => {
  const file = at(i)
  if (!file) return undefined
  const read = await readJson(file)
  if (!read) return undefined
  if (!read.ok) return problem(file, notJson(read), read.line)
  const t = readPrTour(read.json)
  if (!t.ok) return problem(file, t)
  if (t.pr.repo.toLowerCase() !== i.ref.repo.toLowerCase() || t.pr.number !== i.ref.number) {
    return { file, why: `it is the tour of #${t.pr.number} of ${t.pr.repo}`, kind: 'other' }
  }
  const sharedBy = sharedByOf(t.tour)
  return { source, file, tour: t.tour, pr: t.pr, ...(sharedBy ? { sharedBy } : {}) }
}

/** The personal tour's absolute path. A host's port (`:8443`) is written `_8443`: a colon is no file name on Windows. */
export const personalTourFile = (i: Pick<LookupInput, 'personalDir' | 'ref'>) =>
  path.join(i.personalDir, i.ref.host.replace(/:/g, '_'), ...i.ref.repo.split('/'), `${i.ref.number}.json`)

/** The author's tour refreshed by the person: beside the personal tour, never in its place. */
export const authorCopyFile = (i: Pick<LookupInput, 'personalDir' | 'ref'>) => personalTourFile(i).replace(/\.json$/, '.author.json')

/** What an author's tour is, as a copy records it (`copyOf`): the copy stands in for it while it is unchanged. */
export const tourHash = (tour: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(tour)).digest('hex').slice(0, 16)

/** The copy of the author's tour, in place of the tour it was copied from (when that is unchanged). */
async function withCopy(i: LookupInput, all: FoundTour[]): Promise<FoundTour[]> {
  const c = await tourFile('shared', authorCopyFile)(i)
  if (!c || !('tour' in c)) return all
  const of = c.tour.copyOf
  return all.map((t) => (t.source !== 'personal' && tourHash(t.tour) === of ? { ...c, source: t.source, copy: true as const } : t))
}

const PLACES: Place[] = [
  { source: 'check', at: inCheckFile },
  { source: 'shared', at: tourFile('shared', (i) => (i.branch ? path.join(i.worktree, sharedTourPath(slugOf(i.branch))) : undefined)) },
  { source: 'personal', at: tourFile('personal', personalTourFile) },
]

/** The pull request's tours: every place that has one to walk, and the files passed over. */
export async function findPrTour(i: LookupInput): Promise<LookupResult> {
  const all: FoundTour[] = [], passedOver: PassedOver[] = []
  for (const p of PLACES) {
    const r = await p.at(i)
    if (!r) continue
    if ('tour' in r) all.push(r)
    else passedOver.push({ source: p.source, ...r })
  }
  const tours = await withCopy(i, all)
  return { ...(tours[0] ? { found: tours[0] } : {}), all: tours, passedOver }
}

/** The other tour of the pull request beside `shown`: yours beside the author's (shared or in the check file), the
 *  author's beside yours. */
export const otherTour = (shown: FoundTour, all: readonly FoundTour[]): FoundTour | undefined =>
  all.find((t) => t !== shown && (t.source === 'personal') !== (shown.source === 'personal'))

/** How many steps a tour has (0 when its steps can't be counted). */
export const stepCount = (t: Pick<FoundTour, 'tour'>): number => (Array.isArray(t.tour.steps) ? t.tour.steps.length : 0)

/** "Your tour", "Author's tour". */
export const tourName = (t: Pick<FoundTour, 'source'>) => (t.source === 'personal' ? 'Your tour' : 'Author\'s tour')

/** "Author's tour (4 steps)". */
export function tourTitle(t: Pick<FoundTour, 'source' | 'tour'>): string {
  const n = stepCount(t)
  return `${tourName(t)} (${n} step${n === 1 ? '' : 's'})`
}

/** "shared tour …/x.json: not valid JSON (line 3)": a passed-over file, for the log. */
export const passedOverLine = (p: PassedOver) => `${p.source} tour ${p.file}: ${p.why}`
