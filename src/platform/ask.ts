// A question in a modal dialog: its line, the detail under it, its buttons; the answer is the button picked.
import * as vscode from 'vscode'

/** A modal's line, and the detail under it. */
export interface ModalQuestion { message: string; detail: string }

/** `q` asked in a modal with `buttons` (a warning, or `info`); the button picked, undefined: cancelled. */
export async function ask<B extends string>(q: ModalQuestion, buttons: readonly B[], kind: 'warning' | 'info' = 'warning'): Promise<B | undefined> {
  const show = kind === 'info' ? vscode.window.showInformationMessage : vscode.window.showWarningMessage
  return show<B>(q.message, { modal: true, detail: q.detail }, ...buttons)
}
