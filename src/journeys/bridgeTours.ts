import type * as vscode from 'vscode'
import { readJourney } from '../core/format/journeyModel'
import { accepted, Parsed } from '../core/format/result'
import { LoadedJourney, writtenAt } from './steps'

// The tour a controller sent over the bridge (steps.show), walked like a journey but never listed with them: at most
// one per window, in memory only (nothing is written under .code-notes/). Its id is fixed for the window, so what is
// stored per step (where it was left, the reader's edits) never piles up ids. Its steps are found by the same step
// locator. Unit-tested in test/bridgeTours.test.ts.

export interface BridgeToursPorts {
  /** Finds the tour's steps in the code (the step locator's `locate`). */
  locate(lj: LoadedJourney): Promise<unknown>
  /** The tour came, was replaced or went. */
  changed(): void
}

/** The URI scheme of a bridge tour: it has no file. */
export const BRIDGE_TOUR_SCHEME = 'code-notes-bridge'

/** The window's tour id: `bridge-<the window's name>`, the same after a reload. */
export const bridgeTourId = (windowName: string | undefined) =>
  `bridge-${(windowName ?? '').toLowerCase().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'window'}`

export class BridgeTours {
  private tour: LoadedJourney | undefined

  /** `uri`: the tour's synthetic URI (`code-notes-bridge:/<id>.json`); its string is the tour's key. */
  constructor(private readonly ports: BridgeToursPorts, private readonly id: string, private readonly uri: vscode.Uri) {}

  /** The tour shown now, if any. */
  get current(): LoadedJourney | undefined { return this.tour }
  /** A read-only view, by key: the tour, or nothing. */
  get listed(): ReadonlyMap<string, LoadedJourney> { return new Map(this.tour ? [[this.tour.key, this.tour]] : []) }

  /**
   * The tour of `raw` (a journey as written, core/bridge/stepsShow.ts) in `folder`, from controller `from`: it
   * replaces the one shown. Its steps are found in the code before it is returned.
   */
  async show(folder: vscode.WorkspaceFolder, raw: unknown, from: string): Promise<Parsed<LoadedJourney>> {
    const read = readJourney(raw, this.id)
    if (!read.ok) return read
    const j = { ...read.value.journey, id: this.id }
    const lj: LoadedJourney = { key: this.uri.toString(), folder, uri: this.uri, j, at: writtenAt(j), bridge: { from } }
    this.tour = lj
    await this.ports.locate(lj)
    this.ports.changed()
    return accepted(lj)
  }

  /** The tour goes (ended, replaced by a reveal, the connection closed). False when there was none. */
  drop(): boolean {
    if (!this.tour) return false
    this.tour = undefined
    this.ports.changed()
    return true
  }
}
