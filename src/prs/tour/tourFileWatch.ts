// The person's own tour files of the pull request (their tour, and their copy of the author's), watched while the
// window is on it: they live in the extension's storage, where an agent (Copy the prompt) or another window may write
// them. One watch, one settle time, one lookup per change:
//   after Copy the prompt (awaitPrompt)  the person's own tour, once it can be walked, opens and the wait ends (one
//                                        still being written, or broken, waits for the next save: the log says why);
//   a file that turns unreadable         said at once, once per change, by the tour's name ("Your tour of #2 can't be
//                                        read (line 4)"), never by its storage path, with Open the file;
//   else                                 the files changed and can be read: the window may show the tour again.
import * as path from 'path'
import * as vscode from 'vscode'
import { log } from '../../platform/host'
import { isOwn } from './ownTour'
import type { PrContext } from './prContext'
import type { FoundTour, LookupResult, PassedOver } from './tourLookup'

/** How long the watch waits for a file being written to settle. */
const SETTLE_MS = 300

/** What the person is told about their own tour file that can't be read. */
export const unreadableText = (n: number, p: Pick<PassedOver, 'line'>) => `Your tour of #${n} can't be read${p.line ? ` (line ${p.line})` : ''}.`

/** What the watch tells the window. */
export interface TourFileEvents {
  /** The files changed and can be read. */
  changed(): void
  /** The tour a copied prompt's agent wrote can be walked: open it. */
  written(t: FoundTour): Promise<unknown>
}

export class TourFileWatch implements vscode.Disposable {
  private readonly watcher: vscode.Disposable
  private timer: NodeJS.Timeout | undefined
  /** One check at a time, in order. */
  private checking: Promise<void> = Promise.resolve()
  /** The last problem said, so one change is said once. */
  private said = ''
  /** After Copy the prompt: the agent is writing the person's tour. */
  private awaiting = false

  constructor(private readonly ctx: PrContext, private readonly on: TourFileEvents) {
    const file = ctx.personalFile
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), `${path.basename(file, '.json')}{.json,.author.json}`))
    const seen = () => {
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => this.queueCheck(), SETTLE_MS)
    }
    this.watcher = vscode.Disposable.from(w, w.onDidCreate(seen), w.onDidChange(seen))
  }

  /** Copy the prompt: the tour the agent writes opens once it can be walked. */
  awaitPrompt(): void { this.awaiting = true }

  /** A tour is shown: the wait for a copied prompt's tour ends. */
  stopAwaiting(): void { this.awaiting = false }

  private queueCheck(): void {
    this.checking = this.checking.then(() => this.check()).catch((e) => log().warn(`pull request: the tour files changed: ${e}`))
  }

  private async check(): Promise<void> {
    const r = await this.ctx.lookup()
    if (this.awaiting && (await this.openWritten(r))) return
    const broken = r.passedOver.find((p) => p.source === 'personal' && p.kind === 'broken')
    // A file half written by the agent is no news yet.
    if (!broken || this.awaiting) {
      this.said = ''
      this.on.changed()
      return
    }
    await this.sayBroken(broken)
  }

  /** The copied prompt's tour, opened when it can be walked (true); else the log says why not yet. */
  private async openWritten(r: LookupResult): Promise<boolean> {
    const mine = r.all.find(isOwn)
    if (!mine) {
      if (r.passedOver.length) this.ctx.say(`not yet a tour: ${r.passedOver.map((x) => x.why).join('; ')}`)
      return false
    }
    this.awaiting = false
    await this.on.written(mine)
    return true
  }

  private async sayBroken(broken: PassedOver): Promise<void> {
    const key = `${broken.file}:${broken.why}`
    if (key === this.said) return
    this.said = key
    this.ctx.say(`passed over the personal tour: ${broken.why}`)
    const open = 'Open the file'
    if ((await vscode.window.showWarningMessage(unreadableText(this.ctx.prNumber, broken), open)) !== open) return
    const line = Math.max(0, (broken.line ?? 1) - 1)
    await vscode.window.showTextDocument(vscode.Uri.file(broken.file), { selection: new vscode.Range(line, 0, line, 0) })
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer)
    this.watcher.dispose()
  }
}
