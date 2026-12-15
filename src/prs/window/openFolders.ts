// This window's folders, as the pull requests feature asks about them: the ones on disk (an untitled workspace's
// folder is none), and whether a path is one of them (links resolved: git prints real paths).
import * as vscode from 'vscode'
import { realPath } from '../open/cloneGit'

/** This window's workspace folders but an untitled workspace's. */
export const openFolders = (): vscode.WorkspaceFolder[] =>
  (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme !== 'untitled')

/** The open folder that is `p`, if any. */
export const openFolderAt = (p: string): vscode.WorkspaceFolder | undefined =>
  openFolders().find((f) => realPath(f.uri.fsPath) === realPath(p))

/** `p` is open in this window. */
export const isOpenHere = (p: string): boolean => !!openFolderAt(p)

/** The folder `p` as this window's kind of URI (a remote window opens a remote folder). */
export function folderUri(p: string): vscode.Uri {
  const remote = openFolders().find((f) => f.uri.scheme !== 'file')
  return remote ? remote.uri.with({ path: p }) : vscode.Uri.file(p)
}
