// steps.show's files: the tour's folder (the one asked for, else the first step's), and each file a step names as the
// tour sees it: its path in that folder and its lines, or why it can't be used. Looked up once, before the steps are
// checked (core/bridge/stepsShow.ts, pure).
import * as path from 'path'
import * as vscode from 'vscode'
import { namedFiles, StepFile } from '../core/bridge/stepsShow'
import { fileLines } from '../platform/documents'
import { RequestError } from './failure'
import { resolveFile } from './files'

export interface StepFiles { folder: vscode.WorkspaceFolder; file(name: string): StepFile }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The open folder `folder` names (its path or URI). */
function namedFolder(folder: string): vscode.WorkspaceFolder {
  const found = (vscode.workspace.workspaceFolders ?? []).find((f) => f.uri.toString() === folder || f.uri.fsPath === folder)
  if (!found) throw new RequestError(`folder: not an open folder: ${folder}`)
  return found
}

/** The folder of the first step whose file is in an open folder; else the window's first folder. */
async function firstStepsFolder(steps: unknown[]): Promise<vscode.WorkspaceFolder> {
  for (const s of steps) {
    const uri = isRecord(s) && typeof s.file === 'string' ? await resolveFile(s.file) : undefined
    const folder = uri && vscode.workspace.getWorkspaceFolder(uri)
    if (folder) return folder
  }
  const first = vscode.workspace.workspaceFolders?.[0]
  if (!first) throw new RequestError('no folder is open')
  return first
}

/** A file as written, in `folder`: absolute (it must be in that folder) or relative to it. */
async function lookUp(folder: vscode.WorkspaceFolder, name: string): Promise<StepFile> {
  const uri = path.isAbsolute(name) ? vscode.Uri.file(name) : vscode.Uri.joinPath(folder.uri, name.replace(/\\/g, '/'))
  if (vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() !== folder.uri.toString()) return { problem: 'outside' }
  const lines = await fileLines(uri)
  if (!lines) return { problem: 'missing' }
  return { path: path.relative(folder.uri.fsPath, uri.fsPath).split(path.sep).join('/'), lines }
}

/** The tour's folder and every file its steps name, looked up (`steps`: as sent). */
export async function stepFiles(folder: string | undefined, steps: unknown[]): Promise<StepFiles> {
  const f = folder !== undefined ? namedFolder(folder) : await firstStepsFolder(steps)
  const found = new Map<string, StepFile>()
  for (const name of namedFiles(steps)) found.set(name, await lookUp(f, name))
  return { folder: f, file: (name) => found.get(name) ?? { problem: 'missing' } }
}
