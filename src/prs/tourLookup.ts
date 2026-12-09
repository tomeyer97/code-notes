// Where a pull request's tour comes from, first found wins (docs/pr-tours.md, "Where the tour comes from"):
//   (a) the understanding check file of the head branch, its `journey`;
//   (b) the shared tour committed on the branch, .code-notes/tours/<branch-slug>.json;
//   (c) the person's own tour, in the notes folder, keyed by host + repository + number;
//   (d) none: the panel offers to write one.
// A file that is there but can't be walked is passed over (and said why). No vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { fileFor, slugOf } from '../../cli/understanding/checkFile'
import { journeyProblem, personalTourPath, readPrTour, sharedTourPath, type PrRef } from '../core/prTour'

export type TourSource = 'check' | 'shared' | 'personal'

/** A tour found: where (`file`, absolute), what it is, and the pull request it records (none in a check file). */
export interface FoundTour { source: TourSource; file: string; tour: Record<string, unknown>; pr?: PrRef }

export interface LookupResult {
  found?: FoundTour
  /** Files that were there but couldn't be used: "<file>: <why>". */
  passedOver: string[]
}

export interface LookupInput {
  worktree: string
  /** The head branch's name; without it (a link without `branch`) only the personal tour is looked for. */
  branch?: string
  /** The notes folder, relative to the worktree. */
  notesFolder: string
  ref: Pick<PrRef, 'host' | 'repo' | 'number'>
}

/** The JSON in `file`: undefined when there is no such file. */
async function readJson(file: string): Promise<{ json: unknown } | { why: string } | undefined> {
  let text: string
  try { text = await fs.promises.readFile(file, 'utf8') } catch { return undefined }
  try { return { json: JSON.parse(text) } } catch { return { why: 'not valid JSON' } }
}

/** Each place in order: undefined when nothing is there, a FoundTour, or why the file there can't be used. */
type Place = (i: LookupInput) => Promise<FoundTour | string | undefined>

const inCheckFile: Place = async (i) => {
  if (!i.branch) return undefined
  const file = path.join(i.worktree, fileFor(i.branch))
  const r = await readJson(file)
  if (!r || 'why' in r) return r?.why
  const journey = (r.json as { journey?: unknown } | null)?.journey
  if (journey === undefined || journey === null) return undefined
  const why = journeyProblem(journey)
  return why ?? { source: 'check', file, tour: journey as Record<string, unknown> }
}

/** A tour file of the pull request's own: shared on the branch, or personal. */
const tourFile = (source: 'shared' | 'personal', rel: (i: LookupInput) => string | undefined): Place => async (i) => {
  const r = rel(i)
  if (!r) return undefined
  const file = path.join(i.worktree, r)
  const read = await readJson(file)
  if (!read || 'why' in read) return read?.why
  const t = readPrTour(read.json)
  if (!t.ok) return t.why
  // A personal tour is found by its path; one written for another pull request (copied by hand) is not this one's.
  if (source === 'personal' && (t.pr.repo.toLowerCase() !== i.ref.repo.toLowerCase() || t.pr.number !== i.ref.number)) {
    return `it is the tour of #${t.pr.number} of ${t.pr.repo}`
  }
  return { source, file, tour: t.tour, pr: t.pr }
}

const PLACES: { name: TourSource; at: Place }[] = [
  { name: 'check', at: inCheckFile },
  { name: 'shared', at: tourFile('shared', (i) => (i.branch ? sharedTourPath(slugOf(i.branch)) : undefined)) },
  { name: 'personal', at: tourFile('personal', (i) => personalTourPath(i.notesFolder, i.ref)) },
]

/** The pull request's tour: the first place that has one to walk. */
export async function findPrTour(i: LookupInput): Promise<LookupResult> {
  const passedOver: string[] = []
  for (const p of PLACES) {
    const r = await p.at(i)
    if (r === undefined) continue
    if (typeof r === 'string') { passedOver.push(`${p.name} tour: ${r}`); continue }
    return { found: r, passedOver }
  }
  return { passedOver }
}

/** The personal tour's absolute path in `worktree`. */
export const personalTourFile = (i: Pick<LookupInput, 'worktree' | 'notesFolder' | 'ref'>) =>
  path.join(i.worktree, personalTourPath(i.notesFolder, i.ref))
