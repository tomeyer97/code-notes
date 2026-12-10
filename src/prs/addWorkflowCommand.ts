// Code Journeys: Add PR Tours to This Repo: writes .github/workflows/pr-tour.yml (pinned to this extension's version) and
// the .gitattributes line that collapses shared tours, in a workspace folder, and opens the workflow; the person merges
// both into the default branch. A repository without a GitHub remote is asked about first. A workflow already there is
// opened, never overwritten; when it pins another version or is an older setup (on every push), one click brings its
// pin, triggers and permissions to this version's.
import { promises as fs } from 'fs'
import * as vscode from 'vscode'
import { fireAndForget, showError } from '../platform/run'
import { inspectClone } from './cloneGit'
import { hasGithubRemote, markToursGenerated, writePrTourWorkflow } from './workflowFile'
import { updatePin } from './workflowPin'
import { NO_GITHUB, setupMessage, updatedMessage } from './workflowTexts'

export const ADD_ANYWAY = 'Add Anyway'
export const UPDATE_PIN = 'Update the pin'

/** The folder to write into: the only one, or the one picked; undefined when there is none or none was picked. */
async function pickFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file')
  if (folders.length <= 1) return folders[0]
  return vscode.window.showWorkspaceFolderPick({ placeHolder: 'The repository to add PR tours to' })
}

const tell = (text: string, ...items: string[]) => vscode.window.showInformationMessage(text, ...items)

export async function addPrToursCommand(version: string): Promise<void> {
  const folder = await pickFolder()
  if (!folder) {
    if (vscode.workspace.workspaceFolders?.length) return
    fireAndForget(showError('Open the repository\'s folder first.'), 'PR tours: tell')
    return
  }
  const dir = folder.uri.fsPath
  const clone = await inspectClone(dir)
  if (!hasGithubRemote(clone?.remotes ?? [])) {
    if (await vscode.window.showWarningMessage(NO_GITHUB, { modal: true }, ADD_ANYWAY) !== ADD_ANYWAY) return
  }
  const { file, created } = await writePrTourWorkflow(dir, version)
  const marked = await markToursGenerated(dir)
  await vscode.window.showTextDocument(vscode.Uri.file(file))
  const said = setupMessage({ created, marked, workflow: await fs.readFile(file, 'utf8'), version })
  if (!said.updatePin) return fireAndForget(tell(said.text), 'PR tours: tell')
  fireAndForget(offerPinUpdate(said.text, file, version, marked), 'PR tours: update the pin')
}

/** Says `text` with Update the pin; on a click, brings the workflow `file` to this version and says what is next. */
async function offerPinUpdate(text: string, file: string, version: string, marked: boolean): Promise<void> {
  if (await tell(text, UPDATE_PIN) !== UPDATE_PIN) return
  const updated = updatePin(await fs.readFile(file, 'utf8'), version)
  await fs.writeFile(file, updated)
  await tell(updatedMessage({ updated, marked, version }))
}
