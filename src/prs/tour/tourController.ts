// The tour in a pull request's window (docs/pr-tours.md, "Where the tour comes from"): the tour found (tourLookup.ts)
// opens at once, walked like a check's tour and never listed with the journeys, with one line under its header (whose
// it is, for which commit, how it stands; Refresh, Write my own, the other tour; Add this tour to the pull request).
// No tour, or "Write my own": the pull request's page (prPage.ts). Every button of the panel, the line's and the
// page's, is in one table here (`actions`). Refresh is refreshTour.ts'; the watch for a copied prompt's tour,
// promptWatch.ts'; Add this tour to the pull request, shareFlow.ts'. The change is marked in the editor meanwhile
// (prContext.ts). A tour the person closed stays closed over a reload (its record says so) until it is asked for; the
// palette's tour commands are offered only while the pull request has a tour (codeNotes.prHasTour).
import * as vscode from 'vscode'
import { definedOnly } from '../../core/objects'
import { mapRange } from '../../core/prDiffMap'
import { writtenFor } from '../../core/prTourLookup'
import { plural } from '../../core/text'
import type { PrTourPanel } from '../../journeys/panel/features/pullRequest'
import { fileOf, type LoadedJourney } from '../../journeys/steps'
import type { PrOfferAction, PrTourAction, PrTourInfo } from '../../protocol/map'
import { Cmd } from '../../platform/commands'
import { setCtx } from '../../platform/context'
import { log } from '../../platform/host'
import { fireAndForget, showError } from '../../platform/run'
import { showConflicts } from '../cleanup/restoreKept'
import { outdatedSteps } from './outOfDate'
import { refreshJourney } from '../../write/refreshJourney'
import { closeStaleDiffs, openChanges, openDiffAt } from './diffView'
import { ADD_STEPS_ESTIMATE, addStepsChange, addStepsTarget } from './addSteps'
import { writePrTour } from '../page/writePrTour'
import { shortSha } from '../../core/prLink'
import type { PrIntent } from '../window/intent'
import { hasOwn, isOwn, isRecorded, recordedTour } from './ownTour'
import { PrContext, type ChangedFileDiff, type PrTourPorts } from './prContext'
import { PrPage } from '../page/prPage'
import { PromptWatch } from './promptWatch'
import { TourFileWatch } from './tourFileWatch'
import { notInTourLine, refreshTour, uncoveredBy, type RefreshDeps, type TourGaps } from './refreshTour'
import { removeThisWorktree } from '../cleanup/removeCommand'
import { githubName } from '../github'
import { mayShare, shareFlow } from '../share/shareFlow'
import { newCommits, otherLabel, standing, stepsOnChange, type TourStanding } from './tourBar'
import { diffHunks, headOf } from './tourGit'
import { otherTour, passedOverLine, sameTour, tourTitle, type FoundTour, type LookupResult } from './tourLookup'
import { tourCredit } from '../../core/prTour'

export type { PrTourPorts } from './prContext'

type Bar = NonNullable<PrTourInfo['prTour']>
type ShareState = Bar['share']

/** A button of the panel: on the tour's line, or on the pull request's page. */
type PrAction = PrTourAction | PrOfferAction

/** What a button acts on: the journey of the tour shown (the line's buttons), the file it names (the page's). */
interface ActionArgs { lj?: LoadedJourney; path?: string }

export class PrTourController implements PrTourPanel, vscode.Disposable {
  private readonly ctx: PrContext
  /** The tours of the pull request, the one shown, its journey and its line. */
  private tours: LookupResult = { all: [], passedOver: [] }
  private shown: FoundTour | undefined
  private loaded: LoadedJourney | undefined
  private bar: Bar = { by: '' }
  /** The changed files the tour shown leaves out, and the commit they are counted from. */
  private gaps: TourGaps | undefined
  private readonly page: PrPage
  /** After Copy the prompt: the watch for the file the agent writes. */
  private readonly prompt: PromptWatch
  /** The person's own tour files, watched (one that turns unreadable is said at once). */
  private readonly files: TourFileWatch
  private readonly refreshDeps: RefreshDeps
  /** The tours, the one shown or its line changed (the sidebar's section follows). */
  private readonly changes = new vscode.EventEmitter<void>()
  readonly onDidChange = this.changes.event

  constructor(intent: PrIntent, ports: PrTourPorts) {
    this.ctx = new PrContext(intent, ports)
    this.page = new PrPage(this.ctx, (t) => this.open(t))
    this.prompt = new PromptWatch(this.ctx, (t) => this.open(t))
    this.files = new TourFileWatch(this.ctx, () => this.changes.fire(), () => this.prompt.watching)
    this.refreshDeps = this.forRefresh()
  }

  private get ports(): PrTourPorts { return this.ctx.ports }

  /** The pull request, as the window was opened for it. */
  get intent(): PrIntent { return this.ctx.intent }
  /** The worktree's path, as this window has it open. */
  get worktree(): string { return this.ctx.worktree }
  /** The changed files with their diffs (the sidebar's rows). */
  changedFiles(): Promise<ChangedFileDiff[]> { return this.ctx.changedFiles() }

  /** The tour shown, if any. */
  get shownTour(): FoundTour | undefined { return this.shown }
  /** The author's tour is there but needs a newer Code Journeys (it is said beside yours, never dropped silently). */
  get newerAuthorTour(): boolean { return this.tours.passedOver.some((p) => p.kind === 'newer' && !isOwn(p)) }

  /** The author's tour is there but can't be read (beside your own tour: said, never dropped silently). */
  get brokenAuthorTour(): boolean { return this.tours.passedOver.some((p) => p.kind === 'broken' && !isOwn(p)) }
  /** Every tour of the pull request found. */
  get allTours(): readonly FoundTour[] { return this.tours.all }

  /** The pull request's other tour beside the one shown (yours, the author's). */
  get other(): FoundTour | undefined { return this.shown && otherTour(this.shown, this.tours.all) }

  /** A tour of this pull request is being written here (switching the window away would stop it). */
  get writing(): boolean { return this.page.writing }

  /** The tour of the pull request opened, or its page. `reload`: the window came back on its worktree (no link): a
   *  tour the person closed stays closed. */
  async start(o: { reload?: boolean } = {}): Promise<void> {
    const { notice, conflicts } = this.ctx.intent
    if (notice) fireAndForget(vscode.window.showInformationMessage(notice), 'pull request: notice')
    if (conflicts) fireAndForget(showConflicts(this.worktree, conflicts.files), 'pull request: conflicts')
    fireAndForget(closeStaleDiffs(this.worktree), 'pull request: old diffs')
    this.tours = await this.ctx.lookup()
    this.sayHasTour()
    for (const p of this.tours.passedOver) log().warn(`pull request #${this.ctx.prNumber}: passed over the ${passedOverLine(p)}`)
    const rec = await this.ports.store.read(this.ctx.intent.worktree)
    if (o.reload && rec?.closed) { this.ctx.say('the tour stays closed (closed before the reload)'); return }
    if (rec?.closed) await this.setClosed(false)
    const first = await this.lastShown() ?? this.tours.found
    if (first && (await this.open(first))) return
    await this.showPage({ passedOver: this.tours.passedOver })
  }

  /** The palette offers Show / Refresh / Close the PR Tour only while there is a tour. */
  private sayHasTour(): void {
    fireAndForget(setCtx('codeNotes.prHasTour', this.tours.all.length > 0), 'pull request: context')
  }

  /** The person closed the tour (or asked for it again): kept in the record, so a reload keeps it that way. */
  private setClosed(closed: boolean): Promise<unknown> {
    return this.ports.store.keep({ worktree: this.ctx.intent.worktree, closed })
  }

  /** The tour the person was reading last time (theirs, or the author's), when it is still there. */
  private async lastShown(): Promise<FoundTour | undefined> {
    const was = (await this.ports.store.read(this.ctx.intent.worktree))?.tour
    return was ? this.tours.all.find((t) => isRecorded(t, was)) : undefined
  }

  /** The tour walked in the panel (step 1, or where it was left); false when it can't be read as a journey. */
  async open(found: FoundTour): Promise<boolean> {
    const folder = this.ctx.folder
    if (!folder) return false
    this.tours = await this.ctx.lookup()
    this.sayHasTour()
    // Its file can't be read now: never the stale tour from memory (the page says what is wrong).
    if (this.tours.passedOver.some((p) => p.file === found.file)) return false
    const now = this.tours.all.find((t) => t.file === found.file) ?? found
    const st = await standing(this.worktree, now, await this.credit(now))
    const lj = await this.load(folder, now, st)
    if (!lj) return false
    this.become(now, st, lj)
    await this.walk(lj, now, st)
    return true
  }

  /** Whose `t` is when the tour doesn't say who shared it: the pull request's author, by their GitHub name when known
   *  (core/prTour.ts tourCredit, as the PR comment says it). */
  private async credit(t: FoundTour): Promise<{ author?: string; authorName?: string }> {
    const { author, host } = this.ctx.intent
    if (isOwn(t) || t.sharedBy || !author) return {}
    const authorName = await githubName(author, host)
    return authorName ? { author, authorName } : { author }
  }

  /** The tour as the panel's journey, with what its line says before the walk (whose, which commit, how far behind);
   *  undefined when it can't be read as a journey. */
  private load(folder: vscode.WorkspaceFolder, now: FoundTour, st: TourStanding): Promise<LoadedJourney | undefined> {
    const id = this.ctx.journeyId
    const of = definedOnly({ source: now.source, ref: now.pr, behind: st.behindText || undefined, short: st.short || undefined })
    return this.ports.journeys.setTour(folder, vscode.Uri.file(now.file), now.tour, this.ctx.intent.branch ?? id, { id, of })
  }

  /** `now` is the tour shown: the watch for a copied prompt's tour ends, the page gives way, its line is worked out. */
  private become(now: FoundTour, st: TourStanding, lj: LoadedJourney): void {
    this.prompt.stop()
    // The pull request's page gives way: the walk decides afresh whether the panel fits beside the code.
    if (this.ports.mapPanel.offering) this.ports.mapPanel.close()
    this.shown = now
    this.loaded = lj
    this.bar = this.barFor(now, st, lj)
    this.gaps = undefined
  }

  /** Its steps followed through new commits, the record told which tour is shown, the walk; then what takes longer. */
  private async walk(lj: LoadedJourney, now: FoundTour, st: TourStanding): Promise<void> {
    await this.reanchor(lj, now, st.head)
    this.ctx.say(`the ${now.source} tour opens (${plural(lj.j.steps.length, 'step')})`)
    this.changes.fire()
    fireAndForget(this.ports.store.keep({ worktree: this.ctx.intent.worktree, tour: recordedTour(now) }), 'pull request: the tour shown')
    await this.ports.tour.walkJourney(lj)
    // The same tour shown again (an update in this window): its walk goes on, the status item says how it stands now.
    this.ports.tour.statusChanged()
    fireAndForget(this.followUp(lj, now), 'pull request: the tour\'s line')
  }

  /** The line under the tour's header, as far as it is known before the walk. */
  private barFor(now: FoundTour, st: TourStanding, lj: LoadedJourney): Bar {
    return definedOnly({
      by: st.by,
      behind: st.behindText || undefined,
      missed: st.behind?.count ? true : undefined,
      // Behind by new commits: the agent adds steps for them (a Refresh would only re-anchor). Refresh: steps that lost
      // their lines, or a tour whose commit was rewritten.
      addSteps: st.behind?.count ? { estimate: ADD_STEPS_ESTIMATE } : undefined,
      refresh: (!!st.behindText && !st.behind?.count) || lj.at.some((a) => a.stale),
      // Write my own: only while the person has none (a second run would replace theirs; theirs is the other tour).
      own: !isOwn(now) && !hasOwn(this.tours.all),
      other: otherLabel(now, this.tours.all),
      newer: this.newerAuthorTour || undefined,
      broken: (!this.newerAuthorTour && this.brokenAuthorTour && !otherTour(now, this.tours.all)) || undefined,
    })
  }

  /** Out of date, once: the steps whose lines the commits since the tour's own commit changed (outOfDate.ts). Steps
   *  not found go where git says their lines are now (not blank: "can't find these lines"); in a file nobody changed
   *  since, that is where the tour put them. */
  private async reanchor(lj: LoadedJourney, found: FoundTour, head?: string): Promise<void> {
    const since = newCommits(writtenFor(found), head)
    const changed = since ? await diffHunks(this.worktree, since.from, since.to) : new Map()
    if (lj.pr && changed) {
      lj.pr.outOfDate = outdatedSteps(changed, lj.j.steps.map((s) => ({ file: s.file, ...s.range })))
      this.ports.mapPanel.update()
    }
    const lost = lj.at.flatMap((a, i) => (a.stale ? [i + 1] : []))
    if (!since || !lost.length) return
    // To the working tree: the reader's own edits move lines too.
    const now = await diffHunks(this.worktree, since.from)
    if (!now) return
    for (const n of lost) {
      const r = mapRange(now.get(fileOf(lj, n)) ?? [], lj.j.steps[n - 1].range)
      await this.ports.journeys.followTo(lj, n, { start: r.start - 1, end: r.end - 1 })
    }
    this.ctx.say(`steps ${lost.join(', ')} followed through the new commits`)
  }

  /** What takes longer: the steps on the change, and Add this tour to the pull request. */
  private async followUp(lj: LoadedJourney, found: FoundTour): Promise<void> {
    const diff = await this.ctx.change()
    if (diff) {
      this.bar.changed = await stepsOnChange(this.worktree, diff.from, lj)
      const gaps = await uncoveredBy(this.worktree, lj, diff.from, 'HEAD')
      if (gaps?.length && !this.bar.notCovered) {
        this.gaps = { from: diff.from, gaps }
        this.bar.notCovered = notInTourLine(gaps, 'opened')
      }
    }
    // Shared already (the branch has this very tour): nothing to offer.
    const offer = isOwn(found) && !!found.pr && !this.onBranch(found) && (await mayShare(this.ctx, found.pr, diff))
    this.setShare(offer ? 'offer' : this.bar.share)
  }

  /** The author's tour on the branch is this very tour (the person shared it): same title and steps. */
  private onBranch(own: FoundTour): boolean {
    return this.tours.all.some((t) => !isOwn(t) && !t.copy && sameTour(t.tour, own.tour))
  }

  /** The tour on the branch that sharing would replace, by whose it is ("Bob Martins's tour"); none: undefined. */
  private replaces(): string | undefined {
    const t = this.tours.all.find((x) => x.source === 'shared')
    if (!t) return undefined
    const name = tourCredit({ sharedBy: t.sharedBy, author: this.ctx.intent.author })
    return name ? `${name}'s tour` : 'the tour shared before'
  }

  // ---------- the panel (journeys/panel/features/pullRequest.ts) and its buttons ----------

  info(lj: LoadedJourney): PrTourInfo['prTour'] {
    return lj.key === this.loaded?.key ? { ...this.bar } : undefined
  }

  /** The header's crumb in this window: over the tour, its pull request's page; over another journey, the tour. */
  back(lj: LoadedJourney): string | undefined {
    if (!this.loaded) return undefined
    return lj.key === this.loaded.key ? `‹ PR #${this.ctx.prNumber}` : `‹ PR #${this.ctx.prNumber} tour`
  }

  /** A button of the tour's line (over another journey, only the way back to the tour is there). */
  act(lj: LoadedJourney, action: PrTourAction): void {
    if (action !== 'back' && lj.key !== this.loaded?.key) return
    this.run(action, { lj })
  }

  /** A button of the panel, the tour's line's or the page's, as `actions` says. */
  private run(action: PrAction, args: ActionArgs): void {
    // The way back fails in the log only; any other button's failure is shown.
    fireAndForget(this.actions[action](args), `pull request: ${action}`, action === 'back' ? undefined : 'toast')
  }

  /** What each button of the panel does. */
  private readonly actions: Record<PrAction, (a: ActionArgs) => Promise<unknown>> = {
    // The tour's line. Back: over the tour, its page; over another journey, the tour.
    back: ({ lj }) => (lj?.key === this.loaded?.key ? this.showPage({ passedOver: this.tours.passedOver }) : this.show()),
    missed: () => this.showChanges(this.shown && writtenFor(this.shown)),
    uncovered: () => this.showGap(),
    addSteps: () => this.addSteps(),
    refresh: async ({ lj }) => lj && this.refresh(lj),
    own: () => this.showPage({ asked: true, passedOver: [] }),
    other: () => this.openOther(),
    share: async ({ lj }) => lj && shareFlow(lj, {
      ctx: this.ctx, bar: this.bar, setShare: (st) => this.setShare(st), replaces: this.replaces(),
      refresh: () => (this.bar.addSteps ? this.addSteps() : this.refresh(lj)),
    }),
    // Both: a tour needs a newer Code Journeys (its page in the Extensions view).
    update: async () => { await vscode.commands.executeCommand('extension.open', this.ports.extensionId) },
    // The page. Its way back: the tour that was shown.
    tour: () => this.show(),
    write: () => this.page.write(),
    copy: async () => {
      const file = await this.page.copy()
      if (file) this.prompt.watch(file)
    },
    diff: ({ path }) => this.page.openChangedFile(path),
    files: () => this.page.pickFile(),
    openFile: () => this.page.openBroken(this.tours.passedOver),
    signin: () => this.page.signIn(),
    remove: () => removeThisWorktree(this.worktree, this.ports.store),
  }

  /** The change from `from` (the commit the tour was written for, or where the files it leaves out are counted from) to
   *  the worktree's head, in one diff editor; `files`: only those. */
  private async showChanges(from: string | undefined, files?: readonly string[]): Promise<void> {
    const since = newCommits(from, await headOf(this.worktree))
    if (since) await openChanges(this.worktree, since.from, since.to, this.ctx.prNumber, files)
  }

  /** The first change no step covers, in its diff (from where the gaps are counted to the head), at its line. */
  private async showGap(): Promise<void> {
    const g = this.gaps
    const head = await headOf(this.worktree)
    if (g?.gaps[0] && head) await openDiffAt(this.worktree, g.from, head, g.gaps[0], this.ctx.prNumber)
  }

  /** Add steps for the new changes (addSteps.ts): the agent's run; the tour it wrote opens (yours, or your copy of the
   *  author's), no longer behind. A failure says so, with Try again. */
  private async addSteps(): Promise<void> {
    const shown = this.shown, folder = this.ctx.folder
    if (!shown || !folder || this.bar.addSteps?.adding) return
    for (;;) {
      this.setAddSteps(true)
      const outcome = await this.runAddSteps(shown, folder)
      this.setAddSteps(false)
      if (outcome === undefined) return
      this.ctx.say(`the steps were not added: ${outcome}`)
      if (!(await showError('Couldn\'t add the steps.', 'Try again'))) return
    }
  }

  /** One run: undefined when it is over (the tour opened, or nothing to run), else why it failed. */
  private async runAddSteps(shown: FoundTour, folder: vscode.WorkspaceFolder): Promise<string | undefined> {
    const diff = await this.ctx.change()
    const head = await headOf(this.worktree)
    const change = diff && head ? addStepsChange(shown, diff, { ...this.ctx.ref, head }) : undefined
    if (!change || !head) return undefined
    const target = addStepsTarget(shown, this.ctx)
    this.ctx.say(`adding steps for the new commits (${shortSha(change.since!.commit)}..${shortSha(head)}) to ${isOwn(shown) ? 'your tour' : 'your copy of the author\'s tour'}`)
    const out = await writePrTour(folder, change, target.file, this.page.skillFolder(), target.keep)
    if (out.kind === 'failed') return out.why
    if (out.kind !== 'written') return undefined
    const t = (await this.ctx.lookup()).all.find((x) => x.file === target.file)
    return t && (await this.open(t)) ? undefined : 'the tour could not be read'
  }

  private setAddSteps(adding: boolean): void {
    if (!this.bar.addSteps) return
    this.bar.addSteps = { estimate: ADD_STEPS_ESTIMATE, ...(adding ? { adding } : {}) }
    this.ports.mapPanel.update()
  }

  /** The other tour of the pull request (yours, the author's). */
  async openOther(): Promise<void> {
    const other = this.other
    if (other) await this.open(other)
  }

  /** Shows the tour again, or the page when there is none (the sidebar, Show the PR Tour, the status item): asked for,
   *  so the panel shows even in a narrow window (as the map's own key does). */
  async show(): Promise<void> {
    await this.setClosed(false)
    if (this.shown && (await this.open(this.shown))) {
      if (!this.ports.mapPanel.journey) await vscode.commands.executeCommand(Cmd.showMap)
      return
    }
    await this.start()
  }

  // ---------- the palette's PR tour commands ----------

  /** Write a Tour of This PR: the page, asked for (the offer even for a small change), writing at once. */
  async writeOwn(): Promise<void> {
    await this.showPage({ asked: true, passedOver: this.tours.passedOver })
    await this.page.write()
  }

  /** Refresh the PR Tour: the tour shown refreshed (a shared one copied first); none shown: it is shown. */
  async refreshShown(): Promise<void> {
    if (this.loaded && this.shown) await this.refresh(this.loaded)
    else await this.show()
  }

  /** Close the PR Tour: its walk ends (its place kept) and the panel closes, also after a reload. */
  async close(): Promise<void> {
    if (this.ports.tour.touring()) await this.ports.tour.endJourney()
    this.ports.mapPanel.close()
    await this.setClosed(true)
  }

  // ---------- the page, Refresh, Add this tour to the pull request ----------

  /** The pull request's page in the panel (`asked`: "Write my own"), with the way back to the tour that was shown; its
   *  walk ends first (its place kept), so the step card and the status item don't speak for a tour that is not shown. */
  private async showPage(o: { asked?: boolean; passedOver: LookupResult['passedOver'] }): Promise<void> {
    const back = this.shown && `‹ ${tourTitle(this.shown, this.tours.all)}`
    if (back && this.ports.tour.touring()) await this.ports.tour.endJourney()
    const offer = await this.page.build({ ...o, back })
    this.ports.mapPanel.showOffer(offer, (a, path) => this.run(a, { path }))
    await this.page.openSmallChange({ ...o, back })
  }

  /** Refresh (refreshTour.ts) of the tour shown, `lj`. */
  private refresh(lj: LoadedJourney): Promise<void> {
    return refreshTour(lj, this.refreshDeps)
  }

  /** What Refresh needs of this window's tour. */
  private forRefresh(): RefreshDeps {
    return {
      ctx: this.ctx,
      shown: () => this.shown,
      loaded: () => this.loaded,
      openFile: async (file) => {
        const t = (await this.ctx.lookup()).all.find((x) => x.file === file)
        return t && (await this.open(t)) ? this.loaded : undefined
      },
      rewrite: async (key) => !!(await refreshJourney(key)),
      notCovered: (line, gaps) => {
        this.bar.notCovered = line
        this.gaps = gaps
        this.ports.mapPanel.update()
      },
    }
  }

  private setShare(s: ShareState): void {
    this.bar.share = s
    this.ports.mapPanel.update()
    this.changes.fire()
  }

  dispose(): void {
    this.files.dispose()
    this.prompt.dispose()
    this.changes.dispose()
    this.ctx.dispose()
  }
}
