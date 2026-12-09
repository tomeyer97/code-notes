// The tour in the window a pull request link opened (docs/pr-tours.md, "Where the tour comes from"): the tour found
// (tourLookup.ts) opens at once, walked like a check's tour and never listed with the journeys; a personal tour of an
// older head gets the "behind" bar with Refresh, and its author may add it to the pull request. No tour: the panel
// offers to write one (writePrTour.ts) or to copy a prompt for any agent, then watches for the file. Never written
// on its own (Decision 1).
import * as path from 'path'
import * as vscode from 'vscode'
import { groupChangedFiles } from '../core/changedFiles'
import { behindLine, canShareTour, withPr, type PrRef } from '../core/prTour'
import { copyPrompt, type PrChange } from '../core/prTourPrompt'
import type { Journeys } from '../journeys/journeys'
import type { MapPanel } from '../journeys/mapPanel'
import type { PrTourPanel } from '../journeys/panel/features/prTour'
import type { LoadedJourney } from '../journeys/steps'
import type { PrOffer, PrTourInfo } from '../protocol/map'
import type { TourApi } from '../tour/api'
import { folderName } from '../notes/notesFolder'
import { agentRunner } from '../platform/agent/runner'
import { log } from '../platform/host'
import { readJsonFile, writeJsonFile } from '../platform/jsonFile'
import { fireAndForget, showError } from '../platform/run'
import { refreshJourney } from '../write/refreshJourney'
import { realPath } from './cloneGit'
import { githubLogins, prTitle } from './github'
import type { PrIntent } from './intent'
import { ignorePersonalTours } from './personalTour'
import { refusalText, shareTour } from './shareTour'
import { branchIsHere, commitsBehind, headOf, prDiff, remoteOf, tourShape } from './tourGit'
import { findPrTour, personalTourFile, type FoundTour } from './tourLookup'
import { writePrTour } from './writePrTour'

/** What the tour needs of the other features. */
export interface PrTourPorts {
  journeys: Pick<Journeys, 'setTour'>
  mapPanel: Pick<MapPanel, 'showOffer' | 'updateOffer' | 'update'>
  tour: Pick<TourApi, 'walkJourney'>
}

type Bar = NonNullable<PrTourInfo['prTour']>

export class PrTour implements PrTourPanel, vscode.Disposable {
  /** The tour shown, and its bar. */
  private lj: LoadedJourney | undefined
  private bar: Bar = {}
  /** No tour: the offer, and the change it is about (undefined when git couldn't read it). */
  private offer: PrOffer | undefined
  private change: PrChange | undefined
  /** After Copy the prompt: the watch for the file the agent writes. */
  private watcher: vscode.Disposable | undefined

  constructor(private readonly intent: PrIntent, private readonly ports: PrTourPorts) {}

  private get n(): number { return this.intent.pr }
  private get ref(): Pick<PrRef, 'host' | 'repo' | 'number'> { return { host: this.intent.host, repo: this.intent.repo, number: this.n } }
  /** The worktree's workspace folder (the window was opened on it). */
  private get folder(): vscode.WorkspaceFolder | undefined {
    const all = vscode.workspace.workspaceFolders ?? []
    return all.find((f) => realPath(f.uri.fsPath) === realPath(this.intent.worktree)) ?? all[0]
  }
  private get wt(): string { return this.folder?.uri.fsPath ?? this.intent.worktree }
  private lookup() { return { worktree: this.wt, branch: this.intent.branch, notesFolder: folderName(), ref: this.ref } }
  private say(s: string): void { log().info(`pull request #${this.n} of ${this.intent.repo}: ${s}`) }

  /** The tour of the pull request opened, or the offer. */
  async start(): Promise<void> {
    const r = await findPrTour(this.lookup())
    for (const why of r.passedOver) log().warn(`pull request #${this.n}: passed over the ${why}`)
    if (r.found && (await this.open(r.found))) return
    await this.showOffer()
  }

  /** The tour walked in the panel (step 1, or where it was left); false when it can't be read as a journey. */
  private async open(found: FoundTour): Promise<boolean> {
    const folder = this.folder
    if (!folder) return false
    const of = { source: found.source, ...(found.pr ? { ref: found.pr } : {}) }
    const branch = this.intent.branch ?? `pr-${this.n}`
    const lj = await this.ports.journeys.setTour(folder, vscode.Uri.file(found.file), found.tour, branch, { id: `pr-${this.n}`, of })
    if (!lj) return false
    this.stopWatching()
    this.lj = lj
    this.bar = {}
    this.say(`the ${found.source} tour opens (${lj.j.steps.length} steps)`)
    await this.ports.tour.walkJourney(lj)
    if (found.source === 'personal' && found.pr) fireAndForget(this.followPersonal(found.pr), 'pull request: the tour\'s bar')
    return true
  }

  /** A personal tour's bar: behind the worktree's head, and Add this tour to the pull request (its author only). */
  private async followPersonal(pr: PrRef): Promise<void> {
    const head = await headOf(this.wt)
    if (head && head !== pr.head) {
      const behind = await commitsBehind(this.wt, pr.head, head)
      this.bar.behind = behind === undefined ? `Written for ${pr.head.slice(0, 7)}` : behindLine(pr.head, behind)
    }
    if (await this.mayShare([pr.head, this.intent.head, ...(head ? [head] : [])])) this.bar.share = 'offer'
    this.ports.mapPanel.update()
  }

  /** The signed-in GitHub account is the pull request's author, and its branch is in this repository (no fork). */
  private async mayShare(heads: string[]): Promise<boolean> {
    const { author, branch } = this.intent
    if (!author || !branch) return false
    const login = (await githubLogins()).find((l) => l.toLowerCase() === author.toLowerCase())
    if (!login) return false
    const remote = await remoteOf(this.wt, this.intent.host, this.intent.repo)
    const sameRepo = !!remote && (await branchIsHere(this.wt, remote, branch, heads))
    return canShareTour({ login, author, sameRepo })
  }

  // ---------- the panel (journeys/panel/features/prTour.ts) ----------

  info(lj: LoadedJourney): PrTourInfo['prTour'] {
    return lj.key === this.lj?.key && (this.bar.behind || this.bar.share) ? { ...this.bar } : undefined
  }

  act(lj: LoadedJourney, action: 'refresh' | 'share'): void {
    if (lj.key !== this.lj?.key) return
    fireAndForget(action === 'refresh' ? this.refresh(lj) : this.share(lj), `pull request: ${action}`, 'toast')
  }

  /** Refresh: the out-of-date steps rewritten (refreshJourney), then the tour marked as written for today's head. */
  private async refresh(lj: LoadedJourney): Promise<void> {
    const ref = lj.pr?.ref
    const head = await headOf(this.wt)
    if (!ref || !head) return
    if (lj.at.some((a) => a.stale) && !(await refreshJourney(lj.key))) return
    const raw = await readJsonFile(lj.uri.fsPath)
    if (!raw || typeof raw !== 'object') return
    await writeJsonFile(lj.uri.fsPath, withPr(raw as Record<string, unknown>, { ...ref, head }))
    this.say(`the tour is now written for ${head.slice(0, 12)}`)
    const r = await findPrTour(this.lookup())
    if (r.found) await this.open(r.found)
  }

  /** Add this tour to the pull request: committed on its branch and pushed (shareTour.ts); a refusal explained. */
  private async share(lj: LoadedJourney): Promise<void> {
    const ref = lj.pr?.ref, branch = this.intent.branch
    const remote = await remoteOf(this.wt, this.intent.host, this.intent.repo)
    const tour = await readJsonFile(lj.uri.fsPath)
    if (!ref || !branch || !remote || !tour || typeof tour !== 'object' || this.bar.share !== 'offer') return
    this.bar.share = 'sharing'
    this.ports.mapPanel.update()
    const title = `Adding the tour to pull request #${this.n}…`
    const r = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () =>
      shareTour({ wt: this.wt, remote, branch, tour: tour as Record<string, unknown>, ref, now: new Date() }))
    if (r.ok) {
      this.bar.share = undefined
      this.say(`tour added: ${r.file} in ${r.commit.slice(0, 12)}, pushed to ${branch}`)
      fireAndForget(vscode.window.showInformationMessage(`Tour added to pull request #${this.n}: every reviewer gets it now.`), 'pull request: shared')
    } else {
      this.bar.share = 'offer'
      log().error(`pull request #${this.n}: adding the tour failed at ${r.step}: ${r.detail}`)
      const text = r.step === 'commit' ? `Couldn't commit the tour: ${r.detail.split('\n')[0]}` : refusalText(r.refusal ?? 'other', branch)
      fireAndForget(showError(text), 'pull request: share failed')
    }
    this.ports.mapPanel.update()
  }

  // ---------- no tour: the offer ----------

  /** The pull request's title and changed files, with Write a tour of this PR and Copy the prompt. */
  private async showOffer(): Promise<void> {
    const { repo, branch, base, host } = this.intent
    const remote = await remoteOf(this.wt, host, repo)
    const diff = remote ? await prDiff(this.wt, remote, base) : undefined
    const ref = { ...this.ref, head: this.intent.head }
    const from = diff?.from ?? `${remote ?? 'origin'}/${base ?? 'main'}`
    this.change = { ref, base: diff?.base ?? base ?? 'main', from, ...(diff ? tourShape(diff) : { kind: 'code' as const, steps: [2, 10] as [number, number] }) }
    const [cli, title] = await Promise.all([agentRunner().cli(), prTitle(ref)])
    const to = diff?.base ?? base
    this.offer = {
      title: title ? `#${this.n} · ${title}` : `Pull request #${this.n}`,
      sub: [repo, branch && to ? `${branch} → ${to}` : branch].filter(Boolean).join(' · '),
      ...(diff ? { files: groupChangedFiles(diff.files) } : {}),
      write: !!cli,
      ...(cli ? {} : { why: 'Claude Code isn\'t installed here: copy the prompt into your own agent.' }),
    }
    if (!diff) this.say('the change could not be read from git (no base branch)')
    this.ports.mapPanel.showOffer(this.offer, (a) => fireAndForget(a === 'write' ? this.write() : this.copy(), `pull request: ${a}`, 'toast'))
  }

  private setOffer(state: PrOffer['state']): void {
    if (!this.offer) return
    this.offer = { ...this.offer, state }
    this.ports.mapPanel.updateOffer(this.offer)
  }

  /** Write a tour of this PR: Claude Code writes it (one notification), then it opens; a failure offers Try again. */
  private async write(): Promise<void> {
    const folder = this.folder, change = this.change
    if (!folder || !change || this.offer?.state?.kind === 'writing') return
    this.setOffer({ kind: 'writing' })
    const out = await writePrTour(folder, change, personalTourFile(this.lookup()))
    if (out.kind === 'written') {
      const r = await findPrTour(this.lookup())
      if (r.found && (await this.open(r.found))) return
    }
    if (out.kind === 'cancelled' || out.kind === 'not-started') return this.setOffer(undefined)
    this.say(`the tour was not written: ${out.kind === 'failed' ? out.why : 'it could not be read'}`)
    this.setOffer({ kind: 'failed' })
    const again = await showError('Couldn\'t write the tour.', 'Try again')
    if (again) await this.write()
  }

  /** Copy the prompt: for any agent, naming the change and where to save the tour; the panel opens it once it is there. */
  private async copy(): Promise<void> {
    if (!this.change) return
    const output = personalTourFile(this.lookup())
    await ignorePersonalTours(output)
    await vscode.env.clipboard.writeText(copyPrompt({ ...this.change, output }))
    this.setOffer({ kind: 'copied', path: path.relative(this.wt, output).split(path.sep).join('/') })
    this.watch(output)
  }

  /** Watches `file`; when a usable tour is there, it opens. */
  private watch(file: string): void {
    if (this.watcher) return
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), path.basename(file)))
    const seen = () => fireAndForget(this.openWritten(), 'pull request: the copied prompt\'s tour')
    this.watcher = vscode.Disposable.from(w, w.onDidCreate(seen), w.onDidChange(seen))
  }

  /** The agent saved the tour: it opens (one still being written, or broken, waits for the next save). */
  private async openWritten(): Promise<void> {
    const r = await findPrTour(this.lookup())
    if (r.found?.source === 'personal') await this.open(r.found)
    else if (r.passedOver.length) this.say(`not yet a tour: ${r.passedOver.join('; ')}`)
  }

  private stopWatching(): void {
    this.watcher?.dispose()
    this.watcher = undefined
  }

  dispose(): void { this.stopWatching() }
}
