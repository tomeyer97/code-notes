// Review worktrees kept out of VS Code's Open Recent: at 5-10 reviews a day they would push the person's own projects
// off its first screen, and the way back to a pull request is its link anyway. VS Code's own internal command does it;
// a VS Code without it leaves Recent as it is (quietly).
import * as vscode from 'vscode'
import { realPath } from '../open/cloneGit'

/** `folder` taken off Open Recent (VS Code adds a window's folder when it opens: `afterMs` lets that happen first);
 *  every spelling of it given (the link's path, its real path, the window's own), each once. */
export function forgetRecent(folder: string | readonly string[], afterMs = 0): void {
  const all = [...new Set((typeof folder === 'string' ? [folder] : folder).flatMap((f) => [f, realPath(f)]))]
  const go = () => {
    for (const f of all) vscode.commands.executeCommand('_workbench.removeFromRecentlyOpened', vscode.Uri.file(f)).then(undefined, () => undefined)
  }
  if (afterMs) setTimeout(go, afterMs).unref?.()
  else go()
}
