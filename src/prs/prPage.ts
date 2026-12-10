// The pull request's page in the journey panel, when no tour is shown (none yet, or "Write my own"): its title and
// state, the changed files (each opens its diff), and the offer to write a tour when one is worth it (pageModel.ts):
// Write a tour of this PR (Claude Code, writePrTour.ts; a fork's pull request asks first) or Copy the prompt for any
// agent. A small change opens its diff at once. Never written on its own. What an action leads to (a tour to open, a
// file to watch for) is its result, for the controller (tourController.ts) to act on.
import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { copyPrompt, type PrChange } from '../core/prTourPrompt'
import type { PrOffer, PrOfferAction } from '../protocol/map'
import { agentRunner } from '../platform/agent/runner'
import { showError } from '../platform/run'
import { journeySkill } from '../write/claudeRun'
import { openDiff } from './diffView'
import { githubSignedIn, signInToGitHub } from './github'
import { pageOf } from './pageModel'
import type { PrContext } from './prContext'
import { removeThisWorktree } from './removeCommand'
import { headOf, tourShape } from './tourGit'
import type { FoundTour, PassedOver } from './tourLookup'
import { writePrTour } from './writePrTour'

/** A project's manifest and the folder its dependencies install into: the worktree has the one, not the other. */
const DEPS: [manifest: string, installed: string][] = [['package.json', 'node_modules'], ['Pipfile', '.venv'], ['pyproject.toml', '.venv'], ['Gemfile', 'vendor/bundle'], ['composer.json', 'vendor']]

/** The worktree's dependencies aren't installed (a new worktree has none: git doesn't carry them). */
const depsMissing = (wt: string) => DEPS.some(([m, d]) => fs.existsSync(path.join(wt, m)) && !fs.existsSync(path.join(wt, d)))

/** The tour's step range when git can't read the change (no base branch): a code change of any size. */
const UNKNOWN_CHANGE_STEPS: [number, number] = [2, 10]

/** What a page action leads to: a tour written (undefined: it can't be found to walk), the copied prompt's file to
 *  watch for the tour an agent writes, or back to the tour that was shown. */
export type PageResult = { kind: 'written'; tour?: FoundTour } | { kind: 'copied'; file: string } | { kind: 'back' } | undefined

/** Update (a tour needs a newer Code Journeys): the extension's page in the Extensions view. */
export async function openExtensionPage(id: string): Promise<void> {
  await vscode.commands.executeCommand('extension.open', id)
}

export class PrPage {
  private offer: PrOffer | undefined
  private change: PrChange | undefined
  private passedOver: readonly PassedOver[] = []
  /** What the page was last built with (built again after signing in). */
  private built: Parameters<PrPage['build']>[0] | undefined

  constructor(private readonly ctx: PrContext) {}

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
    const [cli, info] = await Promise.all([agentRunner().cli(), this.ctx.ports.store.learn(wt, ref)])
    const signIn = !info && intent.host === 'github.com' && !(await githubSignedIn())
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

  /** A button of the page. */
  async act(a: PrOfferAction, p?: string): Promise<PageResult | void> {
    switch (a) {
      case 'write': return this.write()
      case 'copy': return this.copy()
      case 'diff': return this.openChangedFile(p)
      case 'files': return this.pickFile()
      case 'remove': return removeThisWorktree(this.ctx.worktree, this.ctx.ports.store)
      case 'update': return openExtensionPage(this.ctx.ports.extensionId)
      case 'openFile': return this.openBroken()
      case 'tour': return { kind: 'back' }
      case 'signin': return this.signIn()
    }
  }

  /** Sign in to GitHub: the page again, with the title GitHub can tell now. */
  private async signIn(): Promise<void> {
    if (!(await signInToGitHub()) || !this.built || !this.offer) return
    const state = this.offer.state
    const offer = await this.build(this.built)
    this.offer = state ? { ...offer, state } : offer
    this.ctx.ports.mapPanel.updateOffer(this.offer)
  }

  /** A changed file's diff. */
  private async openChangedFile(rel: string | undefined): Promise<void> {
    const d = await this.ctx.change()
    if (d && rel) await openDiff(this.ctx.worktree, d.from, rel, this.prNumber)
  }

  /** Every changed file, to pick one and see its diff. */
  private async pickFile(): Promise<void> {
    const d = await this.ctx.change()
    if (!d) return
    const picked = await vscode.window.showQuickPick(d.files, { title: `Pull request #${this.prNumber}: changed files`, placeHolder: 'Open its diff' })
    if (picked) await openDiff(this.ctx.worktree, d.from, picked, this.prNumber)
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
    if (!this.ctx.intent.fork) return true
    const yes = 'Write Anyway'
    const a = await vscode.window.showWarningMessage(`Pull request #${this.prNumber} is from a fork.`, {
      modal: true, detail: 'Its files may carry instructions aimed at your agent, which runs with your access. Read the change first.',
    }, yes)
    return a === yes
  }

  /** Write a tour of this PR: Claude Code writes it (one notification); the tour written is the result. A failure
   *  offers Try again, as many times as the person asks. */
  async write(): Promise<PageResult> {
    for (;;) {
      const folder = this.ctx.folder, change = this.change
      if (!folder || !change || this.offer?.state?.kind === 'writing' || !(await this.forkOk())) return undefined
      this.setState({ kind: 'writing' })
      const out = await writePrTour(folder, change, this.ctx.personalFile, this.skill())
      switch (out.kind) {
        case 'written': return { kind: 'written', tour: await this.ctx.personal() }
        case 'cancelled':
        case 'not-started':
          this.setState(undefined)
          return undefined
        case 'failed':
          if (!(await this.tryAgain(out.why))) return undefined
      }
    }
  }

  /** The tour was not written (`why`): said, and the page shows it failed; true when the person asks to try again. */
  async tryAgain(why: string): Promise<boolean> {
    this.ctx.say(`the tour was not written: ${why}`)
    this.setState({ kind: 'failed' })
    return !!(await showError('Couldn\'t write the tour.', 'Try again'))
  }

  /** The code-journey skill's folder to name in a copied prompt: the one Claude Code would use, else the extension's. */
  private skill(): string {
    const folder = this.ctx.folder
    return (folder && journeySkill(folder)) ?? path.join(this.ctx.ports.skills, 'code-journey')
  }

  /** Copy the prompt: for any agent, naming the change, the skill by its path and where to save the tour (the file
   *  to watch for). */
  private async copy(): Promise<PageResult> {
    if (!this.change) return undefined
    const output = this.ctx.personalFile
    await vscode.env.clipboard.writeText(copyPrompt({ ...this.change, output, skill: this.skill() }))
    this.setState({ kind: 'copied', path: output })
    return { kind: 'copied', file: output }
  }
}
