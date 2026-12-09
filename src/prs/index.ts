// Pull requests opened from a link: vscode://…/pr?repo=…&pr=… (the route is in write/uriRoutes.ts) finds a clone,
// makes the pull request's worktree beside it and opens it in its own window, which reads why it was opened (the
// pending intent) when it starts. And the command that adds the PR tours workflow (the comment with the link) to a
// repository. docs/pr-tours.md describes the whole feature.
import * as vscode from 'vscode'
import { Cmd } from '../platform/commands'
import { log } from '../platform/host'
import { registerCommands } from '../platform/registerCommands'
import { fireAndForget } from '../platform/run'
import { addPrToursCommand } from './addWorkflowCommand'
import { takeIntent, type PrIntent } from './intent'
import { openPrLink } from './openPr'
import { removePrWorktreesCommand } from './removeCommand'

export type { PrIntent } from './intent'

export interface PrsFeature {
  /** The /pr link's query: the pull request opened in its worktree's window. */
  openLink(query: string): Promise<void>
}

/** Why this window was opened, when a pull request link opened it (taken once, at start). */
let pending: PrIntent | undefined

/** The pull request this window was opened for, if any. The tour (a later part) reads it; nothing is shown yet. */
export const pendingPrIntent = (): PrIntent | undefined => pending

/** Takes the intent left for `folder`, if any. */
async function take(storage: string, folder: string): Promise<void> {
  const intent = await takeIntent(storage, folder, new Date())
  if (!intent) return
  pending = intent
  log().info(`opened for pull request #${intent.pr} of ${intent.repo} at ${intent.head.slice(0, 12)}`)
}

export function activatePrs(context: vscode.ExtensionContext): PrsFeature {
  const storage = context.globalStorageUri.fsPath
  for (const f of vscode.workspace.workspaceFolders ?? []) fireAndForget(take(storage, f.uri.fsPath), 'pull request: read the intent')
  const version = String(context.extension.packageJSON.version)
  registerCommands(context, {
    [Cmd.removePrWorktrees]: removePrWorktreesCommand,
    [Cmd.addPrTours]: () => addPrToursCommand(version),
  })
  return { openLink: (query) => openPrLink(query, { storage, takeHere: (wt) => take(storage, wt) }) }
}
