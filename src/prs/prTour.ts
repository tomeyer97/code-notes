// The tour in a pull request's window (docs/pr-tours.md, "Where the tour comes from"): the tour found (tourLookup.ts)
// opens at once, walked like a check's tour and never listed with the journeys, with one line under its header (whose
// it is, for which commit, how it stands; Refresh, Write my own, the other tour; Add this tour to the pull request).
// No tour, or "Write my own": the pull request's page (prPage.ts). The change is marked in the editor meanwhile.
import * as vscode from 'vscode'
import { mapRange } from '../core/prDiffMap'
import { shortSha } from '../core/prLink'
import { canShareTour, withPr, type PrRef } from '../core/prTour'
import type { Journeys } from '../journeys/journeys'
import type { MapPanel } from '../journeys/mapPanel'
import type { PrTourPanel } from '../journeys/panel/features/prTour'
import { fileOf, type LoadedJourney } from '../journeys/steps'
import type { PrTourAction, PrTourInfo } from '../protocol/map'
import type { TourApi } from '../tour/api'
import { log } from '../platform/host'
import { readJsonFile } from '../platform/jsonFile'
import { fireAndForget, showError } from '../platform/run'
import { refreshJourney } from '../write/refreshJourney'
import { ChangeMarks } from './changeMarks'
import { realPath } from './cloneGit'
import { githubLogins } from './github'
import type { PrIntent } from './intent'
import { savePersonalTour } from './personalTour'
import type { ReviewStore } from './prRecords'
import { PrPage } from './prPage'
import { refreshed } from './refreshTour'
import { planText, refusalText, sharedText, shareTour, type SharePlan } from './shareTour'
import { otherLabel, standing, stepsOnChange } from './tourBar'
import { branchIsHere, committedHere, diffHunks, headOf, prDiff, remoteOf, type PrDiff } from './tourGit'
import { findPrTour, passedOverLine, personalTourFile, type FoundTour, type LookupResult } from './tourLookup'

/** What the tour needs of the other features, and where it keeps its files. */
export interface PrTourPorts {
  journeys: Pick<Journeys, 'setTour' | 'followTo'>
  mapPanel: Pick<MapPanel, 'showOffer' | 'updateOffer' | 'update' | 'offering' | 'close'>
  tour: Pick<TourApi, 'walkJourney'>
  /** The extension's global storage folder (personal tours are kept there, never in the worktree). */
  storage: string
  /** The worktrees' records (and what GitHub says of their pull requests). */
  store: ReviewStore
  /** The extension's own skills folder (the copied prompt names the code-journey skill there). */
  skills: string
}

type Bar = NonNullable<PrTourInfo['prTour']>

export class PrTour implements PrTourPanel, vscode.Disposable {
  /** The tours of the pull request, the one shown, its journey and its line. */
  private tours: LookupResult = { all: [], passedOver: [] }
  private shown: FoundTour | undefined
  private lj: LoadedJourney | undefined
  private bar: Bar = { by: '' }
  /** The change against the base branch (undefined until read, or when git can't). */
  private diff: PrDiff | undefined
  private diffRead: Promise<PrDiff | undefined> | undefined
  private readonly marks: ChangeMarks
  private readonly page: PrPage

  constructor(private readonly intent: PrIntent, private readonly ports: PrTourPorts) {
    this.marks = new ChangeMarks(this.wt)
    this.page = new PrPage({
      intent, ports, wt: () => this.wt, folder: () => this.folder, diff: () => this.change(), personal: () => this.personalFile,
      lookup: () => this.lookup(), opened: (found) => this.open(found),
    })
  }

  get n(): number { return this.intent.pr }
  /** The pull request this window is for (the sidebar shows it). */
  get pr(): PrIntent { return this.intent }
  /** The tour shown, if any, and the others found. */
  get tour(): FoundTour | undefined { return this.shown }
  get others(): FoundTour[] { return this.tours.all.filter((t) => t !== this.shown) }
  /** The worktree's workspace folder (the window was opened on it). */
  get folder(): vscode.WorkspaceFolder | undefined {
    const all = vscode.workspace.workspaceFolders ?? []
    return all.find((f) => realPath(f.uri.fsPath) === realPath(this.intent.worktree)) ?? all[0]
  }
  get wt(): string { return this.folder?.uri.fsPath ?? this.intent.worktree }
  private get ref(): Pick<PrRef, 'host' | 'repo' | 'number'> { return { host: this.intent.host, repo: this.intent.repo, number: this.n } }
  private get personalFile(): string { return personalTourFile({ personalDir: this.personalDir, ref: this.ref }) }
  private get personalDir(): string { return `${this.ports.storage}/pr-tours` }
  private lookup() { return findPrTour({ worktree: this.wt, branch: this.intent.branch, personalDir: this.personalDir, ref: this.ref }) }
  private say(s: string): void { log().info(`pull request #${this.n} of ${this.intent.repo}: ${s}`) }

  /** The change against the base branch, read once (the base fetched in the worktree). */
  change(): Promise<PrDiff | undefined> {
    this.diffRead ??= (async () => {
      const remote = await remoteOf(this.wt, this.intent.host, this.intent.repo)
      this.diff = remote ? await prDiff(this.wt, remote, this.intent.base) : undefined
      if (this.diff) fireAndForget(this.marks.load(this.diff.from), 'pull request: mark the change')
      else this.say('the change could not be read from git (no base branch)')
      return this.diff
    })()
    return this.diffRead
  }

  /** The tour of the pull request opened, or its page. */
  async start(): Promise<void> {
    if (this.intent.notice) fireAndForget(vscode.window.showInformationMessage(this.intent.notice), 'pull request: notice')
    this.tours = await this.lookup()
    for (const p of this.tours.passedOver) log().warn(`pull request #${this.n}: passed over the ${passedOverLine(p)}`)
    if (this.tours.found && (await this.open(this.tours.found))) return
    await this.page.show({ passedOver: this.tours.passedOver })
  }

  /** The tour walked in the panel (step 1, or where it was left); false when it can't be read as a journey. */
  async open(found: FoundTour): Promise<boolean> {
    const folder = this.folder
    if (!folder) return false
    this.tours = await this.lookup()
    const now = this.tours.all.find((t) => t.file === found.file) ?? found
    const st = await standing(this.wt, now, this.intent.author)
    const of = { source: now.source, ...(now.pr ? { ref: now.pr } : {}), ...(st.behindText ? { behind: st.behindText } : {}) }
    const branch = this.intent.branch ?? `pr-${this.n}`
    const lj = await this.ports.journeys.setTour(folder, vscode.Uri.file(now.file), now.tour, branch, { id: `pr-${this.n}`, of })
    if (!lj) return false
    this.page.stop()
    // The pull request's page gives way: the walk decides afresh whether the panel fits beside the code.
    if (this.ports.mapPanel.offering) this.ports.mapPanel.close()
    this.shown = now
    this.lj = lj
    this.bar = { by: st.by, ...(st.behind ? { behind: true } : {}), refresh: !!st.behind || lj.at.some((a) => a.stale), own: now.source !== 'personal' }
    const other = otherLabel(now, this.tours.all)
    if (other) this.bar.other = other
    await this.reanchor(lj, now, st.head)
    this.say(`the ${now.source} tour opens (${lj.j.steps.length} step${lj.j.steps.length === 1 ? '' : 's'})`)
    await this.ports.tour.walkJourney(lj)
    fireAndForget(this.followUp(lj, now), 'pull request: the tour\'s line')
    return true
  }

  /** Steps whose lines new commits rewrote go where git says those lines went (not blank: "can't find these lines"). */
  private async reanchor(lj: LoadedJourney, found: FoundTour, head?: string): Promise<void> {
    const written = found.pr?.head
    const lost = lj.at.flatMap((a, i) => (a.stale ? [i + 1] : []))
    if (!written || !head || written === head || !lost.length) return
    const hunks = await diffHunks(this.wt, written, head)
    for (const n of lost) {
      const hs = hunks?.get(fileOf(lj, n))
      if (!hs?.length) continue
      const r = mapRange(hs, lj.j.steps[n - 1].range)
      await this.ports.journeys.followTo(lj, n, { start: r.start - 1, end: r.end - 1 })
    }
    if (lost.length) this.say(`steps ${lost.join(', ')} followed through the new commits`)
  }

  /** What takes longer: the steps on the change, and Add this tour to the pull request. */
  private async followUp(lj: LoadedJourney, found: FoundTour): Promise<void> {
    const diff = await this.change()
    if (diff) this.bar.changed = await stepsOnChange(this.wt, diff.from, lj)
    if (found.source === 'personal' && found.pr && (await this.mayShare(found.pr, diff))) this.bar.share = 'offer'
    this.ports.mapPanel.update()
  }

  /** The head branch is in this repository (no fork) and the person is its author: the signed-in GitHub account is
   *  the link's author; not signed in, their git identity wrote a commit of it (the push decides the rest). */
  private async mayShare(pr: PrRef, diff: PrDiff | undefined): Promise<boolean> {
    const { author, branch } = this.intent
    if (!branch || this.intent.fork) return false
    const head = await headOf(this.wt)
    const remote = await remoteOf(this.wt, this.intent.host, this.intent.repo)
    const sameRepo = !!remote && (await branchIsHere(this.wt, remote, branch, [pr.head, this.intent.head, ...(head ? [head] : [])]))
    const logins = await githubLogins()
    const login = logins.find((l) => l.toLowerCase() === author?.toLowerCase()) ?? logins[0]
    const mine = !login && !!diff && (await committedHere(this.wt, diff.from))
    return canShareTour({ ...(login ? { login } : {}), ...(author ? { author } : {}), sameRepo, committedHere: mine })
  }

  // ---------- the panel (journeys/panel/features/prTour.ts) ----------

  info(lj: LoadedJourney): PrTourInfo['prTour'] {
    return lj.key === this.lj?.key ? { ...this.bar } : undefined
  }

  back(lj: LoadedJourney): string | undefined {
    return this.lj && lj.key !== this.lj.key ? `‹ PR #${this.n} tour` : undefined
  }

  act(lj: LoadedJourney, action: PrTourAction): void {
    if (action === 'back') { if (this.lj) fireAndForget(this.ports.tour.walkJourney(this.lj), 'pull request: back'); return }
    if (lj.key !== this.lj?.key) return
    const run = { refresh: () => this.refresh(lj), own: () => this.page.show({ asked: true, passedOver: [] }), other: () => this.openOther(), share: () => this.share(lj) }[action]
    fireAndForget(run(), `pull request: ${action}`, 'toast')
  }

  /** The other tour of the pull request (yours, the author's). */
  async openOther(): Promise<void> {
    const other = this.others.find((t) => (t.source === 'personal') !== (this.shown?.source === 'personal'))
    if (other) await this.open(other)
  }

  /** Shows the tour again, or the page when there is none (the sidebar, Show Pull Request). */
  async show(): Promise<void> {
    if (this.lj && this.shown) { await this.ports.tour.walkJourney(this.lj); return }
    await this.start()
  }

  /**
   * Refresh (any tour): a shared tour becomes the person's own copy first. Steps out of date are rewritten (Refresh
   * Journey's run); then the new commits are compared with the steps: changes no step covers are listed (the tour is
   * not called current), else the tour is marked as written for today's head.
   */
  private async refresh(lj: LoadedJourney): Promise<void> {
    const head = await headOf(this.wt)
    const shown = this.shown
    if (!head || !shown) return
    if (shown.source !== 'personal') {
      const ref = { ...this.ref, head: shown.pr?.head ?? this.intent.head }
      await savePersonalTour(this.personalFile, withPr(shown.tour, ref))
      this.say('a copy of the shared tour is now your own, to refresh')
      const r = await this.lookup()
      const mine = r.all.find((t) => t.source === 'personal')
      if (!mine || !(await this.open(mine))) return
      if (this.lj) await this.refresh(this.lj)
      return
    }
    if (lj.at.some((a) => a.stale) && !(await refreshJourney(lj.key))) return
    const raw = await readJsonFile(lj.uri.fsPath)
    if (!raw || typeof raw !== 'object' || !shown.pr) return
    const r = await refreshed({ wt: this.wt, lj: this.lj ?? lj, written: shown.pr.head, head })
    if (r.notCovered) {
      this.bar.notCovered = r.notCovered
      this.say(`refresh: ${r.notCovered}`)
      this.ports.mapPanel.update()
      return
    }
    await savePersonalTour(lj.uri.fsPath, withPr(raw as Record<string, unknown>, { ...shown.pr, head }))
    this.say(`the tour is now written for ${shortSha(head)}`)
    const again = (await this.lookup()).all.find((t) => t.source === 'personal')
    if (again) await this.open(again)
  }

  /** Add this tour to the pull request: confirmed, committed on its branch and pushed (shareTour.ts). */
  private async share(lj: LoadedJourney): Promise<void> {
    const ref = lj.pr?.ref, branch = this.intent.branch
    const remote = await remoteOf(this.wt, this.intent.host, this.intent.repo)
    const tour = await readJsonFile(lj.uri.fsPath)
    if (!ref || !branch || !remote || !tour || typeof tour !== 'object' || this.bar.share !== 'offer') return
    this.bar.share = 'sharing'
    this.ports.mapPanel.update()
    const r = await shareTour({ wt: this.wt, remote, branch, tour: tour as Record<string, unknown>, ref, now: new Date(), confirm: (p) => this.confirmShare(p) })
    this.bar.share = r.ok ? undefined : 'offer'
    if (r.ok) {
      this.say(`tour added: ${r.file} in ${shortSha(r.commit)} (${r.where}), pushed to ${branch}`)
      fireAndForget(vscode.window.showInformationMessage(sharedText(this.n, branch, r.where)), 'pull request: shared')
    } else if (r.step !== 'cancelled') {
      log().error(`pull request #${this.n}: adding the tour failed at ${r.step}: ${r.detail}`)
      const text = r.step === 'commit' ? `Couldn't commit the tour: ${r.detail.split('\n')[0]}` : refusalText(r.refusal ?? 'other', branch)
      fireAndForget(showError(text), 'pull request: share failed')
    }
    this.ports.mapPanel.update()
  }

  /** One modal: what adding the tour does to the branch. */
  private async confirmShare(p: SharePlan): Promise<boolean> {
    const yes = 'Add to Pull Request'
    return (await vscode.window.showInformationMessage(`Add this tour to pull request #${this.n}?`, { modal: true, detail: planText(p) }, yes)) === yes
  }

  dispose(): void {
    this.page.dispose()
    this.marks.dispose()
  }
}
