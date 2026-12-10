// Code Journeys: Open Pull Request…: a pull request by its number (of the open folder's repository) or its link,
// opened as its badge link would be (openPr.ts): also for repositories without the workflow, pull requests opened
// before it, or when the browser hand-off fails. Its head, branch, base and author come from GitHub's API; without it
// (a private repository and no sign-in) the head from git (`git ls-remote`), the branch unknown (then only a tour of
// your own is looked for).
import * as path from 'path'
import * as vscode from 'vscode'
import { remoteRepo, type RemoteRepo } from '../../core/gitRemote'
import { failureMessage } from '../../core/prFailure'
import { DEFAULT_HOST, isCommitSha, prLinkQuery, validLinkValue } from '../../core/prLink'
import { inspectClone } from './cloneGit'
import { openFolders } from '../window/openFolders'
import { showPrFailure } from './openPr'
import { readPrInput, type PrAsked } from './openPrInput'
import type { AskGitHub } from '../window/prRecords'
import { branchAt, lsRemoteSha } from '../tour/tourGit'

/** The open folder's repository (its origin first) and its clone, when it is one. */
async function repoHere(): Promise<(RemoteRepo & { dir: string; remote: string }) | undefined> {
  for (const f of openFolders()) {
    const info = await inspectClone(f.uri.fsPath)
    const remotes = [...(info?.remotes ?? [])].sort((a, b) => Number(b.name === 'origin') - Number(a.name === 'origin'))
    for (const r of remotes) {
      const repo = remoteRepo(r.url)
      if (repo && info) return { ...repo, dir: info.root, remote: r.name }
    }
  }
  return undefined
}

/** The pull request's head commit from git: through the open clone's remote when it is that repository (its
 *  credentials), else by its https URL. */
async function headFromGit(p: PrAsked, here: Awaited<ReturnType<typeof repoHere>>): Promise<string | undefined> {
  const same = here && here.host === p.host && here.repo.toLowerCase() === p.repo.toLowerCase()
  const [cwd, from] = same ? [here.dir, here.remote] : [path.resolve('/'), `https://${p.host}/${p.repo}.git`]
  const sha = await lsRemoteSha(cwd, [from, `refs/pull/${p.pr}/head`])
  return sha && isCommitSha(sha) ? sha : undefined
}

/** The branch of the pull request's repository at its head commit, from git (as headFromGit reaches it). */
async function branchFromGit(p: PrAsked, here: Awaited<ReturnType<typeof repoHere>>, head: string): Promise<string | undefined> {
  const same = here && here.host === p.host && here.repo.toLowerCase() === p.repo.toLowerCase()
  const [cwd, from] = same ? [here.dir, here.remote] : [path.resolve('/'), `https://${p.host}/${p.repo}.git`]
  return branchAt(cwd, from, head)
}

/** The command: asked, looked up, opened (`open`: the /pr link's query, as a link would hand it over). */
export async function openPrCommand(ask: AskGitHub, open: (query: string) => Promise<void>): Promise<void> {
  const here = await repoHere()
  const text = await vscode.window.showInputBox({
    title: 'Open Pull Request',
    prompt: here ? `A number of ${here.repo}, or a pull request's link` : 'A pull request\'s link',
    placeHolder: here ? '42, or https://github.com/owner/name/pull/42' : 'https://github.com/owner/name/pull/42',
    validateInput: (v) => (v.trim() ? (typeof readPrInput(v, here) === 'string' ? (readPrInput(v, here) as string) : undefined) : undefined),
  })
  if (!text) return
  const p = readPrInput(text, here)
  if (typeof p === 'string') return
  const ref = { host: p.host, repo: p.repo, number: p.pr }
  const found = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Looking up #${p.pr} of ${p.repo}…` }, async () => {
    const info = await ask(ref)
    if (info?.head) return { info, head: info.head, branch: info.branch }
    const head = await headFromGit(p, here)
    // Without GitHub: the branch of the repository at that head (then it is no fork's, and its shared tour is found).
    return head ? { info, head, branch: await branchFromGit(p, here, head) } : undefined
  })
  if (!found) return showPrFailure(failureMessage('prNotFound', p), p, true)
  const { info, head, branch } = found
  await open(prLinkQuery({
    repo: p.repo, pr: p.pr, head, host: p.host || DEFAULT_HOST,
    ...(branch && validLinkValue('branch', branch) ? { branch } : {}), ...(info?.base ? { base: info.base } : {}), ...(info?.author ? { author: info.author } : {}),
  }))
}
