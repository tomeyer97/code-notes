// Review worktrees kept out of VS Code's Open Recent: at 5-10 reviews a day they would push the person's own projects
// off its first screen, and the way back to a pull request is its link anyway. VS Code's own internal command does it;
// a VS Code without it leaves Recent as it is (quietly).
import * as vscode from 'vscode'

/** `folder` taken off Open Recent (VS Code adds a window's folder when it opens: `afterMs` lets that happen first). */
export function forgetRecent(folder: string, afterMs = 0): void {
  const go = () => { vscode.commands.executeCommand('_workbench.removeFromRecentlyOpened', vscode.Uri.file(folder)).then(undefined, () => undefined) }
  if (afterMs) setTimeout(go, afterMs).unref?.()
  else go()
}
