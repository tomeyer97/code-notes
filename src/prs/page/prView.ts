// The "Pull request" section of the Code Journeys sidebar, in a pull request's window: the pull request (click: its tour
// or page again, after the panel was closed or the window reloaded), its tours (the shown one, and the other: yours,
// the author's), its changed files (each opens its diff), and Remove This Worktree once it is merged or closed.
import * as path from 'path'
import * as vscode from 'vscode'
import { clock } from '../../core/clock'
import { NEEDS_NEWER } from '../../core/prTour'
import type { LoadedJourney } from '../../journeys/steps'
import { Cmd } from '../../platform/commands'
import type { PrTourController } from '../tour/tourController'
import { stepCount, tourName, type FoundTour } from '../tour/tourLookup'
import { isDone, type PrRecord } from '../window/prRecords'
import { prRowLabel } from '../prVocab'

export const PR_VIEW = 'codeNotes.pullRequest'

/** `kind` and `lj`: the tour with a podcast, as Listen to Journey takes a row (tour/pick.ts journeyRefOf). */
type Row = { item: vscode.TreeItem; kids?: () => Promise<Row[]>; kind?: 'journey'; lj?: LoadedJourney }

/** Show the PR Tour's argument: none, the tour shown (or the page); OTHER_TOUR, the other tour instead. */
export interface ShowPrArg { which: 'other' }
export const OTHER_TOUR: ShowPrArg = { which: 'other' }
type ShowPrArgs = [] | [ShowPrArg]
export const isOtherTour = (arg: unknown): boolean => (arg as Partial<ShowPrArg> | undefined)?.which === 'other'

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
    const { intent } = t
    const item = new vscode.TreeItem(prRowLabel(intent.pr, rec?.title ?? intent.branch))
    item.description = [rec?.state, intent.fork ? 'fork' : ''].filter(Boolean).join(' · ')
    item.tooltip = `${intent.repo}${intent.branch ? ` · ${intent.branch}` : ''}`
    item.iconPath = new vscode.ThemeIcon(rec?.state === 'merged' ? 'git-merge' : 'git-pull-request')
    item.command = { command: Cmd.showPullRequest, title: 'Show the PR Tour' }
    return { item }
  }

  /** The tour shown (click: it again) and the other one (click: it opens instead); none yet: the page. */
  private tourRows(t: PrTourController): Row[] {
    const shown = t.shownTour
    // The author's tour that needs a newer Code Journeys, or can't be read, is named too (never dropped without a word).
    const unusable = t.newerAuthorTour ? NEEDS_NEWER : t.brokenAuthorTour ? 'can\'t be read' : undefined
    const newer = unusable ? [this.tourRow('Author\'s tour', unusable, [])] : []
    if (!shown) return newer.length ? newer : [this.tourRow('No tour yet', undefined, [])]
    const other = t.other
    return [
      this.shownRow(t, shown),
      ...(other ? [this.tourRow(tourName(other, t.allTours), `${stepCount(other)} steps`, [OTHER_TOUR])] : newer),
    ]
  }

  /** The tour shown; with a podcast that plays: its length, and ▶ Listen on the row. */
  private shownRow(t: PrTourController, shown: FoundTour): Row {
    const pod = t.podcast
    const length = pod ? ` · ♪ ${clock(pod.duration ?? 0)}` : ''
    const row = this.tourRow(tourName(shown, t.allTours), `${stepCount(shown)} steps${length} · shown`, [])
    if (!pod) return row
    row.item.contextValue = 'tour;podcast'
    return { ...row, kind: 'journey', lj: pod.lj }
  }

  private tourRow(label: string, description: string | undefined, args: ShowPrArgs): Row {
    const item = new vscode.TreeItem(label)
    if (description) item.description = description
    item.iconPath = new vscode.ThemeIcon('map')
    item.command = { command: Cmd.showPullRequest, title: 'Show the PR Tour', arguments: args }
    return { item }
  }

  private filesRow(t: PrTourController): Row {
    const item = new vscode.TreeItem('Changed files', vscode.TreeItemCollapsibleState.Collapsed)
    item.iconPath = new vscode.ThemeIcon('diff')
    return {
      item,
      kids: async () => (await t.changedFiles()).map((f) => {
        const file = new vscode.TreeItem(path.basename(f.rel))
        file.description = path.dirname(f.rel) === '.' ? '' : path.dirname(f.rel)
        file.resourceUri = vscode.Uri.file(f.abs)
        file.command = { command: 'vscode.diff', title: 'Open the Diff', arguments: f.diff }
        return { item: file }
      }),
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
