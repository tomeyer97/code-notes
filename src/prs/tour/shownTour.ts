// The tour shown in a pull request's window, as one value: the tour found, its journey, the line under its header
// (tourBar.ts Bar) and the changes it leaves out. Every change goes through here, and every change redraws the line
// in the panel and the "Pull request" sidebar section together (`redraw`): no change can show in one and not the
// other. No vscode here (unit-tested).
import type { LoadedJourney } from '../../journeys/steps'
import type { TourGaps } from './refreshTour'
import type { Bar } from './tourBar'
import type { FoundTour } from './tourLookup'

/** What is shown: the tour, its journey, its line, and the changes it leaves out (where they are counted from). */
export interface Shown { tour: FoundTour; lj: LoadedJourney; bar: Bar; gaps?: TourGaps }

export class ShownTour {
  private now: Shown | undefined

  /** `redraw`: the panel's line and the sidebar, drawn again. */
  constructor(private readonly redraw: () => void) {}

  get tour(): FoundTour | undefined { return this.now?.tour }
  get lj(): LoadedJourney | undefined { return this.now?.lj }
  /** The line (read only: it changes through patch and notCovered). */
  get bar(): Readonly<Bar> | undefined { return this.now?.bar }
  get gaps(): TourGaps | undefined { return this.now?.gaps }

  /** `tour` is shown now, as its journey `lj`, with its line as known before the walk. */
  show(tour: FoundTour, lj: LoadedJourney, bar: Bar): void {
    this.now = { tour, lj, bar: { ...bar } }
    this.redraw()
  }

  /** Part of the line changed (nothing shown: nothing to change). */
  patch(p: Partial<Bar>): void {
    if (!this.now) return
    Object.assign(this.now.bar, p)
    this.redraw()
  }

  /** What the tour leaves out: the line saying it, and the changes (undefined: none to show). */
  notCovered(line: string, gaps: TourGaps | undefined): void {
    if (!this.now) return
    this.now.gaps = gaps
    this.patch({ notCovered: line })
  }
}
