// The tour's way to the journey panel's layout (src/journeys/panel/layout.ts): the one PanelLayout of the panel,
// made from the tour's parts on first use. Callers take `panelLayout()` and call it.

import { mapPanel } from './ports'
import { walk } from './instances'
import { chordKey } from '../platform/chordKey'
import { log, stored } from '../platform/host'
import { fireAndForget } from '../platform/run'
import { MAP_VIEW, MapPanel } from '../journeys/mapPanel'
import { PanelLayout } from '../journeys/panel/layout'

let made: { panel: MapPanel; layout: PanelLayout } | undefined

/** The layout of the panel the tour has (a new one when the panel is another: a new window's tour). */
export function panelLayout(): PanelLayout {
  const panel = mapPanel()
  if (made?.panel !== panel) {
    const layout = new PanelLayout({
      viewColumn: () => panel.viewColumn,
      // The pull request's page counts as open: a tour opening from it closes it when there is no room (no stale page).
      isOpen: () => !!panel.journey || panel.offering,
      close: () => panel.close(),
      codeColumn: () => walk().codeColumn(),
      episodeOn: () => walk().episodeOn(),
      chordKey,
      viewType: MAP_VIEW,
      log: log(),
      stored: stored(),
      walking: () => walk().touring(),
      // Back at the width that leaves the code its 80 columns, not the width it had or VS Code's even split.
      reopen: () => {
        const lj = walk().tourJourney()
        if (!lj) return
        walk().showMap(lj, true)
        fireAndForget(panel.placed().then(() => panelLayout().codeGetsMoreRoom()), 'panelLayout: room after reopen')
      },
    })
    made = { panel, layout }
  }
  return made.layout
}
