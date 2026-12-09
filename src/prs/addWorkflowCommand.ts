// Code Notes: Add PR Tours to This Repo: writes .github/workflows/pr-tour.yml (pinned to this extension's version) in
// a workspace folder and opens it; the person commits it. A file already there is opened, never overwritten.
import * as vscode from 'vscode'
import { PR_TOUR_WORKFLOW } from '../core/prTourRecipe'
import { fireAndForget, showError } from '../platform/run'
import { writePrTourWorkflow } from './workflowFile'

export const COMMIT_IT = 'Commit it: every new pull request gets the badge.'
export const ALREADY_THERE = `This repository has ${PR_TOUR_WORKFLOW} already: opened as it is.`

/** The folder to write into: the only one, or the one picked; undefined when there is none or none was picked. */
async function pickFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file')
  if (folders.length <= 1) return folders[0]
  return vscode.window.showWorkspaceFolderPick({ placeHolder: 'The repository to add PR tours to' })
}

export async function addPrToursCommand(version: string): Promise<void> {
  const folder = await pickFolder()
  if (!folder) {
    if (!vscode.workspace.workspaceFolders?.length) fireAndForget(showError('Open the repository\'s folder first.'), 'PR tours: tell')
    return
  }
  const { file, created } = await writePrTourWorkflow(folder.uri.fsPath, version)
  await vscode.window.showTextDocument(vscode.Uri.file(file))
  fireAndForget(vscode.window.showInformationMessage(created ? COMMIT_IT : ALREADY_THERE), 'PR tours: tell')
}
