// A pull request's tour in the journey panel: the bar over a personal tour of an older head (Refresh) and Add this tour
// to the pull request. What they say and do is the pull requests feature's (src/prs/), registered here when it starts.

import type { PrTourInfo } from '../../../protocol/map'
import type { LoadedJourney } from '../../steps'
import type { PanelFeature } from '../controller'

/** What the pull requests feature gives the panel about one of its tours. */
export interface PrTourPanel {
  info(lj: LoadedJourney): PrTourInfo['prTour']
  act(lj: LoadedJourney, action: 'refresh' | 'share'): void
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
    slice: (lj): PrTourInfo => (lj.pr && host ? { prTour: host.info(lj) } : {}),
  }
}
