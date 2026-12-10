// Code Journeys: Add PR Tours to This Repo: writes .github/workflows/pr-tour.yml (pinned to this extension's version) and
// the .gitattributes line that collapses shared tours, in a workspace folder, and opens the workflow; the person merges
// both into the default branch. A repository without a GitHub remote is asked about first. A workflow already there is
// opened, never overwritten; when its pin, triggers or permissions are not this version's, the message names which and
// Update brings those to this version's.
import { promises as fs } from 'fs'
import * as vscode from 'vscode'
import { fireAndForget, showError } from '../../platform/run'
import { inspectClone } from '../open/cloneGit'
import { hasGithubRemote, markToursGenerated, writePrTourWorkflow } from './workflowFile'
import { updatePin, type WorkflowPart } from './workflowPin'
import { NO_GITHUB, setupMessage, UPDATE, updatedMessage } from './workflowTexts'

export const ADD_ANYWAY = 'Add Anyway'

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
  if (!said.outdated.length) return fireAndForget(tell(said.text), 'PR tours: tell')
  fireAndForget(offerUpdate(said.text, said.outdated, file, version, marked), 'PR tours: update the workflow')
}

/** Says `text` with Update; on a click, brings the `outdated` parts of the workflow `file` to this version and says
 *  what changed and what is next. */
async function offerUpdate(text: string, outdated: WorkflowPart[], file: string, version: string, marked: boolean): Promise<void> {
  if (await tell(text, UPDATE) !== UPDATE) return
  const updated = updatePin(await fs.readFile(file, 'utf8'), version)
  await fs.writeFile(file, updated)
  await tell(updatedMessage({ updated, changed: outdated, marked, version }))
}
