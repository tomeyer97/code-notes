// The pull request a window's tour is about, as its controller (tourController.ts) and its page (prPage.ts) both see
// it: the intent the window was opened with, the worktree's folder, the change against the base branch (read once,
// and marked in the editor; its files with their diffs), the person's own tour file and the lookup of the pull
// request's tours.
import * as path from 'path'
import * as vscode from 'vscode'
import type { PrRef } from '../../core/prTour'
import type { Journeys } from '../../journeys/journeys'
import type { MapPanel } from '../../journeys/mapPanel'
import type { TourApi } from '../../tour/api'
import { log } from '../../platform/host'
import { fireAndForget } from '../../platform/run'
import { ChangeMarks } from './changeMarks'
import { diffArgs } from './diffView'
import type { PrIntent } from '../window/intent'
import { openFolderAt } from '../window/openFolders'
import { isOwn } from './ownTour'
import type { ReviewStore } from '../window/prRecords'
import { headOf, prDiff, remoteOf, type PrDiff } from './tourGit'
import { authorCopyFile, findPrTour, personalTourFile, type FoundTour, type LookupResult } from './tourLookup'

/** What the tour needs of the other features, and where it keeps its files. */
export interface PrTourPorts {
  journeys: Pick<Journeys, 'setTour' | 'followTo'>
  mapPanel: Pick<MapPanel, 'showOffer' | 'updateOffer' | 'update' | 'offering' | 'close' | 'journey'>
  tour: Pick<TourApi, 'walkJourney' | 'touring' | 'endJourney' | 'statusChanged' | 'podcast'>
  /** The extension's global storage folder (personal tours are kept there, never in the worktree). */
  storage: string
  /** The worktrees' records (and what GitHub says of their pull requests). */
  store: ReviewStore
  /** The extension's own skills folder (the copied prompt names the code-journey skill there). */
  skills: string
  /** The extension's id (publisher.name): its page in the Extensions view. */
  extensionId: string
}

/** A changed file of the pull request: its path (relative, and in the worktree) and its diff's arguments. */
export interface ChangedFileDiff { rel: string; abs: string; diff: [vscode.Uri, vscode.Uri, string] }

export class PrContext implements vscode.Disposable {
  /** The change as read, and the worktree's commit it was read at. */
  private diffRead: { head: string | undefined; diff: Promise<PrDiff | undefined> } | undefined
  private readonly marks: ChangeMarks

  constructor(readonly intent: PrIntent, readonly ports: PrTourPorts) {
    this.marks = new ChangeMarks(this.worktree)
  }

  get prNumber(): number { return this.intent.pr }

  /** The id of the pull request's tour as a journey ("pr-7"; also its branch when the link names none). */
  get journeyId(): string { return `pr-${this.prNumber}` }

  /** The worktree's workspace folder (the window was opened on it). */
  get folder(): vscode.WorkspaceFolder | undefined {
    return openFolderAt(this.intent.worktree) ?? vscode.workspace.workspaceFolders?.[0]
  }

  /** The worktree's path, as this window has it open. */
  get worktree(): string { return this.folder?.uri.fsPath ?? this.intent.worktree }

  get ref(): Pick<PrRef, 'host' | 'repo' | 'number'> {
    return { host: this.intent.host, repo: this.intent.repo, number: this.prNumber }
  }

  /** The person's own tour of the pull request (where a written or copied tour is saved). */
  get personalFile(): string { return personalTourFile({ personalDir: this.personalDir, ref: this.ref }) }

  /** The author's tour as the person refreshed it (beside their own tour, never in its place). */
  get copyFile(): string { return authorCopyFile({ personalDir: this.personalDir, ref: this.ref }) }

  private get personalDir(): string { return `${this.ports.storage}/pr-tours` }

  /** The pull request's tours as they are now. */
  lookup(): Promise<LookupResult> {
    return findPrTour({ worktree: this.worktree, branch: this.intent.branch, personalDir: this.personalDir, ref: this.ref })
  }

  /** The person's own tour as it is now, if it is one to walk. */
  async personal(): Promise<FoundTour | undefined> {
    return (await this.lookup()).all.find(isOwn)
  }

  /** The remote that is the pull request's repository in the worktree. */
  remote(): Promise<string | undefined> { return remoteOf(this.worktree, this.intent.host, this.intent.repo) }

  /** The change against the base branch, read once per commit the worktree is at (the base fetched in it), and marked in
   *  the editor. */
  async change(): Promise<PrDiff | undefined> {
    const head = await headOf(this.worktree)
    if (this.diffRead && this.diffRead.head === head) return this.diffRead.diff
    const diff = (async () => {
      const remote = await this.remote()
      const diff = remote ? await prDiff(this.worktree, remote, this.intent.base) : undefined
      if (diff) fireAndForget(this.marks.load(diff.from), 'pull request: mark the change')
      else this.say('the change could not be read from git (no base branch)')
      return diff
    })()
    this.diffRead = { head, diff }
    return diff
  }

  /** The changed files: each with its path in the worktree and the `vscode.diff` arguments of its change. */
  async changedFiles(): Promise<ChangedFileDiff[]> {
    const d = await this.change()
    if (!d) return []
    const wt = this.worktree
    return Promise.all(d.files.map(async (rel) => ({ rel, abs: path.join(wt, rel), diff: await diffArgs(wt, d.from, rel, this.prNumber) })))
  }

  /** A line in the log about this pull request. */
  say(s: string): void { log().info(`pull request #${this.prNumber} of ${this.intent.repo}: ${s}`) }

  dispose(): void { this.marks.dispose() }
}
