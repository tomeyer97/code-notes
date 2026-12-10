// This window as a pull request's review window. Its pull request is the one a link opened it for (the intent left for
// its folder), else the one its worktree is (its record: the window was reloaded). Once everything is shown, that
// pull request's tour opens (tourController.ts); from then on the window is registered: it says so to the other
// windows (windowRegistry.ts, refreshed until it closes, with when it last had the focus), polls for the links they
// hand to it, shows its "Pull request" sidebar section and leaves out the author's understanding check. A handed link
// is taken at once, whatever the last one is still waiting for (a question, an error): the sender never waits on it.
import * as vscode from 'vscode'
import { hideInReviewWindow } from '../../check/statusItem'
import { shortSha } from '../../core/prLink'
import { setCtx } from '../../platform/context'
import { log } from '../../platform/host'
import { fireAndForget } from '../../platform/run'
import { intentOf, takeIntent, type PrIntent } from './intent'
import { openPrLink, type OpenPrDeps } from '../open/openPr'
import { recordOf, type ReviewStore } from './prRecords'
import { forgetRecent } from './recents'
import { PrView } from '../page/prView'
import { HEARTBEAT_MS, repoKeyOf, type OpenWindow } from './windowRegistry'
import { openFolders } from './openFolders'
import { PrTourController, type PrTourPorts } from '../tour/tourController'
import { headOf } from '../tour/tourGit'

/** How often a review window looks for a link handed to it. */
const REQUEST_POLL_MS = 500
/** VS Code adds the window's folder to Open Recent as it opens: taken off after this. */
const RECENT_AFTER_MS = 3000

/** Why this window was opened, when a pull request link opened it (taken once, at start). */
let pending: PrIntent | undefined

/** The pull request this window was opened for, if any. */
export const pendingPrIntent = (): PrIntent | undefined => pending

export class ReviewWindow implements vscode.Disposable {
  /** The tour of this window's pull request (undefined: the window is on none). */
  current: PrTourController | undefined
  /** The sidebar's "Pull request" section. */
  readonly view: PrView
  /** What opening a link needs of this window. */
  readonly deps: OpenPrDeps
  /** Everything is shown: a pull request taken now opens its tour at once. */
  private shown = false
  private registered = false
  private timers: NodeJS.Timeout[] = []
  private polling = false
  /** The handed links being opened here, one after the other. */
  private opening: Promise<void> = Promise.resolve()
  /** When this window last had the focus (reuse mode switches the review window used last). */
  private focused = 0
  private readonly subs: vscode.Disposable[] = []

  constructor(private readonly store: ReviewStore, private readonly session: string, private readonly ports: PrTourPorts, hosts: OpenPrDeps['hosts']) {
    this.view = new PrView(() => this.current, async () => (this.current ? store.read(this.current.intent.worktree) : undefined))
    this.deps = { store, session, hosts, takeHere: (wt) => this.takeHere(wt), writing: () => (this.current?.writing ? this.current.intent.pr : undefined) }
    if (vscode.window.state.focused) this.focused = Date.now()
    this.subs.push(vscode.window.onDidChangeWindowState((s) => {
      if (!s.focused) return
      this.focused = Date.now()
      if (this.registered) this.sayOpen()
    }))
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
    await this.current.start(o)
    this.view.refresh()
  }

  /** What this window says to the others (its worktree and pull request), once registered. */
  private open: Omit<OpenWindow, 'at' | 'focused'> | undefined

  private sayOpen(): void {
    if (this.open) fireAndForget(this.store.sayOpen({ ...this.open, at: Date.now(), ...(this.focused ? { focused: this.focused } : {}) }), 'prs: say open')
  }

  /** The worktree's record kept and taken off Open Recent (every time: VS Code adds a folder each time it is opened,
   *  focused or switched to); the first time, the window registers as a review window. */
  async register(intent: PrIntent): Promise<void> {
    await this.store.keep(recordOf(intent, { worktree: intent.worktree, fork: intent.fork, now: new Date() }))
    forgetRecent([intent.worktree, ...openFolders().map((f) => f.uri.fsPath)], RECENT_AFTER_MS)
    this.open = { session: this.session, worktree: intent.worktree, repoKey: repoKeyOf(intent), pr: intent.pr }
    if (this.registered) { this.sayOpen(); return }
    this.registered = true
    hideInReviewWindow()
    fireAndForget(setCtx('codeNotes.prWindow', true), 'prs: context')
    this.sayOpen()
    this.timers = [setInterval(() => this.sayOpen(), HEARTBEAT_MS), setInterval(() => this.poll(), REQUEST_POLL_MS)]
  }

  /** A link another window handed to this one, if any: taken at once, opened here after the ones before it. */
  poll(): void {
    if (this.polling) return
    this.polling = true
    this.store.takeRequest(this.session)
      .then((r) => {
        if (!r) return
        this.opening = this.opening.then(() => openPrLink(r.query, this.deps, true)).catch((e) => log().warn(`prs: a handed link: ${e}`))
      })
      .catch((e) => log().warn(`prs: a handed link: ${e}`))
      .finally(() => { this.polling = false })
  }

  dispose(): void {
    this.current?.dispose()
    for (const t of this.timers) clearInterval(t)
    for (const s of this.subs) s.dispose()
    // Said before the window is gone: a link clicked next must not wait for it.
    if (this.registered) this.store.sayClosedNow(this.session)
  }
}
