// The /pr link's flow: the link checked, the clone found, the pull request's worktree made or updated, its window
// opened (or focused) with the intent left for it. One progress notification while it works; a failure is one error
// in words (failureMessage), git's own output in the log. docs/pr-tours.md describes it.
import * as vscode from 'vscode'
import { brokenLinkMessage, failureMessage, PrFailure } from '../core/prFailure'
import { parsePrLink, prName, type PrLink } from '../core/prLink'
import { log, stored } from '../platform/host'
import { showError } from '../platform/run'
import { STATE } from '../platform/state'
import { askForClone } from './askClone'
import { inspectClone, realPath } from './cloneGit'
import { findClone, type CloneSources } from './clones'
import { writeIntent } from './intent'
import { prepareWorktree, type DirtyAnswer, type PrWorktree } from './worktree'

/** Where the extension leaves intents (its global storage folder) and what the window takes when it is the target. */
export interface OpenPrDeps {
  storage: string
  /** The worktree is open in this window already: it takes the intent itself. */
  takeHere(worktree: string): Promise<void>
}

/** The extension's sources of a clone: the open folders, the remembered clones, the person. */
function cloneSources(l: PrLink): CloneSources {
  const clones = stored().record(STATE.prClones)
  return {
    openFolders: () => (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme !== 'untitled').map((f) => f.uri.fsPath),
    inspect: inspectClone,
    remembered: (key) => clones.get(key),
    remember: (key, dir) => clones.set(key, dir),
    ask: () => askForClone(l),
  }
}

/** Edits in the existing worktree: the person decides (a modal; closing it cancels). */
async function askDirty(l: PrLink): Promise<DirtyAnswer | undefined> {
  const asIs = 'Open as Is', discard = 'Discard My Edits'
  const a = await vscode.window.showWarningMessage(
    `Your worktree of pull request ${prName(l)} has uncommitted changes.`,
    { modal: true, detail: `"${discard}" moves it to the pull request's latest commit; "${asIs}" keeps your edits on the commit it is at.` },
    asIs, discard,
  )
  return a === asIs ? 'asIs' : a === discard ? 'discard' : undefined
}

/** The worktree's folder as this window's kind of URI (a remote window opens a remote folder). */
function folderUri(path: string): vscode.Uri {
  const remote = vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme !== 'file' && f.uri.scheme !== 'untitled')
  return remote ? remote.uri.with({ path }) : vscode.Uri.file(path)
}

/** Opens the worktree in its own window (VS Code focuses the window that has it open already). */
async function openWindow(wt: PrWorktree, deps: OpenPrDeps): Promise<void> {
  const here = (vscode.workspace.workspaceFolders ?? []).some((f) => realPath(f.uri.fsPath) === realPath(wt.path))
  if (here) return deps.takeHere(wt.path)
  await vscode.commands.executeCommand('vscode.openFolder', folderUri(wt.path), { forceNewWindow: true })
}

/** Finds the clone, prepares the worktree, leaves the intent and opens the window; false: the person cancelled. */
async function openPr(l: PrLink, deps: OpenPrDeps): Promise<boolean> {
  const clone = await findClone(l, cloneSources(l))
  if (!clone) return false
  log().info(`pull request ${prName(l)}: clone ${clone.dir} (${clone.from}), remote ${clone.remote}`)
  const wt = await prepareWorktree(clone.dir, clone.remote, l, { askDirty: () => askDirty(l), log: (s) => log().info(s) })
  if (!wt) return false
  log().info(`pull request ${prName(l)}: worktree ${wt.path} ${wt.state} at ${wt.head}`)
  await writeIntent(deps.storage, wt.path, l, wt.head, new Date())
  await openWindow(wt, deps)
  return true
}

/** The /pr link: opened, with progress; a failure shown once, in words. */
export async function openPrLink(query: string, deps: OpenPrDeps): Promise<void> {
  const parsed = parsePrLink(query)
  if (!parsed.ok) { await showError(brokenLinkMessage(parsed.error)); return }
  const l = parsed.link
  const title = `Opening pull request ${prName(l)}…`
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () => openPr(l, deps))
  } catch (e) {
    const kind = e instanceof PrFailure ? e.kind : 'git'
    log().error(`pull request ${prName(l)}: ${e instanceof Error ? e.message : String(e)}`)
    await showError(failureMessage(kind, l))
  }
}
