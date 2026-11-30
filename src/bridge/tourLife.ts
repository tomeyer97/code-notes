// The bridge tour's life (steps.show): at most one per window. A new steps.show replaces it; a reveal or the
// connection closing ends it, and so does the reader leaving its walk (End, Esc, Finish, another journey). While it is
// walked, Esc ends it (a context key the manifest's key reads). No vscode at run time: unit-tested in
// test/bridgeTours.test.ts with fake ports.
import type * as vscode from 'vscode'
import type { Parsed } from '../core/format/result'
import type { LoadedJourney } from '../journeys/steps'

export interface TourLifePorts {
  tours: {
    readonly current: LoadedJourney | undefined
    show(folder: vscode.WorkspaceFolder, raw: unknown, from: string): Promise<Parsed<LoadedJourney>>
    drop(): boolean
  }
  /** The key of the journey walked now (undefined: no walk). */
  walked(): string | undefined
  /** Ends the walk (as End does: its card, marks and hints go). */
  endWalk(): Promise<void>
  /** The bridge tour is walked now, or no longer. */
  setWalked(on: boolean): void
}

export class BridgeTourLife {
  /** The tour shown now has been walked: once the walk leaves it, it ends. */
  private seen = false
  private walkedNow = false

  constructor(private readonly ports: TourLifePorts) {}

  /** A new tour, replacing the one shown (the walk opens it next: TourApi.goToStep). */
  show(folder: vscode.WorkspaceFolder, raw: unknown, from: string): Promise<Parsed<LoadedJourney>> {
    this.seen = false
    return this.ports.tours.show(folder, raw, from)
  }

  /** The walk moved or ended, or the journeys changed: a tour the walk has left goes. */
  walkChanged(): void {
    const lj = this.ports.tours.current
    const on = !!lj && this.ports.walked() === lj.key
    this.setWalked(on)
    if (on) this.seen = true
    else if (lj && this.seen) this.drop()
  }

  /** A reveal, or the connection closed: the tour ends, and its walk with it. */
  async end(): Promise<void> {
    const lj = this.ports.tours.current
    if (!lj) return
    if (this.ports.walked() === lj.key) await this.ports.endWalk()
    this.drop()
  }

  private drop(): void {
    this.seen = false
    this.ports.tours.drop()
    this.setWalked(false)
  }

  private setWalked(on: boolean): void {
    if (on === this.walkedNow) return
    this.walkedNow = on
    this.ports.setWalked(on)
  }
}
