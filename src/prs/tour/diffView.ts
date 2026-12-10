// A changed file of the pull request, shown as VS Code's diff: the file where the change left the base branch (the
// merge base) beside the worktree's. The base side is read from git by a small content provider (no checkout, no
// file written); a file the change added has an empty base side, a deleted one an empty right side. The right side is
// the pull request's head commit, never the working tree: the reader's own edits are not the pull request's.
import * as path from 'path'
import * as vscode from 'vscode'
import { gitRaw } from '../../platform/git'
import { shortSha } from '../../core/prLink'
import { diffHunks, headOf } from './tourGit'

export const BASE_SCHEME = 'code-notes-pr'

/** The file `rel` of the worktree `wt` as it is at commit `ref`, as a URI the provider reads. */
export const atCommit = (wt: string, ref: string, rel: string) =>
  vscode.Uri.from({ scheme: BASE_SCHEME, path: `/${rel}`, query: JSON.stringify({ wt, ref }) })

/** The provider of BASE_SCHEME: `git show <ref>:<path>` ('' when the file isn't there at that commit). */
export function registerDiffView(): vscode.Disposable {
  return vscode.workspace.registerTextDocumentContentProvider(BASE_SCHEME, {
    provideTextDocumentContent: async (uri) => {
      const { wt, ref } = JSON.parse(uri.query) as { wt: string; ref: string }
      return (await gitRaw(wt, ['show', `${ref}:${uri.path.slice(1)}`], { maxBuffer: 32 << 20 })) ?? ''
    },
  })
}

/** Opens the diff of `rel` from `base` (a commit) to the worktree's head commit: the pull request's change only (the
 *  reader's own edits in the worktree are not part of it). */
export async function openDiff(wt: string, base: string, rel: string, pr: number): Promise<void> {
  await vscode.commands.executeCommand('vscode.diff', ...(await diffArgs(wt, base, rel, pr)), { preview: true })
}

/** The `vscode.diff` command's arguments for the change of `rel` from `base` to the worktree's head commit: both sides
 *  and the title ("refund.js (#7, changes)"). */
export async function diffArgs(wt: string, base: string, rel: string, pr: number): Promise<[vscode.Uri, vscode.Uri, string]> {
  return [atCommit(wt, base, rel), await atHead(wt, rel), `${path.basename(rel)} (#${pr}, changes)`]
}

/** The file `rel` as the worktree's head commit has it. */
export const atHead = async (wt: string, rel: string) => atCommit(wt, (await headOf(wt)) ?? 'HEAD', rel)

/** The change from `from` to `to` (the commits a tour was not written for, or the files it leaves out: `only`), every
 *  file of it in one diff editor (Code Journeys' own files left out); one file: its diff. */
export async function openChanges(wt: string, from: string, to: string, pr: number, only?: readonly string[]): Promise<void> {
  const all = [...((await diffHunks(wt, from, to))?.keys() ?? [])]
  const files = only ? all.filter((f) => only.includes(f)) : all
  const title = `#${pr}: ${only ? 'not in the tour' : 'since the tour'} (${shortSha(from)}..${shortSha(to)})`
  if (files.length === 1) {
    await vscode.commands.executeCommand('vscode.diff', atCommit(wt, from, files[0]), atCommit(wt, to, files[0]), `${path.basename(files[0])} (${title})`)
    return
  }
  const rows = files.map((f) => [vscode.Uri.file(path.join(wt, ...f.split('/'))), atCommit(wt, from, f), atCommit(wt, to, f)])
  await vscode.commands.executeCommand('vscode.changes', title, rows)
}

/** The change of `gap`'s file from `from` to `to`, its diff opened at the gap's line (what the tour leaves out). */
export async function openDiffAt(wt: string, from: string, to: string, gap: { file: string; line: number }, pr: number): Promise<void> {
  const line = Math.max(0, gap.line - 1)
  const title = `${path.basename(gap.file)} (#${pr}: not in the tour)`
  await vscode.commands.executeCommand('vscode.diff', atCommit(wt, from, gap.file), atCommit(wt, to, gap.file), title,
    { preview: true, selection: new vscode.Range(line, 0, line, 0) })
}
