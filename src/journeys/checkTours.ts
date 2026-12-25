import type * as vscode from 'vscode'
import { parseJourney } from '../core/format/journeyModel'
import { LoadedJourney, carryPositions, writtenAt, type PrTourOf } from './steps'

// The understanding checks' tours: each check file's `journey`, walked like a journey file but never listed with them.
// Their own registry, so the journey files' list holds journey files only; their steps are found by the same step
// locator. A tour stays across a reload of the journey folders.

export interface CheckToursPorts {
  /** Finds the tour's steps in the code (the step locator's `locate`). */
  locate(lj: LoadedJourney): Promise<unknown>
  /** A tour came, changed or went. */
  changed(): void
  log: Pick<vscode.LogOutputChannel, 'warn'>
}

/** The key a check file's tour is kept (and found) by. */
export const tourKey = (checkFile: vscode.Uri) => `${checkFile.toString()}#tour`

/** The journey id a check's tour is walked under, per branch, so where a tour was left is kept per branch. An id, not
 *  a file name (that is ownFiles.ts slugOf): kept as it is, so a place left in a tour is still found. */
const checkTourId = (branch: string) => `check-${branch.replace(/[^\w.-]+/g, '-')}`

/** The same tour of the same pull request and head (how it stands against the worktree is not part of it). */
const sameOrigin = (a: PrTourOf | undefined, b: PrTourOf | undefined) =>
  JSON.stringify([a?.source, a?.ref]) === JSON.stringify([b?.source, b?.ref])

export class CheckTours {
  /** By tourKey: each tour and the text it was made from (the same text again changes nothing). */
  private readonly tours = new Map<string, { lj: LoadedJourney; text: string }>()

  constructor(private readonly ports: CheckToursPorts) {}

  get(key: string): LoadedJourney | undefined { return this.tours.get(key)?.lj }
  *values(): IterableIterator<LoadedJourney> { for (const t of this.tours.values()) yield t.lj }
  /** A read-only view, by tourKey. */
  get listed(): ReadonlyMap<string, LoadedJourney> { return new Map([...this.tours].map(([k, t]) => [k, t.lj])) }

  /**
   * The tour of the check in `uri` (its `journey`); undefined removes it. Returns it (unchanged when the same tour is
   * set again). `pr`: a pull request's tour (read from `uri`), kept here the same way under its own id.
   */
  async set(folder: vscode.WorkspaceFolder, uri: vscode.Uri, raw: unknown, branch: string, pr?: { id: string; of: PrTourOf }): Promise<LoadedJourney | undefined> {
    const key = tourKey(uri)
    const prev = this.tours.get(key)
    if (!raw) {
      this.drop(key)
      return undefined
    }
    const text = JSON.stringify(raw)
    if (prev && prev.text === text && prev.lj.check?.branch === branch && sameOrigin(prev.lj.pr, pr?.of)) {
      // How it stands against the worktree (behind, current) is the latest said: one truth for the panel and the status item.
      if (pr) prev.lj.pr = pr.of
      return prev.lj
    }
    const parsed = parseJourney(text, 'tour')
    if (!parsed.ok) {
      this.ports.log.warn(`check tour in ${uri.fsPath}: not shown: ${parsed.why}`)
      this.drop(key)
      return undefined
    }
    const j = { ...parsed.value, id: pr?.id ?? checkTourId(branch) }
    const lj: LoadedJourney = { key, folder, uri, j, at: writtenAt(j), check: { branch }, writtenId: parsed.value.id, ...(pr ? { pr: pr.of } : {}) }
    if (prev) carryPositions(prev.lj, lj)
    this.tours.set(key, { lj, text })
    await this.ports.locate(lj)
    this.ports.changed()
    return lj
  }

  private drop(key: string): void {
    if (!this.tours.delete(key)) return
    this.ports.changed()
  }
}
