// The /pr link's flow: the link checked (a host other than github.com asked about once), handed to the window that
// owns its worktree (or the repository's review window) when another window has it; else here: the clone found, the
// worktree made or updated, the window opened, switched to it (one review window per repository), or focused. One
// progress notification while it works; a failure is one error in words (failureMessage), git's own output in the log.
// docs/pr-tours.md describes it.
import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { brokenLinkMessage, failureMessage, prLabel, PrFailure } from '../../core/prFailure'
import { DEFAULT_HOST, parsePrLink, prWebUrl, type PrLink } from '../../core/prLink'
import { folderName } from '../../notes/notesFolder'
import { log, stored } from '../../platform/host'
import { fireAndForget, showError } from '../../platform/run'
import { STATE } from '../../platform/state'
import { worktreeName } from '../../platform/prWorktreeFolder'
import { askForClone } from './askClone'
import { checkedOut, inspectClone } from './cloneGit'
import { findClone, type CloneSources } from './clones'
import { writeIntent } from '../window/intent'
import { isOpenHere, openFolders } from '../window/openFolders'
import { forgetRecent } from '../window/recents'
import {
  checkedOutHere, dirtyQuestion, hostQuestion, keepButton, NEW_WINDOW, notOpened, ON_GITHUB, OPEN_THERE, openedNotice, openingTitle,
  ownCheckoutQuestion, REVIEW_WORKTREE, SAVE_AND_SWITCH, SWITCH_ANYWAY, switchQuestion, writingQuestion,
} from './openTexts'
import { recordOf, type ReviewStore } from '../window/prRecords'
import { linkWithGitHub } from '../prInfo'
import { expandHome, pathKey } from '../prVocab'
import { repoKeyOf, targetWindow, type WindowMode } from '../window/windowRegistry'
import { prepareWorktree, worktreePath, worktreesFolder, type DirtyAnswer, type DirtyInfo, type PrWorktree, type WorktreeFolders } from './prepareWorktree'

/** How long a window has to take a link handed to it before this window acts on it itself (an open window looks every
 *  half second; one that doesn't answer in this time is closed or stuck, and is forgotten). */
const HANDOFF_WAIT_MS = 1500
/** VS Code adds a folder to Open Recent each time it is opened (also to focus its window): taken off after this. */
const RECENT_AFTER_MS = 3000
/** How long a window that took a link may take to make its deleted worktree again (a fetch, a checkout). */
const FOLDER_BACK_MS = 60_000

/** `p` exists, or comes to within `ms`. */
async function appears(p: string, ms: number): Promise<boolean> {
  for (let waited = 0; !fs.existsSync(p); waited += 250) {
    if (waited >= ms) return false
    await new Promise((r) => setTimeout(r, 250))
  }
  return true
}

/** What the flow needs of the window it runs in. */
export interface OpenPrDeps {
  store: ReviewStore
  /** This window's session (vscode.env.sessionId). */
  session: string
  /** The worktree is open in this window already: it takes the intent itself. */
  takeHere(worktree: string): Promise<void>
  /** Hosts other than github.com the person said yes to. */
  hosts: { known(host: string): boolean; approve(host: string): Thenable<void> }
  /** The pull request whose tour is being written in this window, if any (switching away would stop it). */
  writing?(): number | undefined
}

const setting = <T>(key: string, fallback: T) => vscode.workspace.getConfiguration('codeNotes.pullRequests').get<T>(key) ?? fallback

/** One review window per repository ("reuse"), or a window per pull request ("new"). */
export const windowMode = (): WindowMode => (setting<string>('window', 'reuse') === 'new' ? 'new' : 'reuse')

/** Where the clone's pull request worktrees go: the setting's folder, else beside the clone; forks' in the extension's
 *  storage (outside the person's own trusted folders: Workspace Trust is inherited from a parent folder). */
export function worktreeFolders(clone: string, storage: string): WorktreeFolders {
  return { same: settingFolder() ?? worktreesFolder(clone), fork: path.join(storage, 'pr-worktrees', cloneId(clone)) }
}

/** The worktree folder setting's folder, when it is set (an absolute path, ~ expanded). */
function settingFolder(): string | undefined {
  const set = expandHome(setting<string>('worktreeFolder', '').trim())
  return set && path.isAbsolute(set) ? set : undefined
}

/** A clone's own name for folders kept about it: "shop-1a2b3c4d" (its name and its path's key). */
const cloneId = (clone: string) => `${path.basename(clone)}-${pathKey(clone, 8)}`

/** The folders that may hold pull request `l`'s review worktree already: its records' (the latest first), and its
 *  folder in the worktree folder setting's; those that exist. */
async function reviewedFolders(l: PrLink, store: ReviewStore): Promise<string[]> {
  const recs = (await store.all()).filter((r) => repoKeyOf(r) === repoKeyOf(l) && r.pr === l.pr).sort((a, b) => b.seen.localeCompare(a.seen))
  const set = settingFolder()
  return [...recs.map((r) => r.worktree), ...(set ? [worktreePath(set, l)] : [])].filter((p) => fs.existsSync(p))
}

/** The extension's sources of a clone: the review worktrees there are already, the open folders, the remembered
 *  clones, the person. */
function cloneSources(l: PrLink, store: ReviewStore): CloneSources {
  const clones = stored().record(STATE.prClones)
  return {
    reviewed: () => reviewedFolders(l, store),
    openFolders: () => openFolders().map((f) => f.uri.fsPath),
    inspect: inspectClone,
    remembered: (key) => clones.get(key),
    remember: (key, dir) => clones.set(key, dir),
    ask: () => askForClone(l, Object.values(clones.all())),
  }
}

/** Edits in the worktree and the pull request moved on: update keeping them, or cancel (a modal). */
async function askDirty(l: PrLink, info: DirtyInfo): Promise<DirtyAnswer | undefined> {
  const q = dirtyQuestion(worktreeName(l), info)
  const keep = keepButton(info)
  return (await vscode.window.showWarningMessage(q.message, { modal: true, detail: q.detail }, keep)) === keep ? 'keep' : undefined
}

/** The worktree's folder as this window's kind of URI (a remote window opens a remote folder). */
function folderUri(p: string): vscode.Uri {
  const remote = openFolders().find((f) => f.uri.scheme !== 'file')
  return remote ? remote.uri.with({ path: p }) : vscode.Uri.file(p)
}

/** This window's folder is a review window of the same repository (`samePr`: of this pull request): it switches to
 *  the new worktree ("reuse"). */
async function isReviewWindowOf(l: PrLink, deps: OpenPrDeps, samePr = false): Promise<boolean> {
  const mine = (await deps.store.openWindows()).find((w) => w.session === deps.session)
  return !!mine && mine.repoKey === repoKeyOf(l) && (!samePr || mine.pr === l.pr)
}

/** A tour being written here stops if the window switches: asked first. 'reuse': switch anyway; 'new': a window of
 *  its own; undefined: not opened (and said). */
async function mayStopWriting(l: PrLink, deps: OpenPrDeps): Promise<'reuse' | 'new' | undefined> {
  const writing = deps.writing?.()
  if (writing === undefined || writing === l.pr) return 'reuse'
  const q = writingQuestion(writing, l.pr)
  const a = await vscode.window.showWarningMessage(q.message, { modal: true, detail: q.detail }, SWITCH_ANYWAY, NEW_WINDOW)
  if (a === SWITCH_ANYWAY) return 'reuse'
  if (a === NEW_WINDOW) return 'new'
  fireAndForget(vscode.window.showInformationMessage(notOpened(l.pr)), 'pull request: not opened')
  return undefined
}

/** Unsaved files would make VS Code ask as the window switches to the next pull request, out of nowhere: asked here
 *  first (after a tour being written: mayStopWriting). 'reuse': saved, switch; 'new': a window of its own; undefined:
 *  not opened (and said). */
async function mayLeave(l: PrLink, deps: OpenPrDeps): Promise<'reuse' | 'new' | undefined> {
  const stop = await mayStopWriting(l, deps)
  if (stop !== 'reuse') return stop
  const dirty = vscode.workspace.textDocuments.filter((d) => d.isDirty)
  if (!dirty.length) return 'reuse'
  const q = switchQuestion(l.pr, dirty.map((d) => d.uri.path))
  const a = await vscode.window.showWarningMessage(q.message, { modal: true, detail: q.detail }, SAVE_AND_SWITCH, NEW_WINDOW)
  if (a === SAVE_AND_SWITCH && (await vscode.workspace.saveAll(true)) && !vscode.workspace.textDocuments.some((d) => d.isDirty)) return 'reuse'
  if (a === NEW_WINDOW) return 'new'
  fireAndForget(vscode.window.showInformationMessage(notOpened(l.pr)), 'pull request: not opened')
  return undefined
}

/** Opens the worktree: here (it is this window's folder), in this window instead of its own pull request (one
 *  review window per repository; unsaved files asked about first), or in its own window (VS Code focuses the window
 *  that has it open already). */
async function openWindow(l: PrLink, wt: PrWorktree, deps: OpenPrDeps): Promise<void> {
  if (isOpenHere(wt.path)) return deps.takeHere(wt.path)
  const reuse = windowMode() === 'reuse' && (await isReviewWindowOf(l, deps)) ? await mayLeave(l, deps) : 'new'
  if (!reuse) return
  await vscode.commands.executeCommand('vscode.openFolder', folderUri(wt.path), reuse === 'reuse' ? { forceReuseWindow: true } : { forceNewWindow: true })
  // A window already open on it is only focused: it doesn't take it off Open Recent again itself.
  if (reuse === 'new') forgetRecent(wt.path, RECENT_AFTER_MS)
}

/** The person's own clone has the pull request's branch checked out (its author, most likely): offered to open it there
 *  instead of a review worktree (a detached copy, where a fix would land on no branch). Asked once per pull request
 *  (the answer is remembered); never in the window on its review worktree already (`handed`: there it opens as it is).
 *  True: done (opened there, or cancelled); false: on to the review worktree. */
async function openOwnCheckout(l: PrLink, clone: string, handed: boolean): Promise<boolean> {
  if (!l.branch || !(await checkedOut(clone, l.branch))) return false
  const answers = stored().record(STATE.prOwnCheckout)
  const key = `${repoKeyOf(l)}#${l.pr}`
  let a: string | undefined = answers.get(key) === 'there' ? OPEN_THERE : answers.get(key) === 'review' || handed ? REVIEW_WORKTREE : undefined
  if (!a) {
    const q = ownCheckoutQuestion(l.branch, l.pr)
    a = await vscode.window.showInformationMessage(q.message, { modal: true, detail: q.detail }, OPEN_THERE, REVIEW_WORKTREE)
    if (a) await answers.set(key, a === OPEN_THERE ? 'there' : 'review')
  }
  if (a !== OPEN_THERE) return a === undefined
  if (isOpenHere(clone)) fireAndForget(vscode.window.showInformationMessage(checkedOutHere(l.branch)), 'pull request: own branch')
  else await vscode.commands.executeCommand('vscode.openFolder', folderUri(clone), { forceNewWindow: true })
  return true
}

/** Finds the clone, prepares the worktree, leaves the intent and opens the window; false: the person cancelled. The
 *  repository is spelled as the clone's remote spells it (GitHub's names are in any case: a link in another case must
 *  find the same worktree, record and tour). */
async function openPr(link: PrLink, deps: OpenPrDeps, handed: boolean): Promise<boolean> {
  // GitHub is asked meanwhile: its head, branches and author win over the link's (hints only), and it knows a fork.
  const asked = deps.store.github({ host: link.host, repo: link.repo, number: link.pr })
  const clone = await findClone(link, cloneSources(link, deps.store))
  if (!clone) return false
  const info = await asked
  const gh = linkWithGitHub(link, info)
  if (gh.changed.length) log().info(`pull request ${prLabel(link)}: GitHub says ${gh.changed.join(', ')} (the link's values were older)`)
  const l = clone.repo && clone.repo.toLowerCase() === link.repo.toLowerCase() ? { ...gh.link, repo: clone.repo } : gh.link
  // Handed to the window on its review worktree: that is where it opens, no question.
  if (await openOwnCheckout(l, clone.dir, handed && (await isReviewWindowOf(l, deps, true)))) return true
  log().info(`pull request ${prLabel(l)}: clone ${clone.dir} (${clone.from}), remote ${clone.remote}`)
  const wt = await prepareWorktree(clone.dir, clone.remote, l, {
    askDirty: (info) => askDirty(l, info), log: (s) => log().info(s), folders: worktreeFolders(clone.dir, deps.store.storage), notesFolder: folderName(),
    recordedFork: async (p) => (await deps.store.read(p))?.fork,
    recordedHead: async (p) => (await deps.store.read(p))?.head,
    ...(info ? { github: { fork: info.fork } } : {}),
  })
  if (!wt) return false
  log().info(`pull request ${prLabel(l)}: worktree ${wt.path} ${wt.state} at ${wt.head}${wt.fork ? ' (a fork)' : wt.fork === undefined ? ' (fork or not: unknown offline)' : ''}`)
  await deps.store.keep(recordOf(l, { worktree: wt.path, fork: wt.fork, now: new Date(), head: wt.head }))
  const notice = openedNotice(wt)
  await writeIntent(deps.store.storage, wt.path, l, wt.head, new Date(), { fork: wt.fork, notice, ...(wt.kept ? { conflicts: wt.kept } : {}) })
  await openWindow(l, wt, deps)
  return true
}

/** A host other than github.com: asked once ("only if your team uses it"); false: not opened. */
async function hostAllowed(l: PrLink, deps: OpenPrDeps): Promise<boolean> {
  if (l.host === DEFAULT_HOST || deps.hosts.known(l.host)) return true
  const q = hostQuestion(l)
  const a = await vscode.window.showWarningMessage(q.message, { modal: true, detail: q.detail }, q.yes)
  if (a !== q.yes) return false
  await deps.hosts.approve(l.host)
  return true
}

/** Another window has this pull request (or is the repository's review window): it takes the link; true when it did
 *  (and it is brought to the front). */
async function handOff(l: PrLink, query: string, deps: OpenPrDeps): Promise<boolean> {
  const target = targetWindow(await deps.store.openWindows(), { repoKey: repoKeyOf(l), pr: l.pr, mode: windowMode() })
  if (!target || target.session === deps.session) return false
  await deps.store.sendRequest(target.session, query)
  if (!(await deps.store.taken(target.session, HANDOFF_WAIT_MS))) {
    log().info(`pull request ${prLabel(l)}: the window on ${target.worktree} did not answer; forgotten, opening it from here`)
    await deps.store.sayClosed(target.session)
    return false
  }
  log().info(`pull request ${prLabel(l)}: handed to the window on ${target.worktree}`)
  // Its folder is open there: VS Code brings that window to the front. A folder deleted meanwhile is made again by
  // that window first (VS Code would say "Path does not exist" and open nothing).
  if (await appears(target.worktree, FOLDER_BACK_MS)) {
    await vscode.commands.executeCommand('vscode.openFolder', folderUri(target.worktree), { forceNewWindow: true })
    forgetRecent(target.worktree, RECENT_AFTER_MS)
  }
  return true
}

/** The button of a worktree folder that can't be used: the setting. */
const CHANGE_FOLDER = 'Change Worktree Folder'

/** A pull request that couldn't be opened, said in `message`; `onGitHub`: with Open on GitHub (its page there);
 *  `setting`: with Change Worktree Folder. */
export async function showPrFailure(message: string, l: Pick<PrLink, 'host' | 'repo' | 'pr'>, onGitHub: boolean, setting = false): Promise<void> {
  const a = await showError(message, ...(onGitHub ? [ON_GITHUB] : []), ...(setting ? [CHANGE_FOLDER] : []))
  if (onGitHub && a === ON_GITHUB) await vscode.env.openExternal(vscode.Uri.parse(prWebUrl(l)))
  if (a === CHANGE_FOLDER) await vscode.commands.executeCommand('workbench.action.openSettings', 'codeNotes.pullRequests.worktreeFolder')
}

/** The /pr link: opened, with progress; a failure shown once, in words (not waited for: a window taking handed links
 *  never waits on an error nobody answered). `handed`: another window handed it here. */
export async function openPrLink(query: string, deps: OpenPrDeps, handed = false): Promise<void> {
  const parsed = parsePrLink(query)
  if (!parsed.ok) { fireAndForget(showError(brokenLinkMessage(parsed.error)), 'pull request: broken link'); return }
  const l = parsed.link
  if (!(await hostAllowed(l, deps))) return
  if (!handed && (await handOff(l, query, deps))) return
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: openingTitle(l) }, () => openPr(l, deps, handed))
  } catch (e) {
    const f = e instanceof PrFailure ? e : undefined
    log().error(`pull request ${prLabel(l)}: ${e instanceof Error ? e.message : String(e)}`)
    const missing = f?.kind === 'prNotFound' || f?.kind === 'repoNotFound'
    const message = failureMessage(f?.kind ?? 'git', l, f?.folder, f?.why)
    fireAndForget(showPrFailure(message, l, missing, f?.kind === 'worktreeFolderBad'), 'pull request: failure')
  }
}
