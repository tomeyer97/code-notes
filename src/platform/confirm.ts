// A modal question with one button that says yes (VS Code adds Cancel): the confirms before writing a tour, rewriting
// one and adding the PR tours workflow anyway.
import * as vscode from 'vscode'

/** Asks `message` (with `detail` under it) as a modal at `level`; true when the person clicked `yes`. */
export async function confirmModal(level: 'info' | 'warning', message: string, detail: string | undefined, yes: string): Promise<boolean> {
  const options: vscode.MessageOptions = { modal: true, ...(detail ? { detail } : {}) }
  const answer = level === 'warning'
    ? await vscode.window.showWarningMessage(message, options, yes)
    : await vscode.window.showInformationMessage(message, options, yes)
  return answer === yes
}
