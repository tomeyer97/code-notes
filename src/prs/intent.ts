// Why a window was opened: the window that took a pull request link writes a pending intent for the worktree it opens
// (in the extension's global storage, a file keyed by the worktree's path); the new window reads and deletes it when
// it starts. An intent older than ten minutes is stale (the window it was for never came): ignored and deleted. No
// vscode here (unit-tested).
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import type { PrLink } from '../core/prLink'

/** What the new window is for: the pull request, the commit its worktree is at, and when that was asked. */
export interface PrIntent {
  repo: string
  pr: number
  /** The worktree's commit (the fetched head: it may be newer than the link's). */
  head: string
  branch?: string
  base?: string
  author?: string
  host: string
  /** The worktree's folder. */
  worktree: string
  /** The pull request comes from a fork. */
  fork?: boolean
  /** One line to show when the window opens (offline, edits kept in a stash). */
  notice?: string
  /** ISO time. */
  createdAt: string
}

/** How long an intent waits for its window. */
export const INTENT_TTL_MS = 10 * 60_000

const FOLDER = 'pr-intents'

/** The intent file of the worktree at `worktree` (one per worktree: a second link replaces the first). */
export function intentFile(storage: string, worktree: string): string {
  const key = createHash('sha256').update(path.resolve(worktree)).digest('hex').slice(0, 32)
  return path.join(storage, FOLDER, `${key}.json`)
}

/** Leaves the intent for the window that will open `worktree`. */
export async function writeIntent(storage: string, worktree: string, l: PrLink, head: string, now: Date, extra: Pick<PrIntent, 'fork' | 'notice'> = {}): Promise<PrIntent> {
  const intent: PrIntent = {
    repo: l.repo, pr: l.pr, head, host: l.host, worktree: path.resolve(worktree), createdAt: now.toISOString(),
    ...(l.branch ? { branch: l.branch } : {}), ...(l.base ? { base: l.base } : {}), ...(l.author ? { author: l.author } : {}),
    ...(extra.fork ? { fork: true } : {}), ...(extra.notice ? { notice: extra.notice } : {}),
  }
  const file = intentFile(storage, worktree)
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  await fs.promises.writeFile(file, JSON.stringify(intent, null, 2))
  return intent
}

/** The intent left for `worktree` (deleted as it is read); undefined when there is none, it is stale or unreadable. */
export async function takeIntent(storage: string, worktree: string, now: Date): Promise<PrIntent | undefined> {
  const file = intentFile(storage, worktree)
  let text: string
  try { text = await fs.promises.readFile(file, 'utf8') } catch { return undefined }
  await fs.promises.rm(file, { force: true })
  try {
    const intent = JSON.parse(text) as PrIntent
    const age = now.getTime() - Date.parse(intent.createdAt)
    const mine = intent.worktree === path.resolve(worktree)
    return mine && age >= 0 && age <= INTENT_TTL_MS ? intent : undefined
  } catch { return undefined }
}
