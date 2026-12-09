// The extension's vscode://<publisher>.code-notes/<route> links, each route its own handler: /link lights lines of a
// file (a terminal's or an agent's answer), /explain is an old script's request (requests.ts), /pr opens a pull
// request in a worktree of its clone (prs/). Which window acts on a link: core/linkRoute.ts.
import * as vscode from 'vscode'
import * as fs from 'fs'
import * as path from 'path'
import { claudeLinks, openPrLink } from './ports'
import { log } from '../platform/host'
import { fireAndForget } from '../platform/run'
import { routeDecision, routeOf } from '../core/linkRoute'
import { linkTarget } from '../core/linkUri'
import { explainLink } from './requests'

/** /link?file=…&start=…&end=…: the lines lit (a workspace-relative file in the first folder). */
async function onLink(uri: vscode.Uri): Promise<void> {
  const t = linkTarget(uri.query)
  if (!t) { log().warn(`link: no file or start: ${uri.toString(true)}`); return }
  const folder = vscode.workspace.workspaceFolders?.[0]
  const file = path.isAbsolute(t.file) || !folder ? vscode.Uri.file(t.file) : vscode.Uri.joinPath(folder.uri, t.file)
  await claudeLinks().light(file, t.start - 1, t.end - 1)
}

/** A path with its links resolved (as it is when it can't be). */
const realPath = (p: string) => fs.promises.realpath(p).catch(() => p)

/** Repository `repo` (a path) is an open folder of this window (by real path). */
async function openHere(repo: string): Promise<boolean> {
  const want = await realPath(repo)
  for (const f of vscode.workspace.workspaceFolders ?? []) if ((await realPath(f.uri.fsPath)) === want) return true
  return false
}

/** /explain?action=…&q=…[&repo=<path>]. */
const onExplain = (uri: vscode.Uri) => explainLink(uri.query)

/** /pr?repo=<owner/name>&pr=<n>&head=<sha>&…: handled in whichever window VS Code gives it to. */
const onPr = (uri: vscode.Uri) => openPrLink(uri.query)

const ROUTES: Record<string, (uri: vscode.Uri) => Promise<void>> = { '/link': onLink, '/explain': onExplain, '/pr': onPr }

/** A link to its route, unless another window should take it (logged then). */
async function route(uri: vscode.Uri): Promise<void> {
  const name = routeOf(uri.path)
  const handler = ROUTES[name]
  if (!handler) { log().warn(`unknown link: ${uri.toString(true)}`); return }
  if ((await routeDecision(name, uri.query, openHere)) === 'leave') {
    log().info(`${name}: a link for a repository not open in this window: left to that window`)
    return
  }
  await handler(uri)
}

/** The links' handler: each to its route (a trailing slash is the same route). */
export function registerUriRoutes(): vscode.Disposable {
  return vscode.window.registerUriHandler({ handleUri: (uri) => fireAndForget(route(uri), 'link') })
}
