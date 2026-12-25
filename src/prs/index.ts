// Pull requests opened from a link: vscode://…/pr?repo=…&pr=… (the route is in write/uriRoutes.ts) finds a clone,
// makes the pull request's worktree and opens it in its review window (one per repository, or one per pull request),
// which reads why it was opened (the pending intent) when it starts; once everything is shown there, the pull
// request's tour opens or its page is offered (tour/tourController.ts). A window on a pull request's worktree says so
// to the other windows (window/reviewWindow.ts), so a later link to it is handed to it, and it keeps its "Pull
// request" sidebar section. And the command that adds the PR tours workflow (the comment with the link) to a
// repository. docs/pr-tours.md describes the whole feature. This file only wires the parts together, one folder per
// feature:
//   open/      a link or Open Pull Request… to a worktree in its window: the clone, the worktree, the questions
//   window/    this window as a review window: its intent, its record, the other windows, Open Recent
//   tour/      the pull request's tour: where it comes from, its line, Refresh, the change marked
//   page/      the pull request's page (no tour shown), Write a tour of this PR, the sidebar section
//   share/     Add this tour to the pull request
//   cleanup/   Clean Up Review Worktrees…, Remove This Review Worktree, Restore Kept Edits…
//   workflow/  Add PR Tours to This Repo
// Beside this file: what GitHub says of a pull request (github.ts, prInfo.ts) and the feature's small words
// (prVocab.ts).
import * as path from 'path'
import * as vscode from 'vscode'
import { usePrTourPanel } from '../journeys/panel/features/pullRequest'
import { Cmd } from '../platform/commands'
import { stored } from '../platform/host'
import { registerCommands } from '../platform/registerCommands'
import { fireAndForget } from '../platform/run'
import { STATE } from '../platform/state'
import { removePrWorktreesCommand, removeThisWorktree } from './cleanup/removeCommand'
import { restoreKeptCommand } from './cleanup/restoreKept'
import { prInfo } from './github'
import { openPrCommand } from './open/openPrCommand'
import { isOtherTour, PR_VIEW } from './page/prView'
import { registerDiffView } from './tour/diffView'
import type { PrTourPorts } from './tour/tourController'
import { openFolders } from './window/openFolders'
import { ReviewStore } from './window/prRecords'
import { ReviewWindow } from './window/reviewWindow'
import { WindowBus } from './window/windowRegistry'
import { addPrToursCommand } from './workflow/addWorkflowCommand'

export type { PrIntent } from './window/intent'
export { pendingPrIntent } from './window/reviewWindow'

export interface PrsFeature {
  /** The /pr link's query: the pull request opened in its worktree's window. */
  openLink(query: string): Promise<void>
  /** The Pull Request section drawn again (its tour's podcast came, went, or plays). */
  refreshList(): void
  /** Everything is shown: the tour of the pull request this window was opened for (if it was) opens, or is offered. */
  showTour(): Promise<void>
}

/** Hosts other than github.com the person said yes to. */
const hosts = {
  known: (h: string) => stored().get(STATE.prHosts).includes(h),
  approve: (h: string) => stored().set(STATE.prHosts, [...stored().get(STATE.prHosts), h]),
}

export function activatePrs(context: vscode.ExtensionContext, ports: Omit<PrTourPorts, 'storage' | 'store' | 'skills' | 'extensionId'>): PrsFeature {
  const storage = context.globalStorageUri.fsPath
  const store = new ReviewStore(storage, prInfo)
  const bus = new WindowBus(storage)
  const skills = path.join(context.extensionPath, 'skills')
  const tourPorts = { ...ports, storage, store, skills, extensionId: context.extension.id }
  const win = new ReviewWindow(store, bus, vscode.env.sessionId, tourPorts, hosts)
  // This window's pull request: the one its link opened it for, else the one its worktree is (a reload).
  const folder = openFolders()[0]?.uri.fsPath
  const mine = folder ? win.pullRequestOf(folder) : Promise.resolve(undefined)
  context.subscriptions.push(
    usePrTourPanel({ info: (lj) => win.current?.info(lj), back: (lj) => win.current?.back(lj), act: (lj, a) => win.current?.act(lj, a) }),
    win,
    registerDiffView(),
    win.view,
    vscode.window.registerTreeDataProvider(PR_VIEW, win.view),
  )
  const version = String(context.extension.packageJSON.version)
  /** This window's pull request's tour; none: said, undefined. */
  const here = () => {
    if (!win.current) fireAndForget(vscode.window.showInformationMessage('This window is not on a pull request\'s worktree.'), 'prs: tell')
    return win.current
  }
  registerCommands(context, {
    [Cmd.removePrWorktrees]: () => removePrWorktreesCommand(store, bus),
    [Cmd.restoreKeptEdits]: () => restoreKeptCommand(store),
    [Cmd.addPrTours]: () => addPrToursCommand(version),
    [Cmd.showPullRequest]: async (arg?: unknown) => {
      const t = here()
      if (!t) return
      await (isOtherTour(arg) ? t.openOther() : t.show())
      win.view.refresh()
    },
    [Cmd.removeThisPrWorktree]: () => (win.current ? removeThisWorktree(win.current.worktree, store) : undefined),
    [Cmd.openPullRequest]: () => openPrCommand(prInfo, (query) => win.openLink(query)),
    [Cmd.writePrTour]: () => here()?.writeOwn(),
    [Cmd.refreshPrTour]: () => here()?.refreshShown(),
    [Cmd.closePrTour]: () => here()?.close(),
  })
  return {
    openLink: (query) => win.openLink(query),
    refreshList: () => win.view.refresh(),
    showTour: () => win.showWhenReady(mine),
  }
}
