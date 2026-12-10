// The tour in a pull request's window (docs/pr-tours.md, "Where the tour comes from"): the tour found (tourLookup.ts)
// opens at once, walked like a check's tour and never listed with the journeys, with one line under its header (whose
// it is, for which commit, how it stands; Refresh, Write my own, the other tour; Add this tour to the pull request).
// No tour, or "Write my own": the pull request's page (prPage.ts), whose actions come back here as results (a tour
// written opens; a copied prompt's file is watched until the agent's tour is there). The change is marked in the
// editor meanwhile (prContext.ts).
import * as path from 'path'
import * as vscode from 'vscode'
import { definedOnly } from '../core/objects'
import { mapRange } from '../core/prDiffMap'
import { shortSha } from '../core/prLink'
import { canShareTour, withPr, type PrRef } from '../core/prTour'
import type { PrTourPanel } from '../journeys/panel/features/pullRequest'
import { fileOf, type LoadedJourney } from '../journeys/steps'
import type { PrOfferAction, PrTourAction, PrTourInfo } from '../protocol/map'
import { gitOut } from '../platform/git'
import { log } from '../platform/host'
import { readJsonFile } from '../platform/jsonFile'
import { fireAndForget, showError } from '../platform/run'
import { refreshJourney } from '../write/refreshJourney'
import { githubLogins } from './github'
import type { PrIntent } from './intent'
import { savePersonalTour } from './personalTour'
import { PrContext, type PrTourPorts } from './prContext'
import { openExtensionPage, PrPage, type PageResult } from './prPage'
import { openChanges } from './diffView'
import { notInTourLine, refreshed, uncoveredBy } from './refreshTour'
import { planText, shareFailureText, sharedText, shareTour, type SharePlan } from './shareTour'
import { otherLabel, standing, stepsOnChange, type TourStanding } from './tourBar'
import { branchIsHere, committedHere, diffHunks, headOf, type PrDiff } from './tourGit'
import { otherTour, passedOverLine, tourHash, tourTitle, type FoundTour, type LookupResult } from './tourLookup'

export type { PrTourPorts } from './prContext'

type Bar = NonNullable<PrTourInfo['prTour']>
/** Add this tour to the pull request: offered, being added, or not (none, or done). */
type ShareState = Bar['share']

export class PrTourController implements PrTourPanel, vscode.Disposable {
  readonly ctx: PrContext
  /** The tours of the pull request, the one shown, its journey and its line. */
  private tours: LookupResult = { all: [], passedOver: [] }
  private shown: FoundTour | undefined
  private loaded: LoadedJourney | undefined
  private bar: Bar = { by: '' }
  private readonly page: PrPage
  /** The changed files the tour shown leaves out, and the commit they are counted from. */
  private gaps: { from: string; files: string[] } | undefined
  /** After Copy the prompt: the watch for the file the agent writes. */
  private watcher: vscode.Disposable | undefined
  /** The tours, the one shown or its line changed (the sidebar's section follows). */
  private readonly changes = new vscode.EventEmitter<void>()
  readonly onDidChange = this.changes.event

  constructor(intent: PrIntent, ports: PrTourPorts) {
    this.ctx = new PrContext(intent, ports)
    this.page = new PrPage(this.ctx)
  }

  private get ports(): PrTourPorts { return this.ctx.ports }
  private get worktree(): string { return this.ctx.worktree }

  /** The tour shown, if any. */
  get shownTour(): FoundTour | undefined { return this.shown }
  /** The author's tour is there but needs a newer Code Journeys (it is said beside yours, never dropped silently). */
  get newerAuthorTour(): boolean { return this.tours.passedOver.some((p) => p.kind === 'newer' && p.source !== 'personal') }

  /** The pull request's other tour beside the one shown (yours, the author's). */
  get other(): FoundTour | undefined { return this.shown && otherTour(this.shown, this.tours.all) }

  /** The tour of the pull request opened, or its page. */
  async start(): Promise<void> {
    const { notice } = this.ctx.intent
    if (notice) fireAndForget(vscode.window.showInformationMessage(notice), 'pull request: notice')
    this.tours = await this.ctx.lookup()
    for (const p of this.tours.passedOver) log().warn(`pull request #${this.ctx.prNumber}: passed over the ${passedOverLine(p)}`)
    const first = await this.lastShown() ?? this.tours.found
    if (first && (await this.open(first))) return
    await this.showPage({ passedOver: this.tours.passedOver })
  }

  /** The tour the person was reading last time (theirs, or the author's), when it is still there. */
  private async lastShown(): Promise<FoundTour | undefined> {
    const was = (await this.ports.store.read(this.ctx.intent.worktree))?.tour
    return was ? this.tours.all.find((t) => (t.source === 'personal') === (was === 'personal')) : undefined
  }

  /** The tour walked in the panel (step 1, or where it was left); false when it can't be read as a journey. */
  async open(found: FoundTour): Promise<boolean> {
    const folder = this.ctx.folder
    if (!folder) return false
    this.tours = await this.ctx.lookup()
    const now = this.tours.all.find((t) => t.file === found.file) ?? found
    const st = await standing(this.worktree, now, this.ctx.intent.author)
    const of = definedOnly({ source: now.source, ref: now.pr, behind: st.behindText || undefined })
    const branch = this.ctx.intent.branch ?? `pr-${this.ctx.prNumber}`
    const lj = await this.ports.journeys.setTour(folder, vscode.Uri.file(now.file), now.tour, branch, { id: `pr-${this.ctx.prNumber}`, of })
    if (!lj) return false
    this.stopWatching()
    // The pull request's page gives way: the walk decides afresh whether the panel fits beside the code.
    if (this.ports.mapPanel.offering) this.ports.mapPanel.close()
    this.shown = now
    this.loaded = lj
    this.bar = this.barFor(now, st, lj)
    this.gaps = undefined
    await this.reanchor(lj, now, st.head)
    this.ctx.say(`the ${now.source} tour opens (${lj.j.steps.length} step${lj.j.steps.length === 1 ? '' : 's'})`)
    this.changes.fire()
    fireAndForget(this.ports.store.keep({ worktree: this.ctx.intent.worktree, tour: now.source === 'personal' ? 'personal' : 'author' }), 'pull request: the tour shown')
    await this.ports.tour.walkJourney(lj)
    fireAndForget(this.followUp(lj, now), 'pull request: the tour\'s line')
    return true
  }

  /** The line under the tour's header, as far as it is known before the walk. */
  private barFor(now: FoundTour, st: TourStanding, lj: LoadedJourney): Bar {
    return definedOnly({
      by: st.by,
      behind: st.behindText || undefined,
      missed: st.behind?.count ? true : undefined,
      refresh: !!st.behindText || lj.at.some((a) => a.stale),
      // Write my own: only while the person has none (a second run would replace theirs; theirs is the other tour).
      own: now.source !== 'personal' && !this.tours.all.some((t) => t.source === 'personal'),
      other: otherLabel(now, this.tours.all),
      newer: this.newerAuthorTour || undefined,
    })
  }

  /** Steps whose lines new commits rewrote go where git says those lines went (not blank: "can't find these lines"). */
  private async reanchor(lj: LoadedJourney, found: FoundTour, head?: string): Promise<void> {
    const written = found.pr?.head
    const lost = lj.at.flatMap((a, i) => (a.stale ? [i + 1] : []))
    if (!written || !head || written === head || !lost.length) return
    const hunks = await diffHunks(this.worktree, written, head)
    for (const n of lost) {
      const hs = hunks?.get(fileOf(lj, n))
      if (!hs?.length) continue
      const r = mapRange(hs, lj.j.steps[n - 1].range)
      await this.ports.journeys.followTo(lj, n, { start: r.start - 1, end: r.end - 1 })
    }
    if (lost.length) this.ctx.say(`steps ${lost.join(', ')} followed through the new commits`)
  }

  /** What takes longer: the steps on the change, and Add this tour to the pull request. */
  private async followUp(lj: LoadedJourney, found: FoundTour): Promise<void> {
    const diff = await this.ctx.change()
    if (diff) {
      this.bar.changed = await stepsOnChange(this.worktree, diff.from, lj)
      const files = await uncoveredBy(this.worktree, lj, diff.from, 'HEAD')
      if (files?.length && !this.bar.notCovered) {
        this.gaps = { from: diff.from, files }
        this.bar.notCovered = notInTourLine(files)
      }
    }
    const offer = found.source === 'personal' && !!found.pr && (await this.mayShare(found.pr, diff))
    this.setShare(offer ? 'offer' : this.bar.share)
  }

  /** The head branch is in this repository (no fork) and the person is its author: the signed-in GitHub account is
   *  the link's author; not signed in, their git identity wrote a commit of it (the push decides the rest). */
  private async mayShare(pr: PrRef, diff: PrDiff | undefined): Promise<boolean> {
    const { author, branch, fork, head: linked } = this.ctx.intent
    if (!branch || fork) return false
    const head = await headOf(this.worktree)
    const remote = await this.ctx.remote()
    const heads = [pr.head, linked, head].filter((h): h is string => !!h)
    const sameRepo = !!remote && (await branchIsHere(this.worktree, remote, branch, heads))
    const logins = await githubLogins()
    const login = logins.find((l) => l.toLowerCase() === author?.toLowerCase()) ?? logins[0]
    const committed = !login && !!diff && (await committedHere(this.worktree, diff.from))
    return canShareTour(definedOnly({ login, author: author || undefined, sameRepo, committedHere: committed }))
  }

  // ---------- the panel (journeys/panel/features/pullRequest.ts) ----------

  info(lj: LoadedJourney): PrTourInfo['prTour'] {
    return lj.key === this.loaded?.key ? { ...this.bar } : undefined
  }

  /** The header's crumb in this window: over the tour, its pull request's page; over another journey, the tour. */
  back(lj: LoadedJourney): string | undefined {
    if (!this.loaded) return undefined
    return lj.key === this.loaded.key ? `‹ PR #${this.ctx.prNumber}` : `‹ PR #${this.ctx.prNumber} tour`
  }

  act(lj: LoadedJourney, action: PrTourAction): void {
    if (action === 'back') {
      const to = lj.key === this.loaded?.key ? this.showPage({ passedOver: this.tours.passedOver }) : this.show()
      fireAndForget(to, 'pull request: back')
      return
    }
    if (lj.key !== this.loaded?.key) return
    const run = {
      missed: () => this.showMissed(),
      uncovered: () => this.showGaps(),
      update: () => openExtensionPage(this.ctx.ports.extensionId),
      refresh: () => this.refresh(lj),
      own: () => this.showPage({ asked: true, passedOver: [] }),
      other: () => this.openOther(),
      share: () => this.share(lj),
    }[action]
    fireAndForget(run(), `pull request: ${action}`, 'toast')
  }

  /** What the tour shown doesn't cover: the change from the commit it was written for to the worktree's head. */
  private async showMissed(): Promise<void> {
    const written = this.shown?.pr?.head
    const head = await headOf(this.worktree)
    if (written && head && written !== head) await openChanges(this.worktree, written, head, this.ctx.prNumber)
  }

  /** The changed files the tour leaves out, in one diff editor (from the merge base, or after a Refresh from the commit
   *  it was written for). */
  private async showGaps(): Promise<void> {
    const head = await headOf(this.worktree)
    if (this.gaps && head) await openChanges(this.worktree, this.gaps.from, head, this.ctx.prNumber, this.gaps.files)
  }

  /** The other tour of the pull request (yours, the author's). */
  async openOther(): Promise<void> {
    const other = this.other
    if (other) await this.open(other)
  }

  /** Shows the tour again, or the page when there is none (the sidebar, Show the PR Tour, the status item). */
  async show(): Promise<void> {
    if (this.shown && (await this.open(this.shown))) return
    await this.start()
  }

  // ---------- the palette's PR tour commands ----------

  /** Write a Tour of This PR: the page, asked for (the offer even for a small change), writing at once. */
  async writeOwn(): Promise<void> {
    await this.showPage({ asked: true, passedOver: this.tours.passedOver })
    await this.pageAction('write')
  }

  /** Refresh the PR Tour: the tour shown refreshed (a shared one copied first); none shown: it is shown. */
  async refreshShown(): Promise<void> {
    if (this.loaded && this.shown) await this.refresh(this.loaded)
    else await this.show()
  }

  /** Close the PR Tour: its walk ends (its place kept) and the panel closes. */
  async close(): Promise<void> {
    if (this.ports.tour.touring()) await this.ports.tour.endJourney()
    this.ports.mapPanel.close()
  }

  // ---------- the page ----------

  /** The pull request's page in the panel (`asked`: "Write my own"), with the way back to the tour that was shown; its
   *  walk ends first (its place kept), so the step card and the status item don't speak for a tour that is not shown. */
  private async showPage(o: { asked?: boolean; passedOver: LookupResult['passedOver'] }): Promise<void> {
    const back = this.shown && `‹ ${tourTitle(this.shown)}`
    if (back && this.ports.tour.touring()) await this.ports.tour.endJourney()
    const offer = await this.page.build({ ...o, back })
    this.ports.mapPanel.showOffer(offer, (a, p) => fireAndForget(this.pageAction(a, p), `pull request: ${a}`, 'toast'))
    await this.page.openSmallChange({ ...o, back })
  }

  /** A button of the page, and what it led to: a tour written opens (one that can't be walked: Try again offered); a
   *  copied prompt's file is watched. */
  private async pageAction(a: PrOfferAction, p?: string): Promise<void> {
    let r: PageResult = (await this.page.act(a, p)) ?? undefined
    while (r) {
      if (r.kind === 'copied') return this.watchFor(r.file)
      if (r.kind === 'back') return this.show()
      if (r.tour && (await this.open(r.tour))) return
      r = (await this.page.tryAgain('it could not be read')) ? await this.page.write() : undefined
    }
  }

  /** Watches `file` (the copied prompt's output); when a usable tour is there, it opens. */
  private watchFor(file: string): void {
    if (this.watcher) return
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), path.basename(file)))
    const seen = () => fireAndForget(this.openWritten(), 'pull request: the copied prompt\'s tour')
    this.watcher = vscode.Disposable.from(w, w.onDidCreate(seen), w.onDidChange(seen))
  }

  /** The agent saved the tour: it opens (one still being written, or broken, waits for the next save). */
  private async openWritten(): Promise<void> {
    const r = await this.ctx.lookup()
    const mine = r.all.find((t) => t.source === 'personal')
    if (mine) await this.open(mine)
    else if (r.passedOver.length) this.ctx.say(`not yet a tour: ${r.passedOver.map((x) => x.why).join('; ')}`)
  }

  private stopWatching(): void {
    this.watcher?.dispose()
    this.watcher = undefined
  }

  // ---------- Refresh ----------

  /**
   * Refresh (any tour): a shared tour is copied first (the copy, beside the person's own tour, stands in for it; their
   * own tour is never touched). Steps out of date are rewritten (Refresh Journey's run); then the new commits are
   * compared with the steps: changes no step covers are listed (the tour is not called current), else the tour is
   * marked as written for today's head.
   */
  private async refresh(lj: LoadedJourney): Promise<void> {
    const head = await headOf(this.worktree)
    if (!head || !this.shown) return
    const own = this.shown.source === 'personal' || this.shown.copy ? lj : await this.makeCopy(this.shown)
    if (own) await this.refreshOwn(own, head)
  }

  /** The shared tour copied (its copy records which tour it is of), and opened; its journey (undefined: it could not
   *  be opened). */
  private async makeCopy(shared: FoundTour): Promise<LoadedJourney | undefined> {
    const ref = { ...this.ctx.ref, head: shared.pr?.head ?? this.ctx.intent.head }
    await savePersonalTour(this.ctx.copyFile, { ...withPr(shared.tour, ref), copyOf: tourHash(shared.tour) })
    this.ctx.say('the shared tour is copied, to refresh (your own tour stays as it is)')
    return (await this.openFile(this.ctx.copyFile)) ? this.loaded : undefined
  }

  /** The tour kept in `file` (yours, or your copy of the author's) opened again; false when it can't be walked. */
  private async openFile(file: string): Promise<boolean> {
    const t = (await this.ctx.lookup()).all.find((x) => x.file === file)
    return !!t && (await this.open(t))
  }

  /** A tour of the person's (their own, or their copy of the author's) refreshed for the worktree's `head`. */
  private async refreshOwn(lj: LoadedJourney, head: string): Promise<void> {
    const shown = this.shown
    if (!shown) return
    if (lj.at.some((a) => a.stale) && !(await refreshJourney(lj.key))) return
    const raw = await readJsonFile(lj.uri.fsPath)
    if (!raw || typeof raw !== 'object' || !shown.pr) return
    const r = await refreshed({ wt: this.worktree, lj: this.loaded ?? lj, written: shown.pr.head, head })
    if (r.notCovered) {
      this.bar.notCovered = r.notCovered
      this.gaps = r.files && { from: shown.pr.head, files: r.files }
      this.ctx.say(`refresh: ${r.notCovered}`)
      this.ports.mapPanel.update()
      return
    }
    await savePersonalTour(lj.uri.fsPath, withPr(raw as Record<string, unknown>, { ...shown.pr, head }))
    this.ctx.say(`the tour is now written for ${shortSha(head)}`)
    await this.openFile(lj.uri.fsPath)
  }

  // ---------- Add this tour to the pull request ----------

  private setShare(s: ShareState): void {
    this.bar.share = s
    this.ports.mapPanel.update()
    this.changes.fire()
  }

  /** What adding the tour needs: its pull request, the head branch, the remote and the tour file's JSON; undefined
   *  when one of them is missing. */
  private async shareInputs(lj: LoadedJourney): Promise<{ ref: PrRef; branch: string; remote: string; tour: Record<string, unknown> } | undefined> {
    const ref = lj.pr?.ref, branch = this.ctx.intent.branch
    const remote = await this.ctx.remote()
    const tour = await readJsonFile(lj.uri.fsPath)
    if (!ref || !branch || !remote || !tour || typeof tour !== 'object') return undefined
    return { ref, branch, remote, tour: tour as Record<string, unknown> }
  }

  /** Add this tour to the pull request: confirmed, committed on its branch with who shared it, and pushed
   *  (shareTour.ts). */
  private async share(lj: LoadedJourney): Promise<void> {
    const inputs = await this.shareInputs(lj)
    if (!inputs || this.bar.share !== 'offer') return
    const { branch } = inputs
    this.setShare('sharing')
    let refreshFirst = false
    const confirm = async (p: SharePlan) => {
      const a = await this.confirmShare(p)
      refreshFirst = a === 'refresh'
      return a === 'yes'
    }
    const r = await shareTour({ ...inputs, wt: this.worktree, now: new Date(), sharedBy: await this.sharer(), confirm })
    this.setShare(r.ok ? undefined : 'offer')
    if (r.ok) {
      this.ctx.say(`tour added: ${r.file} in ${shortSha(r.commit)} (${r.where}), pushed to ${branch}`)
      fireAndForget(vscode.window.showInformationMessage(sharedText(this.ctx.prNumber, branch, r.where)), 'pull request: shared')
    } else if (r.step !== 'cancelled') {
      log().error(`pull request #${this.ctx.prNumber}: adding the tour failed at ${r.step}: ${r.detail}`)
      fireAndForget(showError(shareFailureText(r, branch)), 'pull request: share failed')
    } else if (refreshFirst) await this.refresh(lj)
  }

  /** Who shares the tour, for its credit: the GitHub account VS Code is signed in with (the pull request's author's
   *  first), else the git name. */
  private async sharer(): Promise<string | undefined> {
    const logins = await githubLogins()
    const author = this.ctx.intent.author?.toLowerCase()
    return logins.find((l) => l.toLowerCase() === author) ?? logins[0] ?? (await gitOut(this.worktree, ['config', 'user.name']))
  }

  /** One modal: what adding the tour does to the branch; a tour behind its head says so first (Refresh First). */
  private async confirmShare(p: SharePlan): Promise<'yes' | 'refresh' | undefined> {
    const yes = 'Add to Pull Request', first = 'Refresh First'
    const q = `Add this tour to pull request #${this.ctx.prNumber}?`
    const behind = this.bar.behind ? `This tour is ${this.bar.behind}${this.bar.notCovered ? ' and misses new changes' : ''}: reviewers get it as it is. ` : ''
    const a = await vscode.window.showInformationMessage(q, { modal: true, detail: `${behind}${planText(p)}` }, yes, ...(behind ? [first] : []))
    return a === yes ? 'yes' : a === first ? 'refresh' : undefined
  }

  dispose(): void {
    this.stopWatching()
    this.changes.dispose()
    this.ctx.dispose()
  }
}
