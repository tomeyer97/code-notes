// Why a window was opened: the window that took a pull request link writes a pending intent for the worktree it opens
// (in the extension's global storage, a file keyed by the worktree's path); the new window reads and deletes it when
// it starts. An intent older than ten minutes is stale (the window it was for never came): ignored and deleted. No
// vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { definedOnly } from '../../core/objects'
import type { PrLink } from '../../core/prLink'
import { readOwnJson, writeJsonFile } from '../../platform/jsonFile'
import { pathKey } from '../prVocab'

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
  /** One line to show when the window opens (offline, commits kept on a branch). */
  notice?: string
  /** The person's edits were put back with conflicts in `files`; `ref` holds them as they were. */
  conflicts?: { ref: string; files: string[] }
  /** ISO time. */
  createdAt: string
}

/** How long an intent waits for its window. */
export const INTENT_TTL_MS = 10 * 60_000

const FOLDER = 'pr-intents'

/** The intent file of the worktree at `worktree` (one per worktree: a second link replaces the first). */
export function intentFile(storage: string, worktree: string): string {
  return path.join(storage, FOLDER, `${pathKey(worktree)}.json`)
}

/** What a link, an intent and a worktree's record all say of the pull request. */
export type PrFields = Pick<PrLink, 'host' | 'repo' | 'pr' | 'branch' | 'base' | 'author'>

/** The pull request's own fields of `p` (a link, an intent or a record), an empty one left out: what an intent and a
 *  record both keep of it. */
export function prFieldsOf(p: PrFields): PrFields {
  const { host, repo, pr, branch, base, author } = p
  return definedOnly({ host, repo, pr, branch: branch || undefined, base: base || undefined, author: author || undefined })
}

/** The intent of the pull request `p` (a link, or a worktree's record) for the worktree at `o.worktree`. */
export function intentOf(p: PrFields, o: { worktree: string; head: string; now: Date } & Pick<PrIntent, 'fork' | 'notice' | 'conflicts'>): PrIntent {
  return definedOnly({
    ...prFieldsOf(p),
    head: o.head,
    worktree: path.resolve(o.worktree),
    createdAt: o.now.toISOString(),
    fork: o.fork || undefined,
    notice: o.notice || undefined,
    conflicts: o.conflicts,
  })
}

/** Leaves the intent for the window that will open `worktree`. */
export async function writeIntent(storage: string, worktree: string, l: PrLink, head: string, now: Date, extra: Pick<PrIntent, 'fork' | 'notice' | 'conflicts'> = {}): Promise<PrIntent> {
  const intent = intentOf(l, { worktree, head, now, ...extra })
  await writeJsonFile(intentFile(storage, worktree), intent)
  return intent
}

/** The intent left for `worktree` (deleted as it is read); undefined when there is none, it is stale or unreadable. */
export async function takeIntent(storage: string, worktree: string, now: Date): Promise<PrIntent | undefined> {
  const file = intentFile(storage, worktree)
  const intent = await readOwnJson<PrIntent | null>(file)
  await fs.promises.rm(file, { force: true })
  if (!intent || typeof intent !== 'object') return undefined
  const age = now.getTime() - Date.parse(intent.createdAt)
  const mine = intent.worktree === path.resolve(worktree)
  return mine && age >= 0 && age <= INTENT_TTL_MS ? intent : undefined
}
