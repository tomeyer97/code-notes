// A question in a modal dialog: its line, the detail under it, its buttons; the answer is the button picked. A
// confirm is one with a single yes button (VS Code adds Cancel).
import * as vscode from 'vscode'

/** A modal's line, and the detail under it. */
export interface ModalQuestion { message: string; detail?: string }

/** `q` asked in a modal with `buttons` (a warning, or `info`); the button picked, undefined: cancelled. */
export async function ask<B extends string>(q: ModalQuestion, buttons: readonly B[], kind: 'warning' | 'info' = 'warning'): Promise<B | undefined> {
  const show = kind === 'info' ? vscode.window.showInformationMessage : vscode.window.showWarningMessage
  return show<B>(q.message, { modal: true, ...(q.detail ? { detail: q.detail } : {}) }, ...buttons)
}

/** `q` asked with the one button `yes`; true when the person clicked it. */
export const confirm = async (q: ModalQuestion, yes: string, kind: 'warning' | 'info' = 'warning'): Promise<boolean> =>
  (await ask(q, [yes], kind)) === yes
