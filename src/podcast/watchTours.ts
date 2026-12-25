// The podcasts next to pull requests' shared tours (`.code-notes/tours/<tour>.podcast.json`): the journeys' folders are
// watched with the journeys (journeys/repository.ts), this folder by the podcast player.
import * as vscode from 'vscode'
import { SHARED_TOURS_DIR } from '../core/ownFiles'

/** Calls `changed` when a podcast file beside a shared tour comes, changes or goes. */
export function watchTourPodcasts(changed: () => void): vscode.Disposable[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => {
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, `${SHARED_TOURS_DIR}/*.podcast.json`))
    return vscode.Disposable.from(w, w.onDidCreate(changed), w.onDidChange(changed), w.onDidDelete(changed))
  })
}
