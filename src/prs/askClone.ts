// The question when no clone of a pull request's repository is known: clone it into a folder the person picks, or
// locate the clone they have (refused, with the reason, when it has no remote for the repository).
import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { failureOfGit, PrFailure } from '../core/prFailure'
import { prName, type PrLink } from '../core/prLink'
import { gitTry, NETWORK_GIT } from '../platform/git'
import { inspectClone } from './cloneGit'
import { locateRefusal } from './clones'

/** One folder, picked in the system dialog. */
async function pickFolder(title: string, openLabel: string): Promise<string | undefined> {
  const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, title, openLabel })
  return picked?.[0]?.fsPath
}

/** Clones the repository into a folder of the parent the person picks; the clone's folder. */
async function cloneInto(l: PrLink): Promise<string | undefined> {
  const name = l.repo.split('/')[1]
  const parent = await pickFolder(`Where to clone ${l.repo}`, 'Clone Here')
  if (!parent) return undefined
  const dir = path.join(parent, name)
  if (fs.existsSync(dir)) throw new PrFailure('cloneTargetExists', dir)
  const r = await gitTry(parent, ['clone', '--', `https://${l.host}/${l.repo}.git`, dir], NETWORK_GIT)
  if (!r.ok) throw new PrFailure(failureOfGit(r.err, r.spawnFailed), `git clone: ${r.err}`)
  return dir
}

/** The folder of a clone the person has, asked until it is one (or they stop). */
async function locate(l: PrLink): Promise<string | undefined> {
  for (;;) {
    const dir = await pickFolder(`Your clone of ${l.repo}`, 'Use This Clone')
    if (!dir) return undefined
    const refusal = locateRefusal(await inspectClone(dir), l)
    if (!refusal) return dir
    const again = 'Locate Another…'
    if ((await vscode.window.showWarningMessage(refusal, again)) !== again) return undefined
  }
}

/** Asks where the clone is: cloned now or located. Undefined: the person cancelled. */
export async function askForClone(l: PrLink): Promise<string | undefined> {
  const clone = { label: `$(repo-clone) Clone ${l.repo}…`, run: () => cloneInto(l) }
  const have = { label: '$(folder) I have it: locate the folder…', run: () => locate(l) }
  const picked = await vscode.window.showQuickPick([clone, have], {
    title: `Pull request ${prName(l)}: where is your clone?`,
    placeHolder: 'No open folder or remembered clone has this repository as a remote',
    ignoreFocusOut: true,
  })
  return picked?.run()
}
