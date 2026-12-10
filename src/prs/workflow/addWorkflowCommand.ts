// Code Journeys: Add PR Tours to This Repo: writes .github/workflows/pr-tour.yml (pinned to this extension's version) and
// the .gitattributes line that collapses shared tours, in a workspace folder, and opens the workflow; the person merges
// both into the default branch (a workflow that was there: nothing written before the person answers). A repository without a GitHub remote is asked about first. A workflow already there is
// opened, never overwritten; when its pin, triggers or permissions are not this version's, the message names which and
// Update brings those to this version's.
import { promises as fs } from 'fs'
import * as vscode from 'vscode'
import { confirmModal } from '../../platform/confirm'
import { fireAndForget, showError } from '../../platform/run'
import { inspectClone } from '../open/cloneGit'
import { hasGithubRemote, markToursGenerated, toursUnmarked, writePrTourWorkflow } from './workflowFile'
import { updatePin, type WorkflowPart } from './workflowPin'
import { ADD_ANYWAY, ADD_LINE, mergeIt, NO_FOLDER, NO_GITHUB, PICK_FOLDER, setupMessage, UPDATE, updatedMessage } from './workflowTexts'

/** The folder to write into: the only one, or the one picked; undefined when there is none or none was picked. */
async function pickFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file')
  if (folders.length <= 1) return folders[0]
  return vscode.window.showWorkspaceFolderPick({ placeHolder: PICK_FOLDER })
}

const tell = (text: string, ...items: string[]) => vscode.window.showInformationMessage(text, ...items)

export async function addPrToursCommand(version: string): Promise<void> {
  const folder = await pickFolder()
  if (!folder) {
    if (vscode.workspace.workspaceFolders?.length) return
    fireAndForget(showError(NO_FOLDER), 'PR tours: tell')
    return
  }
  const dir = folder.uri.fsPath
  const clone = await inspectClone(dir)
  if (!hasGithubRemote(clone?.remotes ?? [])) {
    if (!(await confirmModal('warning', NO_GITHUB, undefined, ADD_ANYWAY))) return
  }
  const { file, created } = await writePrTourWorkflow(dir, version)
  // A new workflow: the line with it (both named in the message). One that was there: nothing more is written
  // before the person answers (the folder may be their work in progress).
  const marked = created && (await markToursGenerated(dir))
  const unmarked = !created && (await toursUnmarked(dir))
  await vscode.window.showTextDocument(vscode.Uri.file(file))
  const said = setupMessage({ created, marked, unmarked, workflow: await fs.readFile(file, 'utf8'), version })
  if (said.ask === 'mark') return fireAndForget(offerMark(said.text, dir), 'PR tours: the .gitattributes line')
  if (!said.outdated.length) return fireAndForget(tell(said.text), 'PR tours: tell')
  fireAndForget(offerUpdate(said.text, said.outdated, file, version, dir, unmarked), 'PR tours: update the workflow')
}

/** Says `text` with Update; on a click, brings the `outdated` parts of the workflow `file` to this version (and adds the
 *  .gitattributes line, `unmarked`) and says what changed and what is next. */
async function offerUpdate(text: string, outdated: WorkflowPart[], file: string, version: string, dir: string, unmarked: boolean): Promise<void> {
  if (await tell(text, UPDATE) !== UPDATE) return
  const updated = updatePin(await fs.readFile(file, 'utf8'), version)
  await fs.writeFile(file, updated)
  const marked = unmarked && (await markToursGenerated(dir))
  await tell(updatedMessage({ updated, changed: outdated, marked, version }))
}

/** Asks about the .gitattributes line alone (the workflow is current); on Add, writes it and says to merge it. */
async function offerMark(text: string, dir: string): Promise<void> {
  if (await tell(text, ADD_LINE) !== ADD_LINE) return
  if (await markToursGenerated(dir)) await tell(mergeIt(['.gitattributes']))
}
