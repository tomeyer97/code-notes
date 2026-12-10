// What a pull request worktree is: its record, records/<key>.json in the extension's global storage, kept until the
// worktree is removed (a window opened again after a reload, the cleanup's list and the sidebar read it). Written when
// the worktree is made or opened, and brought up to date with what GitHub says (title, state). And ReviewStore: the
// one object the feature asks about records, review windows and handed links (windowRegistry.ts), for one storage
// folder. No vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { definedOnly } from '../../core/objects'
import type { PrRef } from '../../core/prTour'
import { readOwnJson, writeJsonFile } from '../../platform/jsonFile'
import { fireAndForget } from '../../platform/run'
import type { PrFields } from './intent'
import type { RecordedTour } from '../tour/ownTour'
import { recordedInfo, type PrInfo, type PrState } from '../prInfo'
import { pathKey } from '../prVocab'
import { openWindows, reviewDir, sayClosed, sayClosedNow, sayOpen, sendRequest, takeRequest, taken, type OpenWindow } from './windowRegistry'

/** What a pull request worktree is: the pull request, and what was learnt of it. */
export interface PrRecord {
  worktree: string
  host: string
  repo: string
  pr: number
  branch?: string
  base?: string
  author?: string
  fork?: boolean
  title?: string
  /** open, closed or merged, when GitHub said. */
  state?: PrState
  /** When the worktree was made or last opened (ISO). */
  seen: string
  /** The commit the worktree was last put at (commits on top of it are the person's own). */
  head?: string
  /** The person closed the tour (Close the PR Tour): it stays closed after a reload, until it is asked for. */
  closed?: boolean
  /** The tour the person was reading last (theirs, or the author's): it opens again after a reload. */
  tour?: RecordedTour
}

/** The pull request is done with: merged, or closed. */
export const isDone = (r: Pick<PrRecord, 'state'> | undefined) => r?.state === 'merged' || r?.state === 'closed'

/** The record of the pull request `p` (a link, or a window's intent) for its worktree at `worktree`, seen `now`. */
export function recordOf(p: PrFields, o: { worktree: string; fork?: boolean; now: Date; head?: string }): PrRecord {
  return definedOnly({
    worktree: o.worktree, host: p.host, repo: p.repo, pr: p.pr, seen: o.now.toISOString(), head: o.head,
    branch: p.branch || undefined,
    base: p.base || undefined,
    author: p.author || undefined,
    fork: o.fork,
  })
}

const recordFile = (storage: string, worktree: string) => path.join(reviewDir(storage, 'records'), `${pathKey(worktree)}.json`)

export const readRecord = (storage: string, worktree: string) => readOwnJson<PrRecord>(recordFile(storage, worktree))

/** Keeps `r` (merged over what was kept of its worktree). */
export async function keepRecord(storage: string, r: Partial<PrRecord> & { worktree: string }): Promise<PrRecord | undefined> {
  const was = await readRecord(storage, r.worktree)
  const next = { ...was, ...r, worktree: path.resolve(r.worktree) } as PrRecord
  if (!next.repo || !next.host || !next.pr) return undefined
  await writeJsonFile(recordFile(storage, r.worktree), next)
  return next
}

/** Every worktree's record kept (the cleanup lists them all, whichever clone is open). */
export async function readRecords(storage: string): Promise<PrRecord[]> {
  let names: string[]
  try { names = await fs.promises.readdir(reviewDir(storage, 'records')) } catch { return [] }
  const all = await Promise.all(names.filter((n) => n.endsWith('.json')).map((n) => readOwnJson<PrRecord>(path.join(reviewDir(storage, 'records'), n))))
  return all.filter((r): r is PrRecord => !!r && typeof r.worktree === 'string')
}

export const forgetRecord = (storage: string, worktree: string) => fs.promises.rm(recordFile(storage, worktree), { force: true })

/** Asks GitHub about a pull request (github.ts' prInfo; the tests' fake). */
export type AskGitHub = (ref: Pick<PrRef, 'host' | 'repo' | 'number'>) => Promise<PrInfo | undefined>

/** One storage folder's records, review windows and handed links; `ask`: GitHub, about a pull request. */
export class ReviewStore {
  constructor(readonly storage: string, private readonly ask: AskGitHub = async () => undefined) {}

  // ---------- records ----------
  read(worktree: string): Promise<PrRecord | undefined> { return readRecord(this.storage, worktree) }
  all(): Promise<PrRecord[]> { return readRecords(this.storage) }
  keep(r: Partial<PrRecord> & { worktree: string }): Promise<PrRecord | undefined> { return keepRecord(this.storage, r) }
  forget(worktree: string): Promise<void> { return forgetRecord(this.storage, worktree) }

  /** What GitHub says of pull request `ref` now (undefined: it can't be asked: offline, or a private repository and no
   *  sign-in). */
  github(ref: Pick<PrRef, 'host' | 'repo' | 'number'>): Promise<PrInfo | undefined> { return this.ask(ref) }

  /** What GitHub says of pull request `ref` now (undefined: it can't be asked); the worktree's record learns it too
   *  (written in the background). */
  async learn(worktree: string, ref: Pick<PrRef, 'host' | 'repo' | 'number'>): Promise<PrInfo | undefined> {
    const info = await this.ask(ref)
    if (info) fireAndForget(this.keep({ worktree, ...recordedInfo(info) }), 'pull request: record')
    return info
  }

  /** The worktree's record with GitHub's state brought up to date (when GitHub can be asked; a done one is not). */
  async refresh(worktree: string): Promise<PrRecord | undefined> {
    const rec = await this.read(worktree)
    if (!rec || isDone(rec)) return rec
    const info = await this.ask({ host: rec.host, repo: rec.repo, number: rec.pr })
    return info ? (await this.keep({ worktree, ...recordedInfo(info) })) ?? rec : rec
  }

  // ---------- windows and handed links (windowRegistry.ts) ----------
  sayOpen(w: OpenWindow): Promise<void> { return sayOpen(this.storage, w) }
  sayClosed(session: string): Promise<void> { return sayClosed(this.storage, session) }
  sayClosedNow(session: string): void { sayClosedNow(this.storage, session) }
  openWindows(now = Date.now()): Promise<OpenWindow[]> { return openWindows(this.storage, now) }
  sendRequest(session: string, query: string, now = Date.now()): Promise<void> { return sendRequest(this.storage, session, query, now) }
  takeRequest(session: string) { return takeRequest(this.storage, session) }
  taken(session: string, ms: number): Promise<boolean> { return taken(this.storage, session, ms) }
}
