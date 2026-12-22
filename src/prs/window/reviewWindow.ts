// This window as a pull request's review window. Its pull request is the one a link opened it for (the intent left for
// its folder), else the one its worktree is (its record: the window was reloaded). Once everything is shown, that
// pull request's tour opens (tourController.ts); from then on the window is registered: it says so to the other
// windows (windowRegistry.ts, refreshed until it closes, with when it last had the focus), takes the links they hand
// to it (linkRouting.ts), shows its "Pull request" sidebar section and leaves out the author's understanding check.
// What the link that opened it left to say (a notice, edits that conflicted) is said as its tour starts, and diff tabs
// of an older moment are closed.
import * as vscode from 'vscode'
import { hideInReviewWindow } from '../../check/statusItem'
import { shortSha } from '../../core/prLink'
import { log } from '../../platform/host'
import { Ctx, setCtx } from '../../platform/context'
import { fireAndForget } from '../../platform/run'
import { intentOf, takeIntent, type PrIntent } from './intent'
import { showConflicts } from '../open/conflicts'
import { openPrLink, type OpenPrDeps } from '../open/openPr'
import { recordOf, type ReviewStore } from './prRecords'
import { forgetRecent } from './recents'
import { PrView } from '../page/prView'
import { LinkReceiver } from './linkRouting'
import { LINK_TIMINGS, LinksUnderway, repoKeyOf, type OpenWindow, type WindowBus } from './windowRegistry'
import { openFolders } from './openFolders'
import { closeStaleDiffs } from '../tour/diffView'
import { PrTourController, type PrTourPorts } from '../tour/tourController'
import { headOf } from '../tour/tourGit'

/** Why this window was opened, when a pull request link opened it (taken once, at start). */
let pending: PrIntent | undefined

/** The pull request this window was opened for, if any. */
export const pendingPrIntent = (): PrIntent | undefined => pending

export class ReviewWindow implements vscode.Disposable {
  /** The tour of this window's pull request (undefined: the window is on none). */
  current: PrTourController | undefined
  /** The sidebar's "Pull request" section. */
  readonly view: PrView
  /** Everything is shown: a pull request taken now opens its tour at once. */
  private shown = false
  private registered = false
  private heartbeat: NodeJS.Timeout | undefined
  private readonly links: LinkReceiver
  /** The links being opened here (clicked or handed). */
  private readonly underway = new LinksUnderway()
  /** When this window last had the focus (reuse mode switches the review window used last). */
  private focused = 0
  private readonly subs: vscode.Disposable[] = []

  constructor(
    private readonly store: ReviewStore,
    private readonly bus: WindowBus,
    private readonly session: string,
    private readonly ports: PrTourPorts,
    private readonly hosts: OpenPrDeps['hosts'],
  ) {
    this.view = new PrView(() => this.current, () => this.currentRecord())
    this.links = new LinkReceiver(bus, session, this.underway, (query) => openPrLink(query, this.openPrDeps(), true))
    if (vscode.window.state.focused) this.focused = Date.now()
    this.subs.push(vscode.window.onDidChangeWindowState((s) => {
      if (!s.focused) return
      this.focused = Date.now()
      if (this.registered) this.sayOpen()
    }))
  }

  /** The /pr link `query` (clicked, or Open Pull Request…), opened from this window. */
  openLink(query: string): Promise<void> {
    return this.underway.track(() => openPrLink(query, this.openPrDeps()))
  }

  /** What opening a link needs of this window. */
  private openPrDeps(): OpenPrDeps {
    return {
      store: this.store,
      bus: this.bus,
      session: this.session,
      hosts: this.hosts,
      takeHere: (wt) => this.takeHere(wt),
      othersOpening: () => this.underway.others,
      writing: () => (this.current?.writing ? this.current.intent.pr : undefined),
    }
  }

  /** The record of the worktree of this window's pull request (the sidebar's section reads it). */
  private async currentRecord() {
    return this.current ? this.store.read(this.current.intent.worktree) : undefined
  }

  /** The window came back on its worktree without a link (a reload): what the person closed stays closed. */
  private reloaded = false

  /** This window's pull request, when its folder is one's worktree: the intent left for it, else its record. */
  async pullRequestOf(folder: string): Promise<PrIntent | undefined> {
    const taken = await this.take(folder).catch(() => undefined)
    if (taken) return taken
    const rec = await this.fromRecord(folder)
    this.reloaded = !!rec
    return rec
  }

  /** Everything is shown: the tour of `mine` (this window's pull request, if any, once known) opens. */
  async showWhenReady(mine: Promise<PrIntent | undefined>): Promise<void> {
    this.shown = true
    const intent = await mine
    if (intent) await this.showTour(intent, { reload: this.reloaded })
  }

  /** Takes the intent left for `folder`, if any (and keeps what it says of the worktree). */
  private async take(folder: string): Promise<PrIntent | undefined> {
    const intent = await takeIntent(this.store.storage, folder, new Date())
    if (!intent) return undefined
    pending = intent
    log().info(`opened for pull request #${intent.pr} of ${intent.repo} at ${shortSha(intent.head)}`)
    return intent
  }

  /** The pull request of a window reloaded on its worktree (no intent left): from the worktree's record. */
  private async fromRecord(folder: string): Promise<PrIntent | undefined> {
    const r = await this.store.read(folder)
    const head = r && (await headOf(folder))
    if (!r || !head) return undefined
    return { ...intentOf(r, { worktree: folder, head, now: new Date(), fork: r.fork }), worktree: folder }
  }

  /** The worktree is open here already: this window takes the intent and shows the tour itself. */
  private async takeHere(wt: string): Promise<void> {
    const intent = await this.take(wt)
    if (intent && this.shown) await this.showTour(intent)
  }

  /** The tour of `intent`, in place of the last one (`reload`: no link asked for it). */
  private async showTour(intent: PrIntent, o: { reload?: boolean } = {}): Promise<void> {
    this.current?.dispose()
    this.current = new PrTourController(intent, this.ports)
    this.current.onDidChange(() => this.view.refresh())
    await this.register(intent)
    this.announce(intent, this.current.worktree)
    await this.current.start(o)
    this.view.refresh()
  }

  /** What the link that opened this window left to say (offline, commits kept on a branch; edits that conflicted, a
   *  question of their own), and diff tabs of an older moment of the worktree `wt` (as this window has it open)
   *  closed. */
  private announce(intent: PrIntent, wt: string): void {
    if (intent.notice) fireAndForget(vscode.window.showInformationMessage(intent.notice), 'pull request: notice')
    if (intent.conflicts) fireAndForget(showConflicts(wt, intent.conflicts.files), 'pull request: conflicts')
    fireAndForget(closeStaleDiffs(wt), 'pull request: old diffs')
  }

  /** What this window says to the others (its worktree and pull request), once registered. */
  private open: Omit<OpenWindow, 'at' | 'focused'> | undefined

  private sayOpen(): void {
    if (this.open) fireAndForget(this.bus.sayOpen({ ...this.open, at: Date.now(), ...(this.focused ? { focused: this.focused } : {}) }), 'prs: say open')
  }

  /** The worktree's record kept and taken off Open Recent (every time: VS Code adds a folder each time it is opened,
   *  focused or switched to); the first time, the window registers as a review window. */
  async register(intent: PrIntent): Promise<void> {
    await this.store.keep(recordOf(intent, { worktree: intent.worktree, fork: intent.fork, now: new Date() }))
    forgetRecent([intent.worktree, ...openFolders().map((f) => f.uri.fsPath)])
    this.open = { session: this.session, worktree: intent.worktree, repoKey: repoKeyOf(intent), pr: intent.pr }
    if (this.registered) { this.sayOpen(); return }
    this.registered = true
    hideInReviewWindow()
    fireAndForget(setCtx(Ctx.prWindow, true), 'prs: context')
    this.sayOpen()
    this.heartbeat = setInterval(() => this.sayOpen(), LINK_TIMINGS.heartbeatMs)
    this.links.start()
  }

  dispose(): void {
    this.current?.dispose()
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.links.dispose()
    for (const s of this.subs) s.dispose()
    // Said before the window is gone: a link clicked next must not wait for it.
    if (this.registered) this.bus.sayClosedNow(this.session)
  }
}
