// Pull requests opened from a link: vscode://…/pr?repo=…&pr=… (the route is in write/uriRoutes.ts) finds a clone,
// makes the pull request's worktree beside it and opens it in its own window, which reads why it was opened (the
// pending intent) when it starts; once everything is shown there, the pull request's tour opens or is offered
// (prTour.ts). And the command that adds the PR tours workflow (the comment with the link) to a repository.
// docs/pr-tours.md describes the whole feature.
import * as vscode from 'vscode'
import { Cmd } from '../platform/commands'
import { log } from '../platform/host'
import { registerCommands } from '../platform/registerCommands'
import { addPrToursCommand } from './addWorkflowCommand'
import { takeIntent, type PrIntent } from './intent'
import { openPrLink } from './openPr'
import { usePrTourPanel } from '../journeys/panel/features/prTour'
import { PrTour, type PrTourPorts } from './prTour'
import { removePrWorktreesCommand } from './removeCommand'

export type { PrIntent } from './intent'

export interface PrsFeature {
  /** The /pr link's query: the pull request opened in its worktree's window. */
  openLink(query: string): Promise<void>
  /** Everything is shown: the tour of the pull request this window was opened for (if it was) opens, or is offered. */
  showTour(): Promise<void>
}

/** Why this window was opened, when a pull request link opened it (taken once, at start). */
let pending: PrIntent | undefined

/** The pull request this window was opened for, if any. */
export const pendingPrIntent = (): PrIntent | undefined => pending

/** Takes the intent left for `folder`, if any. */
async function take(storage: string, folder: string): Promise<PrIntent | undefined> {
  const intent = await takeIntent(storage, folder, new Date())
  if (!intent) return undefined
  pending = intent
  log().info(`opened for pull request #${intent.pr} of ${intent.repo} at ${intent.head.slice(0, 12)}`)
  return intent
}

export function activatePrs(context: vscode.ExtensionContext, ports: PrTourPorts): PrsFeature {
  const storage = context.globalStorageUri.fsPath
  const taken = Promise.all((vscode.workspace.workspaceFolders ?? []).map((f) => take(storage, f.uri.fsPath).catch(() => undefined)))
  let current: PrTour | undefined
  /** The tour of `intent`, in place of the last one. */
  const tourOf = async (intent: PrIntent) => {
    current?.dispose()
    current = new PrTour(intent, ports)
    await current.start()
  }
  let shown = false
  context.subscriptions.push(
    usePrTourPanel({ info: (lj) => current?.info(lj), act: (lj, a) => current?.act(lj, a) }),
    { dispose: () => current?.dispose() },
  )
  const version = String(context.extension.packageJSON.version)
  registerCommands(context, {
    [Cmd.removePrWorktrees]: removePrWorktreesCommand,
    [Cmd.addPrTours]: () => addPrToursCommand(version),
  })
  return {
    // The worktree is open here already: this window takes the intent and shows the tour itself.
    openLink: (query) => openPrLink(query, {
      storage,
      takeHere: async (wt) => {
        const intent = await take(storage, wt)
        if (intent && shown) await tourOf(intent)
      },
    }),
    showTour: async () => {
      shown = true
      await taken
      if (pending) await tourOf(pending)
    },
  }
}
