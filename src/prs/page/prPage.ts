// The pull request's page in the journey panel, when no tour is shown (none yet, or "Write my own"): its title and
// state, the changed files (each opens its diff), and the offer to write a tour when one is worth it (pageModel.ts):
// Write a tour of this PR (Claude Code, writePrTour.ts; a fork's pull request asks first) or Copy the prompt for any
// agent. A small change opens its diff at once. Never written on its own. Its buttons are the controller's action
// table's (tourController.ts): a tour written opens through it; a copied prompt's file is its to watch.
import * as path from 'path'
import * as vscode from 'vscode'
import { DEFAULT_HOST } from '../../core/prLink'
import { copyPrompt, SKILL, type PrChange } from '../../core/prTourPrompt'
import type { PrOffer } from '../../protocol/map'
import { agentRunner } from '../../platform/agent/runner'
import { confirm } from '../../platform/ask'
import { showError } from '../../platform/run'
import { journeySkill } from '../../write/claudeRun'
import { openDiff } from '../tour/diffView'
import { githubSignedIn, signInToGitHub } from '../github'
import { FORK_DETAIL, pageOf } from './pageModel'
import type { PrContext } from '../tour/prContext'
import { headOf } from '../tour/tourGit'
import { stepCount, type FoundTour, type PassedOver } from '../tour/tourLookup'
import { plural } from '../../core/text'
import { tourShape, UNKNOWN_CHANGE_STEPS } from '../tour/tourShape'
import { depsMissing } from '../open/depsCheck'
import { writePrTour } from './writePrTour'

/** Why a tour was not written: the worktree was put at another commit under it. */
const MOVED = 'the code changed while it was being written'

export class PrPage {
  private offer: PrOffer | undefined
  private change: PrChange | undefined
  private passedOver: readonly PassedOver[] = []
  /** What the page was last built with (built again after signing in). */
  private built: Parameters<PrPage['build']>[0] | undefined

  /** `open`: a tour written opened (false: it can't be walked). */
  constructor(private readonly ctx: PrContext, private readonly open: (t: FoundTour) => Promise<boolean>) {}

  private get prNumber(): number { return this.ctx.prNumber }

  /** The page, built for the panel. `asked`: "Write my own" (the offer even for a small change); `back`: the way back
   *  to the tour shown. */
  async build(o: { asked?: boolean; back?: string; passedOver: readonly PassedOver[] }): Promise<PrOffer> {
    const { intent } = this.ctx
    const wt = this.ctx.worktree
    this.passedOver = o.passedOver
    const diff = await this.ctx.change()
    const ref = { ...this.ctx.ref, head: (await headOf(wt)) ?? intent.head }
    const shape = diff ? tourShape(diff) : { kind: 'code' as const, steps: UNKNOWN_CHANGE_STEPS }
    this.change = diff ? { ref, base: diff.base, from: diff.from, ...shape } : undefined
    this.built = o
    const [cli, info, own] = await Promise.all([agentRunner().cli(), this.ctx.ports.store.learn(wt, ref), this.ctx.personal()])
    const signIn = !info && intent.host === DEFAULT_HOST && !(await githubSignedIn())
    this.offer = pageOf({
      n: this.prNumber,
      repo: intent.repo,
      host: intent.host,
      branch: intent.branch,
      base: diff?.base ?? intent.base,
      info,
      diff,
      steps: shape.steps,
      cli: !!cli && !!this.change,
      fork: !!intent.fork,
      passedOver: o.passedOver,
      rel: (f) => path.relative(wt, f).split(path.sep).join('/'),
      asked: o.asked,
      back: o.back,
      signIn,
      noDeps: depsMissing(wt),
      own: !!own,
    })
    return this.offer
  }

  /** A small change: the diff is the review; its first file opens at once (not when the person asked for the offer,
   *  nor when they came from a tour). */
  async openSmallChange(o: { asked?: boolean; back?: string }): Promise<void> {
    const diff = await this.ctx.change()
    const first = diff?.files[0]
    if (diff && first && this.offer && !this.offer.copy && !this.offer.closed && !o.asked && !o.back) {
      await openDiff(this.ctx.worktree, diff.from, first, this.prNumber)
    }
  }

  private setState(state: PrOffer['state']): void {
    if (!this.offer) return
    this.offer = { ...this.offer, state }
    this.ctx.ports.mapPanel.updateOffer(this.offer)
  }

  /** Sign in to GitHub: the page again, with the title GitHub can tell now. */
  async signIn(): Promise<void> {
    if (!(await signInToGitHub()) || !this.built || !this.offer) return
    const state = this.offer.state
    const offer = await this.build(this.built)
    this.offer = state ? { ...offer, state } : offer
    this.ctx.ports.mapPanel.updateOffer(this.offer)
  }

  /** A changed file's diff. */
  async openChangedFile(rel: string | undefined): Promise<void> {
    const d = await this.ctx.change()
    if (d && rel) await openDiff(this.ctx.worktree, d.from, rel, this.prNumber)
  }

  /** Every changed file, to pick one and see its diff. */
  async pickFile(): Promise<void> {
    const d = await this.ctx.change()
    if (!d) return
    const picked = await vscode.window.showQuickPick(d.files, { title: `Pull request #${this.prNumber}: changed files`, placeHolder: 'Open its diff' })
    if (picked) await openDiff(this.ctx.worktree, d.from, picked, this.prNumber)
  }

  /** The tour file that can't be read, at the line it fails on. */
  async openBroken(passedOver: readonly PassedOver[] = this.passedOver): Promise<void> {
    const b = passedOver.find((x) => x.kind === 'broken')
    if (!b) return
    const line = Math.max(0, (b.line ?? 1) - 1)
    await vscode.window.showTextDocument(vscode.Uri.file(b.file), { selection: new vscode.Range(line, 0, line, 0) })
  }

  /** A fork's pull request: its files may carry instructions for the agent that reads them. Asked once per write (a tour, or steps added to one). */
  forkOk(): Promise<boolean> {
    if (!this.ctx.intent.fork) return Promise.resolve(true)
    return confirm({ message: `Pull request #${this.prNumber} is from a fork.`, detail: FORK_DETAIL }, 'Write Anyway')
  }

  /** Claude Code is writing the tour now (switching the window away would stop it: asked first). */
  get writing(): boolean { return this.writingNow }
  private writingNow = false
  /** The page says the tour is being written (a second click does nothing). */
  private get shownWriting(): boolean { return this.offer?.state?.kind === 'writing' }

  /** With a tour of the person's own: asked first, naming it ("Rewrite my tour"); theirs stays until the new one is
   *  written and passes its check (writePrTour saves only then). */
  private async rewriteOk(): Promise<boolean> {
    const own = await this.ctx.personal()
    if (!own) return true
    const title = typeof own.tour.title === 'string' ? `"${own.tour.title}" ` : ''
    const detail = `Your tour ${title}(${plural(stepCount(own), 'step')}) stays until the new one is written.`
    return confirm({ message: `Rewrite your tour of #${this.prNumber}?`, detail }, 'Rewrite', 'info')
  }

  /** Write a tour of this PR: asked first (a tour of the person's own, a fork's pull request), then Claude Code writes
   *  it (one notification), and it opens. A failure, or a tour written that can't be walked, offers Try again, as
   *  many times as the person asks. */
  async write(): Promise<void> {
    if (this.shownWriting || !(await this.rewriteOk()) || !(await this.forkOk())) return
    for (;;) {
      const failed = await this.writeOnce()
      if (failed === undefined || !(await this.tryAgain(failed))) return
    }
  }

  /** The worktree moved since the page was built (new commits): the page and the change to write about, built again. */
  private async atHead(): Promise<void> {
    if (this.built && this.change && (await headOf(this.ctx.worktree)) !== this.change.ref.head) await this.build(this.built)
  }

  /** One run of Claude Code: undefined when it is over (the tour opened, the person stopped it, or it can't start),
   *  else why it failed. */
  private async writeOnce(): Promise<string | undefined> {
    if (this.shownWriting || this.writingNow) return undefined
    await this.atHead()
    const folder = this.ctx.folder, change = this.change
    if (!folder || !change) return undefined
    this.setState({ kind: 'writing' })
    this.writingNow = true
    const out = await writePrTour(folder, change, this.ctx.personalFile, this.skillFolder()).finally(() => { this.writingNow = false })
    if (out.kind === 'failed') return (await headOf(this.ctx.worktree)) === change.ref.head ? out.why : MOVED
    if (out.kind !== 'written') {
      this.setState(undefined)
      return undefined
    }
    const tour = await this.ctx.personal()
    return tour && (await this.open(tour)) ? undefined : 'it could not be read'
  }

  /** The tour was not written (`why`): said, and the page shows it failed; true when the person asks to try again. */
  private async tryAgain(why: string): Promise<boolean> {
    this.ctx.say(`the tour was not written: ${why}`)
    this.setState({ kind: 'failed' })
    return !!(await showError(why === MOVED ? `Couldn't write the tour: ${MOVED}.` : 'Couldn\'t write the tour.', 'Try again'))
  }

  /** The code-journey skill's folder to name in a copied prompt: the one Claude Code would use, else the extension's. */
  skillFolder(): string {
    const folder = this.ctx.folder
    return (folder && journeySkill(folder)) ?? path.join(this.ctx.ports.skills, SKILL)
  }

  /** Copy the prompt: for any agent, naming the change, the skill by its path and where to save the tour: that file,
   *  to watch for (undefined: nothing copied). */
  async copy(): Promise<string | undefined> {
    await this.atHead()
    if (!this.change) return undefined
    const output = this.ctx.personalFile
    await vscode.env.clipboard.writeText(copyPrompt({ ...this.change, output, skill: this.skillFolder(), cwd: this.ctx.worktree }))
    this.setState({ kind: 'copied', path: output })
    return output
  }
}
