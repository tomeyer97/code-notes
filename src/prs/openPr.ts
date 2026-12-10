// The /pr link's flow: the link checked (a host other than github.com asked about once), handed to the window that
// owns its worktree (or the repository's review window) when another window has it; else here: the clone found, the
// worktree made or updated, the window opened, switched to it (one review window per repository), or focused. One
// progress notification while it works; a failure is one error in words (failureMessage), git's own output in the log.
// docs/pr-tours.md describes it.
import * as crypto from 'crypto'
import * as os from 'os'
import * as path from 'path'
import * as vscode from 'vscode'
import { brokenLinkMessage, failureMessage, prLabel, PrFailure } from '../core/prFailure'
import { DEFAULT_HOST, parsePrLink, type PrLink } from '../core/prLink'
import { log, stored } from '../platform/host'
import { showError } from '../platform/run'
import { STATE } from '../platform/state'
import { worktreeName } from '../platform/prWorktreeFolder'
import { askForClone } from './askClone'
import { inspectClone, realPath } from './cloneGit'
import { findClone, type CloneSources } from './clones'
import { writeIntent } from './intent'
import { dirtyQuestion, openedNotice } from './openTexts'
import { keepRecord, openWindows, repoKeyOf, sendRequest, taken, targetWindow, type WindowMode } from './reviewWindows'
import { prepareWorktree, worktreesFolder, type DirtyAnswer, type DirtyInfo, type PrWorktree, type WorktreeFolders } from './worktree'

/** How long a window has to take a link handed to it before this window acts on it itself. */
const HANDOFF_WAIT_MS = 3000

/** What the flow needs of the window it runs in. */
export interface OpenPrDeps {
  storage: string
  /** This window's session (vscode.env.sessionId). */
  session: string
  /** The worktree is open in this window already: it takes the intent itself. */
  takeHere(worktree: string): Promise<void>
  /** Hosts other than github.com the person said yes to. */
  hosts: { known(host: string): boolean; approve(host: string): Thenable<void> }
}

const setting = <T>(key: string, fallback: T) => vscode.workspace.getConfiguration('codeNotes.pullRequests').get<T>(key) ?? fallback

/** One review window per repository ("reuse"), or a window per pull request ("new"). */
export const windowMode = (): WindowMode => (setting<string>('window', 'reuse') === 'new' ? 'new' : 'reuse')

/** Where the clone's pull request worktrees go: the setting's folder, else beside the clone; forks' in the extension's
 *  storage (outside the person's own trusted folders: Workspace Trust is inherited from a parent folder). */
export function worktreeFolders(clone: string, storage: string): WorktreeFolders {
  const set = setting<string>('worktreeFolder', '').trim().replace(/^~(?=$|[\\/])/, os.homedir())
  const id = `${path.basename(clone)}-${crypto.createHash('sha256').update(path.resolve(clone)).digest('hex').slice(0, 8)}`
  return { same: set && path.isAbsolute(set) ? set : worktreesFolder(clone), fork: path.join(storage, 'pr-worktrees', id) }
}

/** The extension's sources of a clone: the open folders, the remembered clones, the person. */
function cloneSources(l: PrLink): CloneSources {
  const clones = stored().record(STATE.prClones)
  return {
    openFolders: () => (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme !== 'untitled').map((f) => f.uri.fsPath),
    inspect: inspectClone,
    remembered: (key) => clones.get(key),
    remember: (key, dir) => clones.set(key, dir),
    ask: () => askForClone(l, Object.values(clones.all())),
  }
}

/** Edits in the worktree and the pull request moved on: the person decides (a modal; closing it cancels). */
async function askDirty(l: PrLink, info: DirtyInfo): Promise<DirtyAnswer | undefined> {
  const keep = 'Update, Keep My Edits', asIs = 'Open as Is', discard = 'Discard My Edits'
  const q = dirtyQuestion(worktreeName(l), info)
  const a = await vscode.window.showWarningMessage(q.message, { modal: true, detail: q.detail }, keep, asIs, discard)
  return a === keep ? 'keep' : a === asIs ? 'asIs' : a === discard ? 'discard' : undefined
}

/** The worktree's folder as this window's kind of URI (a remote window opens a remote folder). */
function folderUri(p: string): vscode.Uri {
  const remote = vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme !== 'file' && f.uri.scheme !== 'untitled')
  return remote ? remote.uri.with({ path: p }) : vscode.Uri.file(p)
}

/** This window's folder is a review window of the same repository: it switches to the new worktree ("reuse"). */
async function isReviewWindowOf(l: PrLink, deps: OpenPrDeps): Promise<boolean> {
  const mine = (await openWindows(deps.storage, Date.now())).find((w) => w.session === deps.session)
  return !!mine && mine.repoKey === repoKeyOf(l)
}

/** Opens the worktree: here (it is this window's folder), in this window instead of its own pull request (one
 *  review window per repository), or in its own window (VS Code focuses the window that has it open already). */
async function openWindow(l: PrLink, wt: PrWorktree, deps: OpenPrDeps): Promise<void> {
  const here = (vscode.workspace.workspaceFolders ?? []).some((f) => realPath(f.uri.fsPath) === realPath(wt.path))
  if (here) return deps.takeHere(wt.path)
  const reuse = windowMode() === 'reuse' && (await isReviewWindowOf(l, deps))
  await vscode.commands.executeCommand('vscode.openFolder', folderUri(wt.path), reuse ? { forceReuseWindow: true } : { forceNewWindow: true })
}

/** Finds the clone, prepares the worktree, leaves the intent and opens the window; false: the person cancelled. */
async function openPr(l: PrLink, deps: OpenPrDeps): Promise<boolean> {
  const clone = await findClone(l, cloneSources(l))
  if (!clone) return false
  log().info(`pull request ${prLabel(l)}: clone ${clone.dir} (${clone.from}), remote ${clone.remote}`)
  const wt = await prepareWorktree(clone.dir, clone.remote, l, {
    askDirty: (info) => askDirty(l, info), log: (s) => log().info(s), folders: worktreeFolders(clone.dir, deps.storage),
  })
  if (!wt) return false
  log().info(`pull request ${prLabel(l)}: worktree ${wt.path} ${wt.state} at ${wt.head}${wt.fork ? ' (a fork)' : ''}`)
  await keepRecord(deps.storage, {
    worktree: wt.path, host: l.host, repo: l.repo, pr: l.pr, fork: wt.fork, seen: new Date().toISOString(),
    ...(l.branch ? { branch: l.branch } : {}), ...(l.base ? { base: l.base } : {}), ...(l.author ? { author: l.author } : {}),
  })
  const notice = openedNotice(wt)
  await writeIntent(deps.storage, wt.path, l, wt.head, new Date(), { fork: wt.fork, ...(notice ? { notice } : {}) })
  await openWindow(l, wt, deps)
  return true
}

/** A host other than github.com: asked once ("only if your team uses it"); false: not opened. */
async function hostAllowed(l: PrLink, deps: OpenPrDeps): Promise<boolean> {
  if (l.host === DEFAULT_HOST || deps.hosts.known(l.host)) return true
  const yes = `Open from ${l.host}`
  const a = await vscode.window.showWarningMessage(`Open pull requests from ${l.host}?`, {
    modal: true, detail: `This link is to ${l.host}/${l.repo}, not github.com. Open it only if your team uses ${l.host}: its code will be fetched from there.`,
  }, yes)
  if (a !== yes) return false
  await deps.hosts.approve(l.host)
  return true
}

/** Another window has this pull request (or is the repository's review window): it takes the link; true when it did
 *  (and it is brought to the front). */
async function handOff(l: PrLink, query: string, deps: OpenPrDeps): Promise<boolean> {
  const target = targetWindow(await openWindows(deps.storage, Date.now()), { repoKey: repoKeyOf(l), pr: l.pr, mode: windowMode() })
  if (!target || target.session === deps.session) return false
  await sendRequest(deps.storage, target.session, query, Date.now())
  if (!(await taken(deps.storage, target.session, HANDOFF_WAIT_MS))) {
    log().info(`pull request ${prLabel(l)}: the window on ${target.worktree} did not answer; opening it from here`)
    return false
  }
  log().info(`pull request ${prLabel(l)}: handed to the window on ${target.worktree}`)
  // Its folder is open there: VS Code brings that window to the front.
  await vscode.commands.executeCommand('vscode.openFolder', folderUri(target.worktree), { forceNewWindow: true })
  return true
}

/** The /pr link: opened, with progress; a failure shown once, in words. `handed`: another window handed it here. */
export async function openPrLink(query: string, deps: OpenPrDeps, handed = false): Promise<void> {
  const parsed = parsePrLink(query)
  if (!parsed.ok) { await showError(brokenLinkMessage(parsed.error)); return }
  const l = parsed.link
  if (!(await hostAllowed(l, deps))) return
  if (!handed && (await handOff(l, query, deps))) return
  const title = `Opening pull request ${prLabel(l)}…`
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () => openPr(l, deps))
  } catch (e) {
    const kind = e instanceof PrFailure ? e.kind : 'git'
    log().error(`pull request ${prLabel(l)}: ${e instanceof Error ? e.message : String(e)}`)
    await showError(failureMessage(kind, l))
  }
}
