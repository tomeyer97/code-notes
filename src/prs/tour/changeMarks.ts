// The pull request's change, marked in the editor while its window is open: the lines it added or changed against
// where it left the base branch get a bar in the gutter's place (and on the overview ruler), so a tour step on new
// code reads differently from one on context. Removed lines have no line to mark; the step's diff shows them.
import * as path from 'path'
import * as vscode from 'vscode'
import { changedRanges, type LineRange } from '../../core/prDiffMap'
import { diffHunks } from './tourGit'

export class ChangeMarks implements vscode.Disposable {
  private readonly deco = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    borderWidth: '0 0 0 3px',
    borderStyle: 'solid',
    borderColor: new vscode.ThemeColor('editorGutter.addedBackground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.addedForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Left,
  })
  /** Changed lines by file (relative, `/`-separated). */
  private ranges = new Map<string, LineRange[]>()
  private readonly subs: vscode.Disposable[]

  constructor(private readonly wt: string) {
    this.subs = [vscode.window.onDidChangeVisibleTextEditors(() => this.paint())]
  }

  /** The change from `from` (the merge base) to the head commit (the pull request's, not the reader's own edits), read
   *  again and marked. */
  async load(from: string): Promise<void> {
    const hunks = await diffHunks(this.wt, from, 'HEAD')
    this.ranges = new Map([...(hunks ?? [])].map(([f, hs]) => [f, changedRanges(hs)]))
    this.paint()
  }

  private paint(): void {
    for (const ed of vscode.window.visibleTextEditors) {
      if (ed.document.uri.scheme !== 'file') continue
      const rel = path.relative(this.wt, ed.document.uri.fsPath).split(path.sep).join('/')
      const rs = rel.startsWith('..') ? [] : this.ranges.get(rel) ?? []
      ed.setDecorations(this.deco, rs.map((r) => new vscode.Range(r.start - 1, 0, r.end - 1, 0)))
    }
  }

  dispose(): void {
    for (const s of this.subs) s.dispose()
    this.deco.dispose()
  }
}
