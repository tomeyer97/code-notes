// A changed file of the pull request, shown as VS Code's diff: the file where the change left the base branch (the
// merge base) beside the worktree's. The base side is read from git by a small content provider (no checkout, no
// file written); a file the change added has an empty base side, a deleted one an empty right side.
import * as path from 'path'
import * as vscode from 'vscode'
import { gitRaw } from '../platform/git'
import { wfs } from '../platform/workspaceFs'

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

/** Opens the diff of `rel` from `base` (a commit) to the worktree's file. */
export async function openDiff(wt: string, base: string, rel: string, pr: number): Promise<void> {
  const file = vscode.Uri.file(path.join(wt, ...rel.split('/')))
  const right = await wfs.stat(file).then(() => file, () => atCommit(wt, 'HEAD', rel))
  const title = `${path.basename(rel)} (#${pr}, changes)`
  await vscode.commands.executeCommand('vscode.diff', atCommit(wt, base, rel), right, title, { preview: true })
}
