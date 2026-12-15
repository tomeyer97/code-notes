// Where a pull request's tour comes from (docs/pr-tours.md, "Where the tour comes from"), in this order:
//   (a) the understanding check file of the head branch, its `journey`;
//   (b) the shared tour committed on the branch, .code-notes/tours/<branch-slug>.json, when it is this pull request's;
//   (c) the person's own tour, outside the worktree (the extension's storage), keyed by host + repository + number;
//   (d) none: the panel offers to write one.
// (a) and (b), and how any tour file is checked, are src/core/prTourLookup.ts's, which the PR comment's Action
// (cli/pr-tour/tour.ts) reads too: here they are read from the worktree. (c) is the extension's alone.
// The author's tour refreshed by the person is a copy beside the personal tour (<number>.author.json): it stands in for
// the author's tour it was copied from while that is unchanged (an author's newer tour wins). The person's own tour is
// never overwritten by it.
// The first is shown; the others found stay reachable (the author's tour and your own, both). No vscode here
// (unit-tested).
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import * as path from 'path'
import type { PrRef } from '../../core/prTour'
import { isOwn } from './ownTour'
import { add, branchTours, prTourFile, seenAt, stepCount, type FoundTour, type PassedOver, type ReadText, type Tours } from '../../core/prTourLookup'

export type { FoundTour, PassedOver, TourSource } from '../../core/prTourLookup'
export { stepCount }

export interface LookupResult extends Tours {
  /** The tour shown: the first found. */
  found?: FoundTour
}

export interface LookupInput {
  worktree: string
  /** The head branch's name; without it (a link without `branch`) only the personal tour is looked for. */
  branch?: string
  /** The folder of personal tours (absolute, outside the worktree: a worktree is thrown away). */
  personalDir: string
  ref: Pick<PrRef, 'host' | 'repo' | 'number'>
}

/** A file's text; undefined when it is not there or can't be read. */
const readFile: ReadText = (file) => fs.readFile(file, 'utf8').catch(() => undefined)

/** A personal tour file (absolute), read and checked as the pull request's. */
const personal = (i: LookupInput, file: string) => seenAt(readFile, file, (text, f) => prTourFile(text, f, 'personal', i.ref))

/** The personal tour's absolute path. A host's port (`:8443`) is written `_8443`: a colon is no file name on Windows. */
export const personalTourFile = (i: Pick<LookupInput, 'personalDir' | 'ref'>) =>
  path.join(i.personalDir, i.ref.host.replace(/:/g, '_'), ...i.ref.repo.split('/'), `${i.ref.number}.json`)

/** The author's tour refreshed by the person: beside the personal tour, never in its place. */
export const authorCopyFile = (i: Pick<LookupInput, 'personalDir' | 'ref'>) => personalTourFile(i).replace(/\.json$/, '.author.json')

/** What an author's tour is, as a copy records it (`copyOf`): the copy stands in for it while it is unchanged. */
export const tourHash = (tour: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(tour)).digest('hex').slice(0, 16)

/** The copy of the author's tour, in place of the tour it was copied from (when that is unchanged). */
async function withCopy(i: LookupInput, all: FoundTour[]): Promise<FoundTour[]> {
  const c = await seenAt(readFile, authorCopyFile(i), (text, f) => prTourFile(text, f, 'shared', i.ref))
  if (!c || !('tour' in c)) return all
  const of = c.tour.copyOf
  return all.map((t) => (!isOwn(t) && tourHash(t.tour) === of ? { ...c, source: t.source, copy: true as const } : t))
}

/** The pull request's tours: every place that has one to walk, and the files passed over. */
export async function findPrTour(i: LookupInput): Promise<LookupResult> {
  const inWorktree: ReadText = (file) => readFile(path.join(i.worktree, file))
  const found: Tours = i.branch ? await branchTours(inWorktree, i.branch, i.ref) : { all: [], passedOver: [] }
  const absolute = <T extends { file: string }>(t: T): T => ({ ...t, file: path.join(i.worktree, t.file) })
  const tours: Tours = { all: found.all.map(absolute), passedOver: found.passedOver.map(absolute) }
  add(tours, await personal(i, personalTourFile(i)))
  const all = await withCopy(i, tours.all)
  return { ...(all[0] ? { found: all[0] } : {}), all, passedOver: tours.passedOver }
}

/** The other tour of the pull request beside `shown`: yours beside the author's (shared or in the check file), the
 *  author's beside yours. */
export const otherTour = (shown: FoundTour, all: readonly FoundTour[]): FoundTour | undefined =>
  all.find((t) => t !== shown && isOwn(t) !== isOwn(shown))

/** "Your tour", "Author's tour". The person's refreshed copy of the author's tour is theirs: "Your tour", or "Your
 *  refreshed tour" beside a tour of their own (`all`: the pull request's tours). */
export function tourName(t: Pick<FoundTour, 'source' | 'copy'>, all: readonly Pick<FoundTour, 'source'>[] = []): string {
  if (isOwn(t)) return 'Your tour'
  if (!t.copy) return 'Author\'s tour'
  return all.some(isOwn) ? 'Your refreshed tour' : 'Your tour'
}

/** "Author's tour (4 steps)". */
export function tourTitle(t: Pick<FoundTour, 'source' | 'tour' | 'copy'>, all: readonly Pick<FoundTour, 'source'>[] = []): string {
  const n = stepCount(t)
  return `${tourName(t, all)} (${n} step${n === 1 ? '' : 's'})`
}

/** Two tours walk the same: the same title, question and steps (what sharing commits; `pr`, `model` and the dates
 *  aside). */
export const sameTour = (a: Record<string, unknown>, b: Record<string, unknown>): boolean =>
  JSON.stringify([a.title, a.question, a.steps]) === JSON.stringify([b.title, b.question, b.steps])

/** "shared tour …/x.json: not valid JSON (line 3)": a passed-over file, for the log. */
export const passedOverLine = (p: PassedOver) => `${p.source} tour ${p.file}: ${p.why}`
