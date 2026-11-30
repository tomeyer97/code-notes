// The extension's first message on every connection: who it is (the token read from the discovery file, its version,
// the window) and what a controller may ask it (`methods`: a controller checks there for steps.show and falls back to
// reveal without it).
import { BRIDGE_METHODS, BRIDGE_PROTOCOL, BridgeWindow, FromExtension } from '../../protocol/bridge'

export const helloOf = (token: string, version: string, window: BridgeWindow): FromExtension =>
  ({ type: 'hello', protocol: BRIDGE_PROTOCOL, token, client: 'code-notes', version, window, methods: BRIDGE_METHODS })
