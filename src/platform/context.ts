// Context keys (`when` clauses of menus, keys and views): set through here, each value sent once.
import * as vscode from 'vscode'

/** The context keys the code sets by name (package.json's `when` clauses read them; ids are never renamed). Other
 *  features keep tables of their own (notes/contextKeys.ts NOTES_CTX). */
export const Ctx = {
  /** This window is on a pull request's review worktree. */
  prWindow: 'codeNotes.prWindow',
  /** The pull request of this window has a tour (Show / Refresh / Close the PR Tour are offered). */
  prHasTour: 'codeNotes.prHasTour',
} as const

/** Context keys as last sent: the same value again is not sent (each is a message to the window; some follow the caret). */
const ctxSent = new Map<string, unknown>()

export const setCtx = (k: string, v: unknown): Thenable<unknown> => {
  if (ctxSent.has(k) && ctxSent.get(k) === v) return Promise.resolve(undefined)
  ctxSent.set(k, v)
  return vscode.commands.executeCommand('setContext', k, v)
}
