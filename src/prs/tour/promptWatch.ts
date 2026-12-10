// After Copy the prompt (the pull request's page, prPage.ts): the file the agent was told to save the tour to, watched;
// once a tour of the person's that can be walked is there, it opens (one still being written, or broken, waits for the
// next save). The watch ends when a tour opens or the window's tour goes.
import * as path from 'path'
import * as vscode from 'vscode'
import { fireAndForget } from '../../platform/run'
import { isOwn } from './ownTour'
import type { PrContext } from './prContext'
import type { FoundTour } from './tourLookup'

export class PromptWatch implements vscode.Disposable {
  private watcher: vscode.Disposable | undefined
  private opening = false

  constructor(private readonly ctx: PrContext, private readonly open: (t: FoundTour) => Promise<boolean>) {}

  /** Watches `file` (the copied prompt's output); one watch at a time. */
  watch(file: string): void {
    if (this.watcher) return
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), path.basename(file)))
    const seen = () => fireAndForget(this.openWritten(), 'pull request: the copied prompt\'s tour')
    this.watcher = vscode.Disposable.from(w, w.onDidCreate(seen), w.onDidChange(seen))
  }

  /** The agent saved the tour: it opens once (a save is seen as a create and a change: one opening, with its panel), or
   *  the log says why it is not yet one. */
  private async openWritten(): Promise<void> {
    if (this.opening || !this.watcher) return
    this.opening = true
    try {
      const r = await this.ctx.lookup()
      const mine = r.all.find(isOwn)
      if (!mine) {
        if (r.passedOver.length) this.ctx.say(`not yet a tour: ${r.passedOver.map((x) => x.why).join('; ')}`)
        return
      }
      this.stop()
      await this.open(mine)
    } finally {
      this.opening = false
    }
  }

  /** The page waits for a copied prompt's tour (a file still being written is no news then). */
  get watching(): boolean { return !!this.watcher }

  stop(): void {
    this.watcher?.dispose()
    this.watcher = undefined
  }

  dispose(): void { this.stop() }
}
