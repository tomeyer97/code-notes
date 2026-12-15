// Review worktrees kept out of VS Code's Open Recent: at 5-10 reviews a day they would push the person's own projects
// off its first screen, and the way back to a pull request is its link anyway. VS Code's own internal command does it;
// a VS Code without it leaves Recent as it is (quietly).
import * as vscode from 'vscode'
import { realPath } from '../open/cloneGit'

/** VS Code adds a folder to Open Recent each time a window opens it (also to focus that window): taken off after this. */
export const RECENT_AFTER_MS = 3000

/** `folder` taken off Open Recent, once a window opening it had time to add it (`afterMs`; 0: now); every spelling
 *  of it given (the link's path, its real path, the window's own), each once. */
export function forgetRecent(folder: string | readonly string[], afterMs = RECENT_AFTER_MS): void {
  const all = [...new Set((typeof folder === 'string' ? [folder] : folder).flatMap((f) => [f, realPath(f)]))]
  const go = () => {
    for (const f of all) vscode.commands.executeCommand('_workbench.removeFromRecentlyOpened', vscode.Uri.file(f)).then(undefined, () => undefined)
  }
  if (afterMs) setTimeout(go, afterMs).unref?.()
  else go()
}
