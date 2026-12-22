// The windows of pull request worktrees, across VS Code windows: small files in the extension's global storage, since
// windows share nothing else. Two kinds (a worktree's record, what it is, is prRecords.ts'):
//   windows/<session>.json   a window open on a pull request's worktree (its repository, its worktree), refreshed while
//                            it is open; one not refreshed for a while is closed (gone without saying so);
//   requests/<session>.json  a link handed to that window: it acts on it itself (its question in front of it, its tour
//                            opened again), and deletes the file as its answer.
// Which window takes a link (targetWindow): the one with that pull request's worktree; else, in "reuse" mode, the
// repository's review window the person used last (it switches to the new worktree). A window that closes, or doesn't
// take a link handed to it, is forgotten at once. The protocol's timings are LINK_TIMINGS; WindowBus is all of it for
// one storage folder; the sending and the receiving windows' sides are linkRouting.ts'. No vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { readOwnJson, writeJsonFile } from '../../platform/jsonFile'

/** A window open on a pull request's worktree; `at`: when it last said so; `focused`: when it last had the focus. */
export interface OpenWindow { session: string; worktree: string; repoKey: string; pr: number; at: number; focused?: number }

/** Every timing of the hand-off protocol, in one place: a link handed to a window can't time out before that window
 *  looked for it (handOffWaitMs is three of its requestPollMs). */
export const LINK_TIMINGS = {
  /** A review window says it is open this often… */
  heartbeatMs: 20_000,
  /** …and counts as open this long after it last said so (gone without saying: closed). */
  windowTtlMs: 60_000,
  /** A review window looks for a link handed to it this often. */
  requestPollMs: 500,
  /** The sender waits this long for the window to take the link, then acts on it itself (the window is forgotten). */
  handOffWaitMs: 1500,
  /** The sender looks whether it was taken this often. */
  takenPollMs: 100,
  /** A window that took a link may take this long to make its deleted worktree again (a fetch, a checkout)… */
  folderBackMs: 60_000,
  /** …and the sender looks for the folder this often. */
  folderPollMs: 250,
} as const

/** True once `done()` is, checked every `step` ms; false when it still isn't after `ms`. */
export async function waitUntil(done: () => boolean, ms: number, step: number): Promise<boolean> {
  for (let waited = 0; ; waited += step) {
    if (done()) return true
    if (waited >= ms) return false
    await new Promise((r) => setTimeout(r, step))
  }
}

/** The folder of one kind of file about review windows (prRecords.ts keeps its records beside them). */
export const reviewDir = (storage: string, kind: 'windows' | 'requests' | 'records') => path.join(storage, 'pr-review', kind)
const safe = (session: string) => session.replace(/[^A-Za-z0-9-]/g, '_')

// ---------- windows ----------

/** This window is open on `w.worktree` (said again every heartbeatMs). */
export const sayOpen = (storage: string, w: OpenWindow) => writeJsonFile(path.join(reviewDir(storage, 'windows'), `${safe(w.session)}.json`), w)

/** This window is closing (or no longer on a worktree). */
export const sayClosed = (storage: string, session: string) =>
  fs.promises.rm(path.join(reviewDir(storage, 'windows'), `${safe(session)}.json`), { force: true })

/** sayClosed, done before it returns (a closing window's extension host may not wait for a promise). */
export function sayClosedNow(storage: string, session: string): void {
  try { fs.rmSync(path.join(reviewDir(storage, 'windows'), `${safe(session)}.json`), { force: true }) } catch { /* gone */ }
}

/** The windows open now (said so within windowTtlMs). */
export async function openWindows(storage: string, now: number): Promise<OpenWindow[]> {
  let names: string[]
  try { names = await fs.promises.readdir(reviewDir(storage, 'windows')) } catch { return [] }
  const all = await Promise.all(names.filter((n) => n.endsWith('.json')).map((n) => readOwnJson<OpenWindow>(path.join(reviewDir(storage, 'windows'), n))))
  return all.filter((w): w is OpenWindow => !!w && now - w.at <= LINK_TIMINGS.windowTtlMs)
}

/** One review window per repository, or a window per pull request (the setting codeNotes.pullRequests.window). */
export type WindowMode = 'reuse' | 'new'

/**
 * The window that takes a link to pull request `pr` of `repoKey` (its worktree at `worktree`): the window on that
 * worktree; else in "reuse" mode the repository's review window the person focused last (every open window says it
 * is open as often as the others: that says nothing of which one is in use). Undefined: none, a new window opens.
 */
export function targetWindow(windows: readonly OpenWindow[], o: { repoKey: string; worktree?: string; pr: number; mode: WindowMode }): OpenWindow | undefined {
  const same = (w: OpenWindow) => w.repoKey === o.repoKey && w.pr === o.pr
  const exact = windows.find((w) => same(w) && (!o.worktree || path.resolve(w.worktree) === path.resolve(o.worktree)))
  if (exact || o.mode === 'new') return exact
  return [...windows].filter((w) => w.repoKey === o.repoKey).sort((a, b) => (b.focused ?? 0) - (a.focused ?? 0) || b.at - a.at)[0]
}

/**
 * The links this window is opening, from the click (or its hand-off) until each is open. Switching the window to another
 * folder reloads it: whatever else it was opening is gone without a word. So only the last one may switch it.
 */
export class LinksUnderway {
  private n = 0
  /** Another link than the one asking is being opened here, or waits for its turn. */
  get others(): boolean { return this.n > 1 }

  /** `open` counted from now (it may wait for its turn first) until it settles. */
  async track<T>(open: () => Promise<T>): Promise<T> {
    this.n++
    try { return await open() } finally { this.n-- }
  }
}

// ---------- requests ----------

/** A link handed to another window. */
export interface LinkRequest { query: string; at: number }

const requestFile = (storage: string, session: string) => path.join(reviewDir(storage, 'requests'), `${safe(session)}.json`)

/** Hands `query` to the window `session`. */
export const sendRequest = (storage: string, session: string, query: string, now: number) =>
  writeJsonFile(requestFile(storage, session), { query, at: now } satisfies LinkRequest)

/** The request for this window, taken (deleted: that is the answer the sender waits for). */
export async function takeRequest(storage: string, session: string): Promise<LinkRequest | undefined> {
  const file = requestFile(storage, session)
  const r = await readOwnJson<LinkRequest>(file)
  if (r) await fs.promises.rm(file, { force: true })
  return r
}

/** Waits until the window took the request (true), or `ms` passed (false: the request is withdrawn). */
export async function taken(storage: string, session: string, ms: number, poll: number = LINK_TIMINGS.takenPollMs): Promise<boolean> {
  const file = requestFile(storage, session)
  if (await waitUntil(() => !fs.existsSync(file), ms, poll)) return true
  await fs.promises.rm(file, { force: true })
  return false
}

/** The repository key of a record or a link: host/owner/name, in any case. */
export const repoKeyOf = (r: { host: string; repo: string }) => `${r.host}/${r.repo}`.toLowerCase()

/** The review windows and their handed links, for one storage folder. */
export class WindowBus {
  constructor(readonly storage: string) {}

  sayOpen(w: OpenWindow): Promise<void> { return sayOpen(this.storage, w) }
  sayClosed(session: string): Promise<void> { return sayClosed(this.storage, session) }
  sayClosedNow(session: string): void { sayClosedNow(this.storage, session) }
  openWindows(now = Date.now()): Promise<OpenWindow[]> { return openWindows(this.storage, now) }
  sendRequest(session: string, query: string, now = Date.now()): Promise<void> { return sendRequest(this.storage, session, query, now) }
  takeRequest(session: string): Promise<LinkRequest | undefined> { return takeRequest(this.storage, session) }
  /** The window `session` took the link handed to it within handOffWaitMs (else it is withdrawn). */
  taken(session: string): Promise<boolean> { return taken(this.storage, session, LINK_TIMINGS.handOffWaitMs) }
}
