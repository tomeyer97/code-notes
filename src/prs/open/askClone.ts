// The question when no clone of a pull request's repository is known: clone it (into the folder the other clones are
// in, shown as the resulting path; or another folder), or locate the clone the person has (refused, with the reason
// and a way to clone instead, when it has no remote for the repository).
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as vscode from 'vscode'
import { failureOfGit, prLabel, PrFailure } from '../../core/prFailure'
import type { PrLink } from '../../core/prLink'
import { gitTry, NETWORK_GIT } from '../../platform/git'
import { repoName } from '../../platform/prWorktreeFolder'
import { inspectClone } from './cloneGit'
import { expandHome } from '../prVocab'
import { cloneParent, locateRefusal } from './clones'

/** One folder, picked in the system dialog, starting in `start`. */
async function pickFolder(title: string, openLabel: string, start?: string): Promise<string | undefined> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFolders: true, canSelectFiles: false, canSelectMany: false, title, openLabel,
    ...(start && fs.existsSync(start) ? { defaultUri: vscode.Uri.file(start) } : {}),
  })
  return picked?.[0]?.fsPath
}

/** "~/src/hello" for a path in the home folder. */
const shown = (p: string) => (p.startsWith(os.homedir() + path.sep) ? `~${p.slice(os.homedir().length)}` : p)

/** VS Code's own setting for where clones go, when set. */
function defaultCloneDir(): string | undefined {
  const d = vscode.workspace.getConfiguration('git').get<string>('defaultCloneDirectory')
  return d ? expandHome(d) : undefined
}

/** Clones the repository into `parent`/<name>; the clone's folder. */
async function cloneInto(l: PrLink, parent: string): Promise<string> {
  const dir = path.join(parent, repoName(l))
  if (fs.existsSync(dir)) throw new PrFailure('cloneTargetExists', dir)
  const r = await gitTry(parent, ['clone', '--', `https://${l.host}/${l.repo}.git`, dir], NETWORK_GIT)
  if (!r.ok) throw new PrFailure(failureOfGit(r.err, r.spawnFailed), `git clone: ${r.err}`)
  return dir
}

/** Clones into a folder the person picks (the dialog starts where the other clones are). */
async function cloneElsewhere(l: PrLink, start?: string): Promise<string | undefined> {
  const parent = await pickFolder(`Where to clone ${l.repo}`, 'Clone Here', start)
  return parent ? cloneInto(l, parent) : undefined
}

/** The folder of a clone the person has, asked until it is one (or they clone it instead, or stop). */
async function locate(l: PrLink, start?: string): Promise<string | undefined> {
  for (;;) {
    const dir = await pickFolder(`Your clone of ${l.repo}`, 'Use This Clone', start)
    if (!dir) return undefined
    const refusal = locateRefusal(dir, await inspectClone(dir), l)
    if (!refusal) return dir
    const again = 'Locate Another…', clone = `Clone ${l.repo}…`
    const a = await vscode.window.showWarningMessage(refusal, again, clone)
    if (a === clone) return cloneElsewhere(l, start)
    if (a !== again) return undefined
  }
}

/** Asks where the clone is: cloned now (where the other clones are, or elsewhere) or located. Undefined: cancelled. */
export async function askForClone(l: PrLink, remembered: readonly string[]): Promise<string | undefined> {
  const parent = cloneParent(remembered, defaultCloneDir())
  const target = parent && path.join(parent, repoName(l))
  const items = [
    ...(target && !fs.existsSync(target) ? [{ label: `$(repo-clone) Clone to ${shown(target)}`, run: () => cloneInto(l, parent!) }] : []),
    { label: `$(repo-clone) Clone ${l.repo} into…`, run: () => cloneElsewhere(l, parent) },
    { label: '$(folder) I have it: locate the folder…', run: () => locate(l, parent) },
  ]
  const picked = await vscode.window.showQuickPick(items, {
    title: `Pull request ${prLabel(l)}: where is your clone?`,
    placeHolder: 'No open folder or remembered clone has this repository as a remote',
    ignoreFocusOut: true,
  })
  return picked?.run()
}
