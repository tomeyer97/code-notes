// The windows of pull request worktrees, across VS Code windows: small files in the extension's global storage, since
// windows share nothing else. Three kinds:
//   windows/<session>.json   a window open on a pull request's worktree (its repository, its worktree), refreshed while
//                            it is open; one not refreshed for a while is closed (gone without saying so);
//   requests/<session>.json  a link handed to that window: it acts on it itself (its question in front of it, its tour
//                            opened again), and deletes the file as its answer;
//   records/<hash>.json      what a worktree is (its pull request), kept until the worktree is removed: a window opened
//                            again after a reload, the cleanup's list and the sidebar read it.
// Which window takes a link (targetWindow): the one with that pull request's worktree; else, in "reuse" mode, the
// repository's review window (it switches to the new worktree). No vscode here (unit-tested).
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'

/** A window open on a pull request's worktree. */
export interface ReviewWindow { session: string; worktree: string; repoKey: string; pr: number; at: number }

/** How long a window counts as open after it last said so (it says every HEARTBEAT_MS). */
export const HEARTBEAT_MS = 20_000
export const WINDOW_TTL_MS = 3 * HEARTBEAT_MS

const dir = (storage: string, kind: 'windows' | 'requests' | 'records') => path.join(storage, 'pr-review', kind)
const safe = (session: string) => session.replace(/[^A-Za-z0-9-]/g, '_')
const hash = (s: string) => createHash('sha256').update(path.resolve(s)).digest('hex').slice(0, 32)

async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await fs.promises.readFile(file, 'utf8')) as T } catch { return undefined }
}
async function writeJson(file: string, v: unknown): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await fs.promises.writeFile(tmp, JSON.stringify(v, null, 2))
  await fs.promises.rename(tmp, file)
}

// ---------- windows ----------

/** This window is open on `w.worktree` (said again every HEARTBEAT_MS). */
export const sayOpen = (storage: string, w: ReviewWindow) => writeJson(path.join(dir(storage, 'windows'), `${safe(w.session)}.json`), w)

/** This window is closing (or no longer on a worktree). */
export const sayClosed = (storage: string, session: string) =>
  fs.promises.rm(path.join(dir(storage, 'windows'), `${safe(session)}.json`), { force: true })

/** The windows open now (said so within WINDOW_TTL_MS). */
export async function openWindows(storage: string, now: number): Promise<ReviewWindow[]> {
  let names: string[]
  try { names = await fs.promises.readdir(dir(storage, 'windows')) } catch { return [] }
  const all = await Promise.all(names.filter((n) => n.endsWith('.json')).map((n) => readJson<ReviewWindow>(path.join(dir(storage, 'windows'), n))))
  return all.filter((w): w is ReviewWindow => !!w && now - w.at <= WINDOW_TTL_MS)
}

/** One review window per repository, or a window per pull request (the setting codeNotes.pullRequests.window). */
export type WindowMode = 'reuse' | 'new'

/**
 * The window that takes a link to pull request `pr` of `repoKey` (its worktree at `worktree`): the window on that
 * worktree; else in "reuse" mode the repository's review window (most recently said open). Undefined: none, a new
 * window opens.
 */
export function targetWindow(windows: readonly ReviewWindow[], o: { repoKey: string; worktree?: string; pr: number; mode: WindowMode }): ReviewWindow | undefined {
  const same = (w: ReviewWindow) => w.repoKey === o.repoKey && w.pr === o.pr
  const exact = windows.find((w) => same(w) && (!o.worktree || path.resolve(w.worktree) === path.resolve(o.worktree)))
  if (exact || o.mode === 'new') return exact
  return [...windows].filter((w) => w.repoKey === o.repoKey).sort((a, b) => b.at - a.at)[0]
}

// ---------- requests ----------

/** A link handed to another window. */
export interface LinkRequest { query: string; at: number }

const requestFile = (storage: string, session: string) => path.join(dir(storage, 'requests'), `${safe(session)}.json`)

/** Hands `query` to the window `session`. */
export const sendRequest = (storage: string, session: string, query: string, now: number) =>
  writeJson(requestFile(storage, session), { query, at: now } satisfies LinkRequest)

/** The request for this window, taken (deleted: that is the answer the sender waits for). */
export async function takeRequest(storage: string, session: string): Promise<LinkRequest | undefined> {
  const file = requestFile(storage, session)
  const r = await readJson<LinkRequest>(file)
  if (r) await fs.promises.rm(file, { force: true })
  return r
}

/** Waits until the window took the request (true), or `ms` passed (false: the request is withdrawn). */
export async function taken(storage: string, session: string, ms: number, poll = 100): Promise<boolean> {
  const file = requestFile(storage, session)
  for (let waited = 0; waited < ms; waited += poll) {
    if (!fs.existsSync(file)) return true
    await new Promise((r) => setTimeout(r, poll))
  }
  if (!fs.existsSync(file)) return true
  await fs.promises.rm(file, { force: true })
  return false
}

// ---------- records ----------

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
  /** open, closed or merged, when GitHub said; and when it was last asked (ISO). */
  state?: 'open' | 'closed' | 'merged'
  /** When the worktree was made or last opened (ISO). */
  seen: string
}

const recordFile = (storage: string, worktree: string) => path.join(dir(storage, 'records'), `${hash(worktree)}.json`)

export const readRecord = (storage: string, worktree: string) => readJson<PrRecord>(recordFile(storage, worktree))

/** Keeps `r` (merged over what was kept of its worktree). */
export async function keepRecord(storage: string, r: Partial<PrRecord> & { worktree: string }): Promise<PrRecord | undefined> {
  const was = await readRecord(storage, r.worktree)
  const next = { ...was, ...r, worktree: path.resolve(r.worktree) } as PrRecord
  if (!next.repo || !next.host || !next.pr) return undefined
  await writeJson(recordFile(storage, r.worktree), next)
  return next
}

export const forgetRecord = (storage: string, worktree: string) => fs.promises.rm(recordFile(storage, worktree), { force: true })

/** The repository key of a record or a link: host/owner/name, in any case. */
export const repoKeyOf = (r: { host: string; repo: string }) => `${r.host}/${r.repo}`.toLowerCase()
