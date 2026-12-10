// The "Pull request" section of the Code Journeys sidebar, in a pull request's window: the pull request (click: its tour
// or page again, after the panel was closed or the window reloaded), its tours (the shown one, and the other: yours,
// the author's), its changed files (each opens its diff), and Remove This Worktree once it is merged or closed.
import * as path from 'path'
import * as vscode from 'vscode'
import { Cmd } from '../platform/commands'
import { atCommit } from './diffView'
import type { PrTourController } from './tourController'
import { stepCount, type FoundTour } from './tourLookup'
import { isDone, type PrRecord } from './prRecords'

export const PR_VIEW = 'codeNotes.pullRequest'

type Row = { item: vscode.TreeItem; kids?: () => Promise<Row[]> }

/** Show Pull Request's argument: none, the tour shown (or the page); OTHER_TOUR, the other tour instead. */
export interface ShowPrArg { which: 'other' }
export const OTHER_TOUR: ShowPrArg = { which: 'other' }
type ShowPrArgs = [] | [ShowPrArg]
export const isOtherTour = (arg: unknown): boolean => (arg as Partial<ShowPrArg> | undefined)?.which === 'other'

const tourLabel = (t: FoundTour) => (t.source === 'personal' ? 'Your tour' : 'Author\'s tour')

export class PrView implements vscode.TreeDataProvider<Row>, vscode.Disposable {
  private readonly changes = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changes.event

  constructor(private readonly pr: () => PrTourController | undefined, private readonly record: () => Promise<PrRecord | undefined>) {}

  refresh(): void { this.changes.fire() }

  getTreeItem(r: Row): vscode.TreeItem { return r.item }

  async getChildren(r?: Row): Promise<Row[]> {
    if (r) return r.kids ? r.kids() : []
    const t = this.pr()
    if (!t) return []
    const rec = await this.record()
    return [this.head(t, rec), ...this.tourRows(t), this.filesRow(t), ...(isDone(rec) ? [this.removeRow()] : [])]
  }

  private head(t: PrTourController, rec: PrRecord | undefined): Row {
    const { intent } = t.ctx
    const item = new vscode.TreeItem(`#${intent.pr}${rec?.title ? ` · ${rec.title}` : ''}`)
    item.description = [rec?.state, intent.fork ? 'fork' : ''].filter(Boolean).join(' · ')
    item.tooltip = `${intent.repo}${intent.branch ? ` · ${intent.branch}` : ''}`
    item.iconPath = new vscode.ThemeIcon(rec?.state === 'merged' ? 'git-merge' : 'git-pull-request')
    item.command = { command: Cmd.showPullRequest, title: 'Show Pull Request' }
    return { item }
  }

  /** The tour shown (click: it again) and the other one (click: it opens instead); none yet: the page. */
  private tourRows(t: PrTourController): Row[] {
    const shown = t.shownTour
    if (!shown) return [this.tourRow('No tour yet', undefined, [])]
    const other = t.other
    return [
      this.tourRow(tourLabel(shown), `${stepCount(shown)} steps · shown`, []),
      ...(other ? [this.tourRow(tourLabel(other), `${stepCount(other)} steps`, [OTHER_TOUR])] : []),
    ]
  }

  private tourRow(label: string, description: string | undefined, args: ShowPrArgs): Row {
    const item = new vscode.TreeItem(label)
    if (description) item.description = description
    item.iconPath = new vscode.ThemeIcon('map')
    item.command = { command: Cmd.showPullRequest, title: 'Show Pull Request', arguments: args }
    return { item }
  }

  private filesRow(t: PrTourController): Row {
    const item = new vscode.TreeItem('Changed files', vscode.TreeItemCollapsibleState.Collapsed)
    item.iconPath = new vscode.ThemeIcon('diff')
    return {
      item,
      kids: async () => {
        const d = await t.ctx.change()
        const wt = t.ctx.worktree
        return (d?.files ?? []).map((f) => {
          const file = new vscode.TreeItem(path.basename(f))
          file.description = path.dirname(f) === '.' ? '' : path.dirname(f)
          file.resourceUri = vscode.Uri.file(path.join(wt, f))
          file.command = { command: 'vscode.diff', title: 'Open the Diff', arguments: [atCommit(wt, d!.from, f), file.resourceUri, `${path.basename(f)} (#${t.ctx.prNumber}, changes)`] }
          return { item: file }
        })
      },
    }
  }

  private removeRow(): Row {
    const item = new vscode.TreeItem('Remove This Worktree')
    item.iconPath = new vscode.ThemeIcon('trash')
    item.command = { command: Cmd.removeThisPrWorktree, title: 'Remove This Worktree' }
    return { item }
  }

  dispose(): void { this.changes.dispose() }
}
