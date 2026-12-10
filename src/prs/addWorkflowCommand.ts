// Code Notes: Add PR Tours to This Repo: writes .github/workflows/pr-tour.yml (pinned to this extension's version) and
// the .gitattributes line that collapses shared tours, in a workspace folder, and opens the workflow; the person merges
// both into the default branch. A repository without a GitHub remote is asked about first. A workflow already there is
// opened, never overwritten; when it pins another version, one click updates the pin.
import { promises as fs } from 'fs'
import * as vscode from 'vscode'
import { fireAndForget, showError } from '../platform/run'
import { inspectClone } from './cloneGit'
import { hasGithubRemote, markToursGenerated, mergeIt, NO_GITHUB, setupMessage, updatePin, writePrTourWorkflow } from './workflowFile'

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
    if (!vscode.workspace.workspaceFolders?.length) fireAndForget(showError('Open the repository\'s folder first.'), 'PR tours: tell')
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
  fireAndForget((async () => {
    if (await tell(said.text, UPDATE_PIN) !== UPDATE_PIN) return
    await fs.writeFile(file, updatePin(await fs.readFile(file, 'utf8'), version))
    await tell(mergeIt(['pr-tour.yml', ...(marked ? ['.gitattributes'] : [])]))
  })(), 'PR tours: update the pin')
}
