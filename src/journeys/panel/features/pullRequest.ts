// A pull request's tour in the journey panel: its line under the header (whose, for which commit, how it stands;
// Refresh, Write my own, the other tour) and Add this tour to the pull request; in a pull request's window, "‹ the
// tour" over another journey. What they say and do is the pull requests feature's (src/prs/), registered here when it
// starts.

import type { PrTourAction, PrTourInfo } from '../../../protocol/map'
import type { LoadedJourney } from '../../steps'
import type { PanelFeature } from '../controller'

/** What the pull requests feature gives the panel about one of its tours. */
export interface PrTourPanel {
  info(lj: LoadedJourney): PrTourInfo['prTour']
  /** In a pull request's window, the header's crumb in place of "‹ Journeys": over its tour "‹ PR #4", over another
   *  journey "‹ PR #4 tour". */
  back(lj: LoadedJourney): string | undefined
  act(lj: LoadedJourney, action: PrTourAction): void
}

let host: PrTourPanel | undefined

/** The pull requests feature's side of the panel (one; set again it replaces the last). */
export function usePrTourPanel(p: PrTourPanel): { dispose(): void } {
  host = p
  return { dispose: () => { if (host === p) host = undefined } }
}

export function prTourFeature(): PanelFeature {
  return {
    name: 'the pull request\'s tour',
    handlers: { prTour: (lj, m) => host?.act(lj, m.action) },
    slice: (lj): PrTourInfo => {
      if (!host) return {}
      const back = host.back(lj)
      return { ...(lj.pr ? { prTour: host.info(lj) } : {}), ...(back ? { prBack: back } : {}) }
    },
  }
}
