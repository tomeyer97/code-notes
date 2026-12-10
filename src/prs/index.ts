// Pull requests opened from a link: vscode://…/pr?repo=…&pr=… (the route is in write/uriRoutes.ts) finds a clone,
// makes the pull request's worktree and opens it in its review window (one per repository, or one per pull request),
// which reads why it was opened (the pending intent) when it starts; once everything is shown there, the pull
// request's tour opens or its page is offered (prTour.ts). A window on a pull request's worktree says so to the other
// windows (reviewWindows.ts), so a later link to it is handed to it, and it keeps its "Pull request" sidebar section.
// And the command that adds the PR tours workflow (the comment with the link) to a repository. docs/pr-tours.md
// describes the whole feature.
import * as path from 'path'
import * as vscode from 'vscode'
import { shortSha } from '../core/prLink'
import { hideInReviewWindow } from '../check/statusItem'
import { Cmd } from '../platform/commands'
import { setCtx } from '../platform/context'
import { log, stored } from '../platform/host'
import { STATE } from '../platform/state'
import { registerCommands } from '../platform/registerCommands'
import { fireAndForget } from '../platform/run'
import { addPrToursCommand } from './addWorkflowCommand'
import { registerDiffView } from './diffView'
import { takeIntent, type PrIntent } from './intent'
import { openPrLink, type OpenPrDeps } from './openPr'
import { usePrTourPanel } from '../journeys/panel/features/prTour'
import { PrTour, type PrTourPorts } from './prTour'
import { PR_VIEW, PrView } from './prView'
import { removePrWorktreesCommand, removeThisWorktree } from './removeCommand'
import { HEARTBEAT_MS, keepRecord, readRecord, repoKeyOf, sayClosed, sayOpen, takeRequest } from './reviewWindows'
import { headOf } from './tourGit'

export type { PrIntent } from './intent'

export interface PrsFeature {
  /** The /pr link's query: the pull request opened in its worktree's window. */
  openLink(query: string): Promise<void>
  /** Everything is shown: the tour of the pull request this window was opened for (if it was) opens, or is offered. */
  showTour(): Promise<void>
}

/** How often a review window looks for a link handed to it. */
const REQUEST_POLL_MS = 500

/** Why this window was opened, when a pull request link opened it (taken once, at start). */
let pending: PrIntent | undefined

/** The pull request this window was opened for, if any. */
export const pendingPrIntent = (): PrIntent | undefined => pending

/** Takes the intent left for `folder`, if any (and keeps what it says of the worktree). */
async function take(storage: string, folder: string): Promise<PrIntent | undefined> {
  const intent = await takeIntent(storage, folder, new Date())
  if (!intent) return undefined
  pending = intent
  log().info(`opened for pull request #${intent.pr} of ${intent.repo} at ${shortSha(intent.head)}`)
  return intent
}

/** The pull request of a window reloaded on its worktree (no intent left): from the worktree's record. */
async function fromRecord(storage: string, folder: string): Promise<PrIntent | undefined> {
  const r = await readRecord(storage, folder)
  const head = r && (await headOf(folder))
  if (!r || !head) return undefined
  return {
    repo: r.repo, pr: r.pr, head, host: r.host, worktree: folder, createdAt: new Date().toISOString(),
    ...(r.branch ? { branch: r.branch } : {}), ...(r.base ? { base: r.base } : {}), ...(r.author ? { author: r.author } : {}), ...(r.fork ? { fork: true } : {}),
  }
}

export function activatePrs(context: vscode.ExtensionContext, ports: Omit<PrTourPorts, 'storage' | 'skills'>): PrsFeature {
  const storage = context.globalStorageUri.fsPath
  const session = vscode.env.sessionId
  const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme !== 'untitled')
  const folder = folders[0]?.uri.fsPath
  const tourPorts: PrTourPorts = { ...ports, storage, skills: path.join(context.extensionPath, 'skills') }
  // This window's pull request: the one its link opened it for, else the one its worktree is (a reload).
  const taken = (async () => (folder ? (await take(storage, folder).catch(() => undefined)) ?? (await fromRecord(storage, folder)) : undefined))()
  let current: PrTour | undefined
  const view = new PrView(() => current, async () => (current ? readRecord(storage, current.pr.worktree) : undefined))
  /** The tour of `intent`, in place of the last one. */
  const tourOf = async (intent: PrIntent) => {
    current?.dispose()
    current = new PrTour(intent, tourPorts)
    await becomeReviewWindow(intent)
    await current.start()
    view.refresh()
  }
  let shown = false

  const hosts = {
    known: (h: string) => stored().get(STATE.prHosts).includes(h),
    approve: (h: string) => stored().set(STATE.prHosts, [...stored().get(STATE.prHosts), h]),
  }
  const deps: OpenPrDeps = {
    storage, session, hosts,
    // The worktree is open here already: this window takes the intent and shows the tour itself.
    takeHere: async (wt) => {
      const intent = await take(storage, wt)
      if (intent && shown) await tourOf(intent)
    },
  }

  /** This window is on a pull request's worktree: it says so to the others (refreshed until it closes), takes the
   *  links handed to it, shows its sidebar section, and leaves out the author's understanding check. */
  let registered = false
  async function becomeReviewWindow(intent: PrIntent): Promise<void> {
    await keepRecord(storage, { worktree: intent.worktree, host: intent.host, repo: intent.repo, pr: intent.pr, seen: new Date().toISOString(), ...(intent.fork ? { fork: true } : {}) })
    if (registered) return
    registered = true
    hideInReviewWindow()
    fireAndForget(setCtx('codeNotes.prWindow', true), 'prs: context')
    const say = () => fireAndForget(sayOpen(storage, { session, worktree: intent.worktree, repoKey: repoKeyOf(intent), pr: intent.pr, at: Date.now() }), 'prs: say open')
    say()
    const beat = setInterval(say, HEARTBEAT_MS)
    let busy = false
    const poll = setInterval(() => {
      if (busy) return
      busy = true
      takeRequest(storage, session)
        .then((r) => (r ? openPrLink(r.query, deps, true) : undefined))
        .catch((e) => log().warn(`prs: a handed link: ${e}`))
        .finally(() => { busy = false })
    }, REQUEST_POLL_MS)
    context.subscriptions.push({ dispose: () => { clearInterval(beat); clearInterval(poll); fireAndForget(sayClosed(storage, session), 'prs: say closed') } })
  }

  context.subscriptions.push(
    usePrTourPanel({ info: (lj) => current?.info(lj), back: (lj) => current?.back(lj), act: (lj, a) => current?.act(lj, a) }),
    { dispose: () => current?.dispose() },
    registerDiffView(),
    view,
    vscode.window.registerTreeDataProvider(PR_VIEW, view),
  )
  const version = String(context.extension.packageJSON.version)
  registerCommands(context, {
    [Cmd.removePrWorktrees]: () => removePrWorktreesCommand(storage),
    [Cmd.addPrTours]: () => addPrToursCommand(version),
    [Cmd.showPullRequest]: async (arg?: unknown) => {
      if (!current) { fireAndForget(vscode.window.showInformationMessage('This window is not on a pull request\'s worktree.'), 'prs: tell'); return }
      await (arg === 'other' ? current.openOther() : current.show())
      view.refresh()
    },
    [Cmd.removeThisPrWorktree]: () => (current ? removeThisWorktree(current.wt, storage) : undefined),
  })
  return {
    openLink: (query) => openPrLink(query, deps),
    showTour: async () => {
      shown = true
      const intent = await taken
      if (intent) await tourOf(intent)
    },
  }
}
