// The person's own tour files of the pull request (their tour, and their copy of the author's), watched while the
// window is on it: they live in the extension's storage, where an agent (Copy the prompt) or another window may write
// them. A file that turns unreadable is said at once, once per change, by the tour's name ("Your tour of #2 can't be
// read (line 4)"), never by its storage path, with Open the file.
import * as path from 'path'
import * as vscode from 'vscode'
import { fireAndForget } from '../../platform/run'
import type { PrContext } from './prContext'
import type { PassedOver } from './tourLookup'

/** How long the watch waits for a file being written to settle. */
const SETTLE_MS = 300

/** What the person is told about their own tour file that can't be read. */
export const unreadableText = (n: number, p: Pick<PassedOver, 'line'>) => `Your tour of #${n} can't be read${p.line ? ` (line ${p.line})` : ''}.`

export class TourFileWatch implements vscode.Disposable {
  private readonly watcher: vscode.Disposable
  private timer: NodeJS.Timeout | undefined
  /** The last problem said, so one change is said once. */
  private said = ''

  /** `changed`: the files changed and can be read (the window may show the tour again); `waiting`: a copied prompt's
   *  agent is writing the tour (a file half written is no news yet). */
  constructor(private readonly ctx: PrContext, private readonly changed: () => void, private readonly waiting: () => boolean = () => false) {
    const file = ctx.personalFile
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), `${path.basename(file, '.json')}{.json,.author.json}`))
    const seen = () => {
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => fireAndForget(this.check(), 'pull request: the tour file changed'), SETTLE_MS)
    }
    this.watcher = vscode.Disposable.from(w, w.onDidCreate(seen), w.onDidChange(seen))
  }

  private async check(): Promise<void> {
    const r = await this.ctx.lookup()
    const broken = r.passedOver.find((p) => p.source === 'personal' && p.kind === 'broken')
    if (!broken || this.waiting()) {
      this.said = ''
      this.changed()
      return
    }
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
