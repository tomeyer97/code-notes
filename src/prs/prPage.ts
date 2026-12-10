// The pull request's page in the journey panel, when no tour is shown (none yet, or "Write my own"): its title and
// state, the changed files (each opens its diff), and the offer to write a tour when one is worth it (pageModel.ts):
// Write a tour of this PR (Claude Code, writePrTour.ts; a fork's pull request asks first) or Copy the prompt for any
// agent, then the page watches for the file. A small change opens its diff at once. Never written on its own.
import * as path from 'path'
import * as vscode from 'vscode'
import { copyPrompt, type PrChange } from '../core/prTourPrompt'
import type { PrOffer, PrOfferAction } from '../protocol/map'
import { agentRunner } from '../platform/agent/runner'
import { log } from '../platform/host'
import { fireAndForget, showError } from '../platform/run'
import { journeySkill } from '../write/claudeRun'
import { openDiff } from './diffView'
import { prInfo } from './github'
import type { PrIntent } from './intent'
import { pageOf } from './pageModel'
import type { PrTourPorts } from './prTour'
import { removeThisWorktree } from './removeCommand'
import { keepRecord } from './reviewWindows'
import { headOf, tourShape, type PrDiff } from './tourGit'
import type { FoundTour, LookupResult, PassedOver } from './tourLookup'
import { writePrTour } from './writePrTour'

/** What the page needs of the pull request's tour. */
export interface PageCtx {
  intent: PrIntent
  ports: PrTourPorts
  wt(): string
  folder(): vscode.WorkspaceFolder | undefined
  diff(): Promise<PrDiff | undefined>
  /** The personal tour's file (where a written or copied tour is saved). */
  personal(): string
  lookup(): Promise<LookupResult>
  /** A tour is there: it opens (false: it can't be walked). */
  opened(found: FoundTour): Promise<boolean>
}

export class PrPage implements vscode.Disposable {
  private offer: PrOffer | undefined
  private change: PrChange | undefined
  private passedOver: readonly PassedOver[] = []
  /** After Copy the prompt: the watch for the file the agent writes. */
  private watcher: vscode.Disposable | undefined

  constructor(private readonly c: PageCtx) {}

  private get n(): number { return this.c.intent.pr }
  private say(s: string): void { log().info(`pull request #${this.n} of ${this.c.intent.repo}: ${s}`) }

  /** The page in the panel. `asked`: "Write my own" (the offer even for a small change). */
  async show(o: { asked?: boolean; passedOver: readonly PassedOver[] }): Promise<void> {
    const { intent } = this.c
    const wt = this.c.wt()
    this.passedOver = o.passedOver
    const diff = await this.c.diff()
    const ref = { host: intent.host, repo: intent.repo, number: this.n, head: (await headOf(wt)) ?? intent.head }
    const shape = diff ? tourShape(diff) : { kind: 'code' as const, steps: [2, 10] as [number, number] }
    this.change = diff ? { ref, base: diff.base, from: diff.from, ...shape } : undefined
    const [cli, info] = await Promise.all([agentRunner().cli(), prInfo(ref)])
    if (info) fireAndForget(keepRecord(this.c.ports.storage, { worktree: wt, ...info }).then(() => undefined), 'pull request: record')
    this.offer = pageOf({
      n: this.n, repo: intent.repo, host: intent.host, branch: intent.branch, base: diff?.base ?? intent.base, info,
      ...(diff ? { diff } : {}), steps: shape.steps, cli: !!cli && !!this.change, fork: !!intent.fork,
      passedOver: o.passedOver, rel: (f) => path.relative(wt, f).split(path.sep).join('/'), asked: o.asked,
    })
    this.c.ports.mapPanel.showOffer(this.offer, (a, p) => fireAndForget(this.act(a, p), `pull request: ${a}`, 'toast'))
    // A small change: the diff is the review; it opens at once.
    const first = diff?.files[0]
    if (diff && first && !this.offer.copy && !this.offer.closed && !o.asked) await openDiff(wt, diff.from, first, this.n)
  }

  private setState(state: PrOffer['state']): void {
    if (!this.offer) return
    this.offer = { ...this.offer, state }
    this.c.ports.mapPanel.updateOffer(this.offer)
  }

  private async act(a: PrOfferAction, p?: string): Promise<void> {
    const wt = this.c.wt()
    switch (a) {
      case 'write': return this.write()
      case 'copy': return this.copy()
      case 'diff': { const d = await this.c.diff(); if (d && p) await openDiff(wt, d.from, p, this.n); return }
      case 'files': return this.pickFile()
      case 'remove': return removeThisWorktree(wt, this.c.ports.storage)
      case 'update': await vscode.commands.executeCommand('extension.open', 'tomeyer97.code-notes'); return
      case 'openFile': return this.openBroken()
    }
  }

  /** Every changed file, to pick one and see its diff. */
  private async pickFile(): Promise<void> {
    const d = await this.c.diff()
    if (!d) return
    const picked = await vscode.window.showQuickPick(d.files, { title: `Pull request #${this.n}: changed files`, placeHolder: 'Open its diff' })
    if (picked) await openDiff(this.c.wt(), d.from, picked, this.n)
  }

  /** The tour file that can't be read, at the line it fails on. */
  private async openBroken(): Promise<void> {
    const b = this.passedOver.find((x) => x.kind === 'broken')
    if (!b) return
    const line = Math.max(0, (b.line ?? 1) - 1)
    await vscode.window.showTextDocument(vscode.Uri.file(b.file), { selection: new vscode.Range(line, 0, line, 0) })
  }

  /** A fork's pull request: its files may carry instructions for the agent that reads them. Asked once per write. */
  private async forkOk(): Promise<boolean> {
    if (!this.c.intent.fork) return true
    const yes = 'Write Anyway'
    const a = await vscode.window.showWarningMessage(`Pull request #${this.n} is from a fork.`, {
      modal: true, detail: 'Its files may carry instructions aimed at your agent, which runs with your access. Read the change first.',
    }, yes)
    return a === yes
  }

  /** Write a tour of this PR: Claude Code writes it (one notification), then it opens; a failure offers Try again. */
  private async write(): Promise<void> {
    const folder = this.c.folder(), change = this.change
    if (!folder || !change || this.offer?.state?.kind === 'writing' || !(await this.forkOk())) return
    this.setState({ kind: 'writing' })
    const out = await writePrTour(folder, change, this.c.personal(), this.skill())
    if (out.kind === 'written') {
      const r = await this.c.lookup()
      const mine = r.all.find((t) => t.source === 'personal')
      if (mine && (await this.c.opened(mine))) return
    }
    if (out.kind === 'cancelled' || out.kind === 'not-started') return this.setState(undefined)
    this.say(`the tour was not written: ${out.kind === 'failed' ? out.why : 'it could not be read'}`)
    this.setState({ kind: 'failed' })
    const again = await showError('Couldn\'t write the tour.', 'Try again')
    if (again) await this.write()
  }

  /** The code-journey skill's folder to name in a copied prompt: the one Claude Code would use, else the extension's. */
  private skill(): string {
    const folder = this.c.folder()
    return (folder && journeySkill(folder)) ?? path.join(this.c.ports.skills, 'code-journey')
  }

  /** Copy the prompt: for any agent, naming the change, the skill by its path and where to save the tour; the page
   *  opens the tour once it is there. */
  private async copy(): Promise<void> {
    if (!this.change) return
    const output = this.c.personal()
    await vscode.env.clipboard.writeText(copyPrompt({ ...this.change, output, skill: this.skill() }))
    this.setState({ kind: 'copied', path: output })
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
    const r = await this.c.lookup()
    const mine = r.all.find((t) => t.source === 'personal')
    if (mine) await this.c.opened(mine)
    else if (r.passedOver.length) this.say(`not yet a tour: ${r.passedOver.map((p) => p.why).join('; ')}`)
  }

  /** A tour opened: the page's watch ends. */
  stop(): void {
    this.watcher?.dispose()
    this.watcher = undefined
  }

  dispose(): void { this.stop() }
}
