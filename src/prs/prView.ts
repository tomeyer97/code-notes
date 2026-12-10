// The "Pull request" section of the Code Notes sidebar, in a pull request's window: the pull request (click: its tour
// or page again, after the panel was closed or the window reloaded), its tours (the shown one, and the other: yours,
// the author's), its changed files (each opens its diff), and Remove This Worktree once it is merged or closed.
import * as path from 'path'
import * as vscode from 'vscode'
import { Cmd } from '../platform/commands'
import { atCommit } from './diffView'
import type { PrTour } from './prTour'
import type { PrRecord } from './reviewWindows'

export const PR_VIEW = 'codeNotes.pullRequest'

type Row = { item: vscode.TreeItem; kids?: () => Promise<Row[]> }

export class PrView implements vscode.TreeDataProvider<Row>, vscode.Disposable {
  private readonly changes = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changes.event

  constructor(private readonly pr: () => PrTour | undefined, private readonly record: () => Promise<PrRecord | undefined>) {}

  refresh(): void { this.changes.fire() }

  getTreeItem(r: Row): vscode.TreeItem { return r.item }

  async getChildren(r?: Row): Promise<Row[]> {
    if (r) return r.kids ? r.kids() : []
    const t = this.pr()
    if (!t) return []
    const rec = await this.record()
    return [this.head(t, rec), ...this.tourRows(t), this.filesRow(t), ...(rec?.state === 'merged' || rec?.state === 'closed' ? [this.removeRow()] : [])]
  }

  private head(t: PrTour, rec: PrRecord | undefined): Row {
    const item = new vscode.TreeItem(`#${t.n}${rec?.title ? ` · ${rec.title}` : ''}`)
    item.description = [rec?.state, t.pr.fork ? 'fork' : ''].filter(Boolean).join(' · ')
    item.tooltip = `${t.pr.repo}${t.pr.branch ? ` · ${t.pr.branch}` : ''}`
    item.iconPath = new vscode.ThemeIcon(rec?.state === 'merged' ? 'git-merge' : 'git-pull-request')
    item.command = { command: Cmd.showPullRequest, title: 'Show Pull Request' }
    return { item }
  }

  private tourRows(t: PrTour): Row[] {
    const shown = t.tour
    if (!shown) {
      const item = new vscode.TreeItem('No tour yet')
      item.iconPath = new vscode.ThemeIcon('map')
      item.command = { command: Cmd.showPullRequest, title: 'Show Pull Request' }
      return [{ item }]
    }
    const label = (s: string) => (s === 'personal' ? 'Your tour' : 'Author\'s tour')
    const steps = (x: { tour: Record<string, unknown> }) => (Array.isArray(x.tour.steps) ? x.tour.steps.length : 0)
    const rows = [shown, ...t.others.filter((o) => (o.source === 'personal') !== (shown.source === 'personal'))].map((x, i) => {
      const item = new vscode.TreeItem(label(x.source))
      item.description = `${steps(x)} steps${i === 0 ? ' · shown' : ''}`
      item.iconPath = new vscode.ThemeIcon('map')
      item.command = { command: Cmd.showPullRequest, title: 'Show Pull Request', arguments: i === 0 ? [] : ['other'] }
      return { item }
    })
    return rows
  }

  private filesRow(t: PrTour): Row {
    const item = new vscode.TreeItem('Changed files', vscode.TreeItemCollapsibleState.Collapsed)
    item.iconPath = new vscode.ThemeIcon('diff')
    return {
      item,
      kids: async () => {
        const d = await t.change()
        return (d?.files ?? []).map((f) => {
          const file = new vscode.TreeItem(path.basename(f))
          file.description = path.dirname(f) === '.' ? '' : path.dirname(f)
          file.resourceUri = vscode.Uri.file(path.join(t.wt, f))
          file.command = { command: 'vscode.diff', title: 'Open the Diff', arguments: [atCommit(t.wt, d!.from, f), file.resourceUri, `${path.basename(f)} (#${t.n}, changes)`] }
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
