// The notes folder: which one (the codeNotes.folder setting), where it is in each workspace folder, and what the
// extension keeps in it besides notes (README.md for agents, .gitignore, .trash/).

import * as vscode from 'vscode'
import * as fs from 'fs'
import * as path from 'path'
import { settingFolder } from '../core/paths'
import { fillReadme, folderProblem } from '../core/format/noteModel'
import { fileName, readText } from '../platform/jsonFolder'
import { cfg } from '../platform/settings'
import { exists } from '../platform/exists'
import { isPrWorktreeFolder } from '../platform/prWorktreeFolder'
import { wfs } from '../platform/workspaceFs'
import { GITIGNORE, gitignoreText, ignoreNotesInWorktree } from './notesGitignore'

/** A folder setting as read: the folder used, and when the one set can't be used, what was set and why. */
export interface FolderSetting { folder: string; refused?: { set: string; problem: string } }

/** A folder setting (`codeNotes.<key>`), trimmed; `fallback` when it is empty or can't be used (folderProblem). */
export function readFolderSetting(key: string, fallback: string): FolderSetting {
  const v = cfg().get<string>(key) || fallback
  const problem = folderProblem(v)
  return problem ? { folder: fallback, refused: { set: v, problem } } : { folder: v.trim() }
}

/** A folder setting's folder (readFolderSetting). */
export const folderSetting = (key: string, fallback: string): string => readFolderSetting(key, fallback).folder

/** The notes folder when the setting names none (or one that can't be used). */
export const DEFAULT_FOLDER = '.code-notes'

/** The notes folder (codeNotes.folder, default DEFAULT_FOLDER), relative to the workspace folder. */
export const folderName = (): string => settingFolder(folderSetting('folder', DEFAULT_FOLDER))

export const notesDir = (folder: vscode.WorkspaceFolder): vscode.Uri => vscode.Uri.joinPath(folder.uri, folderName())

/** Code Journeys' own folder (notes, README): no notes on those. */
export const inNotesFolder = (uri: vscode.Uri) => uri.path.includes(`/${folderName()}/`)

/** Where a note file of `folder` goes when it is deleted (restore brings it back). */
export const trashUri = (folder: vscode.WorkspaceFolder, uri: vscode.Uri) => vscode.Uri.joinPath(notesDir(folder), '.trash', fileName(uri))

/** The README template (media/notes-README.template.md), read once: from out/src/notes/ to the extension's root. */
const README_TEMPLATE = path.join(__dirname, '..', '..', '..', 'media', 'notes-README.template.md')
let readmeTemplate: string | undefined

/** The README the extension writes into the notes folder (named `folder`): the note format, for agents, naming `person`. */
export function agentReadme(person: string, folder: string): string {
  readmeTemplate ??= fs.readFileSync(README_TEMPLATE, 'utf8')
  return fillReadme(readmeTemplate, person, folder)
}

const encoder = new TextEncoder()

/** The README (the format, for agents, naming `person`), written when it says something else. Never in a pull
 *  request's worktree: opening one must leave it clean (its notes folder came with the branch). */
export async function writeReadme(folder: vscode.WorkspaceFolder, person: string): Promise<void> {
  if (isPrWorktreeFolder(folder.uri.fsPath)) return
  const u = vscode.Uri.joinPath(notesDir(folder), 'README.md')
  const want = agentReadme(person, folderName())
  const have = (await readText(u)) ?? '' // none yet: ''
  if (have !== want) await wfs.writeFile(u, encoder.encode(want))
}

/** The notes folder's .gitignore, by the one rule (notesGitignore.ts): out of git, everything; shared through git,
 *  still not the trash (deleted notes). In a pull request's worktree: everything, and the branch's own is kept. */
export async function writeGitignore(folder: vscode.WorkspaceFolder): Promise<void> {
  if (folder.uri.scheme === 'file' && ignoreNotesInWorktree(folder.uri.fsPath, folderName())) return
  const text = gitignoreText({ ignoreInGit: cfg().get<boolean>('ignoreInGit', true), prWorktree: false })
  await wfs.writeFile(vscode.Uri.joinPath(notesDir(folder), GITIGNORE), encoder.encode(text))
}

/** A folder Code Journeys made or already uses (none yet, its README, or only note files), never someone else's. */
const isOurFolder = (entries: [string, vscode.FileType][] | undefined) =>
  !entries || entries.some(([n]) => n === 'README.md') || entries.every(([n]) => n.endsWith('.json'))

/** Before a note is written: the README, and the .gitignore of a folder of ours (always in a pull request's worktree). */
export async function setUpFolder(folder: vscode.WorkspaceFolder, person: string): Promise<void> {
  const dir = notesDir(folder)
  let entries: [string, vscode.FileType][] | undefined
  try { entries = await wfs.readDirectory(dir) } catch { entries = undefined /* a new folder */ }
  const inWorktree = folder.uri.scheme === 'file' && isPrWorktreeFolder(folder.uri.fsPath)
  if (inWorktree || (isOurFolder(entries) && !(await exists(vscode.Uri.joinPath(dir, GITIGNORE))))) await writeGitignore(folder)
  if (!(await exists(vscode.Uri.joinPath(dir, 'README.md')))) await writeReadme(folder, person)
}
