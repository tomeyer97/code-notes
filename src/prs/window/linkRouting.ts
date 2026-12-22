// A /pr link between VS Code windows: the window it was clicked in hands it to the window that owns its worktree (or
// the repository's review window, reusing), which takes it and opens it itself; the protocol's files and timings are
// windowRegistry.ts'. Sending: handOff (the window found, the link handed, its answer waited for, that window brought to
// the front). Receiving: LinkReceiver (polls, takes each link at once and opens them one after the other: the sender
// never waits on a question or an error).
import * as fs from 'fs'
import * as vscode from 'vscode'
import { prLabel } from '../../core/prFailure'
import type { PrLink } from '../../core/prLink'
import { log } from '../../platform/host'
import { fireAndForget } from '../../platform/run'
import { folderUri } from './openFolders'
import { forgetRecent } from './recents'
import { LINK_TIMINGS, repoKeyOf, targetWindow, waitUntil, type LinksUnderway, type WindowBus, type WindowMode } from './windowRegistry'

/** One review window per repository ("reuse"), or a window per pull request ("new"): the setting. */
export const windowMode = (): WindowMode =>
  (vscode.workspace.getConfiguration('codeNotes.pullRequests').get<string>('window', 'reuse') === 'new' ? 'new' : 'reuse')

/** Another window has this pull request (or is the repository's review window): it takes the link; true when it did
 *  (and it is brought to the front). A window that doesn't answer is forgotten. */
export async function handOff(l: PrLink, query: string, bus: WindowBus, session: string): Promise<boolean> {
  const target = targetWindow(await bus.openWindows(), { repoKey: repoKeyOf(l), pr: l.pr, mode: windowMode() })
  if (!target || target.session === session) return false
  await bus.sendRequest(target.session, query)
  if (!(await bus.taken(target.session))) {
    log().info(`pull request ${prLabel(l)}: the window on ${target.worktree} did not answer; forgotten, opening it from here`)
    await bus.sayClosed(target.session)
    return false
  }
  log().info(`pull request ${prLabel(l)}: handed to the window on ${target.worktree}`)
  // Its folder is open there: VS Code brings that window to the front. A folder deleted meanwhile is made again by
  // that window first (VS Code would say "Path does not exist" and open nothing).
  if (await waitUntil(() => fs.existsSync(target.worktree), LINK_TIMINGS.folderBackMs, LINK_TIMINGS.folderPollMs)) {
    await vscode.commands.executeCommand('vscode.openFolder', folderUri(target.worktree), { forceNewWindow: true })
    forgetRecent(target.worktree)
  }
  return true
}

/** The links other windows hand to this one: looked for every requestPollMs once started, each taken at once and
 *  opened with `open` after the ones before it. */
export class LinkReceiver implements vscode.Disposable {
  private timer: NodeJS.Timeout | undefined
  private polling = false
  /** The handed links being opened here, one after the other. */
  private opening: Promise<void> = Promise.resolve()

  constructor(private readonly bus: WindowBus, private readonly session: string, private readonly underway: LinksUnderway, private readonly open: (query: string) => Promise<void>) {}

  start(): void {
    this.timer ??= setInterval(() => fireAndForget(this.poll(), 'prs: handed links'), LINK_TIMINGS.requestPollMs)
  }

  /** A link handed to this window, if any: taken now, opened after the ones before it. */
  async poll(): Promise<void> {
    if (this.polling) return
    this.polling = true
    try {
      const r = await this.bus.takeRequest(this.session)
      if (r) this.queue(() => this.open(r.query))
    } catch (e) {
      log().warn(`prs: taking a handed link: ${e}`)
    } finally {
      this.polling = false
    }
  }

  private queue(fn: () => Promise<void>): void {
    const before = this.opening
    this.opening = this.underway.track(() => before.then(fn)).catch((e) => log().warn(`prs: opening a handed link: ${e}`))
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
  }
}
