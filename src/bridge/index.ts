// The bridge: a local program (a controller) drives this window over a WebSocket. The controller writes a discovery
// file while it runs; the extension finds it, dials it and answers its requests (reveal, journey.play, note.add,
// context.get, steps.show). Silent when there is none. The protocol: docs/bridge.md.
import * as vscode from 'vscode'
import { BridgeClient } from '../core/bridge/client'
import type { BridgeTarget } from '../core/bridge/discovery'
import { helloOf } from '../core/bridge/hello'
import { DiscoveryWatch } from '../core/bridge/watch'
import { Cmd } from '../platform/commands'
import { extVersion, log } from '../platform/host'
import { registerCommands } from '../platform/registerCommands'
import { fireAndForget } from '../platform/run'
import { setCtx } from '../platform/context'
import { cfg } from '../platform/settings'
import { handleRequest } from './handlers'
import { ExplanationHint } from './hint'
import { bridgeHosts, bridgePaths, nodeTimers, readText, webSocketDialer } from './machine'
import { BridgePorts, useBridgePorts } from './ports'
import { BridgeTourLife } from './tourLife'
import { windowInfo } from './window'

export interface BridgeFeature {
  /** Looks for a controller from now on (once everything is shown: its first request finds the journeys read). */
  start(): void
  /** For tests: the discovery file used, the connection, the explanation shown. */
  snapshot(): { file?: string; target?: string; connected: boolean; dials: number; hint: ExplanationHint['state']; tour?: string }
}

/** True while a bridge tour is walked: Esc ends it then (the manifest's key). */
export const BRIDGE_TOUR_KEY = 'codeNotes.bridgeTourWalked'

const enabled = () => cfg().get<boolean>('bridge.enabled', true)
const discoveryOverride = () => cfg().get<string>('bridge.discovery', '')

const hello = (t: BridgeTarget) => helloOf(t.token, extVersion(), windowInfo())

/** The bridge tour's life, on the walk and the journeys it is kept in. */
function tourLife(ports: BridgePorts): BridgeTourLife {
  const { journeys, tour } = ports
  return new BridgeTourLife({
    tours: journeys.bridge,
    walked: () => (tour.touring() ? tour.tourJourney()?.key : undefined),
    endWalk: () => tour.endJourney(),
    setWalked: (on) => fireAndForget(setCtx(BRIDGE_TOUR_KEY, on), `bridge: setCtx ${BRIDGE_TOUR_KEY}`),
  })
}

export function activateBridge(context: vscode.ExtensionContext, ports: BridgePorts): BridgeFeature {
  useBridgePorts(ports)
  const hint = new ExplanationHint()
  const tours = tourLife(ports)
  const dial = webSocketDialer()
  const client = dial && new BridgeClient({
    dial, hello, timers: nodeTimers,
    handle: (request, controller) => handleRequest(request, { controller, hint, tours }),
    log: (line) => log().info(line),
    closed: () => fireAndForget(tours.end(), 'bridge: end the tour of a closed connection'),
  })
  let file: string | undefined
  const watch = new DiscoveryWatch({
    paths: () => bridgePaths(discoveryOverride()), read: readText, hosts: bridgeHosts, timers: nodeTimers,
    changed: (target, path) => {
      file = path
      if (target && !client) log().warn('bridge: this VS Code has no WebSocket (Node 22 or newer is needed): not connecting')
      client?.use(target)
    },
  })
  const follow = () => {
    if (enabled()) fireAndForget(watch.start(), 'bridge: read the discovery file')
    else { watch.stop(); client?.use(undefined) }
  }
  registerCommands(context, { [Cmd.dismissExplanation]: () => hint.dismiss() })
  let started = false
  context.subscriptions.push(hint,
    ports.tour.onDidMove(() => tours.walkChanged()),
    vscode.workspace.onDidChangeConfiguration((e) => { if (started && e.affectsConfiguration('codeNotes.bridge')) follow() }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => client?.send({ type: 'window', window: windowInfo() })),
    { dispose: () => { watch.stop(); client?.dispose() } },
  )
  return {
    start: () => { started = true; follow() },
    snapshot: () => ({ file, ...(client?.state ?? { connected: false, dials: 0 }), hint: hint.state, tour: ports.journeys.bridge.current?.key }),
  }
}
