// What git says about a folder that may be a clone: the clone's own folder (a linked worktree's main one) and its
// remotes, and whether it has a branch checked out. No vscode here (unit-tested on temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { parseRemotes, type Remote } from '../../core/gitRemote'
import { gitOut, gitTry, QUICK_GIT } from '../../platform/git'

/** A clone as git sees it: its main working folder and its remotes. */
export interface CloneInfo { root: string; remotes: Remote[] }

/** A path with its links resolved (as it is when it can't be): git prints real paths. */
export const realPath = (p: string) => { try { return fs.realpathSync.native(p) } catch { return path.resolve(p) } }

/**
 * The clone `dir` belongs to: its main working folder (for a linked worktree, the clone it was added to) and its
 * remotes. Undefined when `dir` is no git working folder (or a bare repository).
 */
export async function inspectClone(dir: string): Promise<CloneInfo | undefined> {
  if (!fs.existsSync(dir)) return undefined
  const common = await gitTry(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir'], QUICK_GIT)
  if (!common.ok || path.basename(common.out) !== '.git') return undefined
  const remotes = await gitTry(dir, ['remote', '-v'], QUICK_GIT)
  return { root: realPath(path.dirname(common.out)), remotes: remotes.ok ? parseRemotes(remotes.out) : [] }
}

/** The folder `dir` has `branch` checked out (and, when `head` is given, at that commit). */
export async function checkedOut(dir: string, branch: string, head?: string): Promise<boolean> {
  const [b, h] = await Promise.all([gitOut(dir, ['branch', '--show-current']), head === undefined ? undefined : gitOut(dir, ['rev-parse', 'HEAD'])])
  return b === branch && (head === undefined || h === head)
}

/** The commit the worktree was last put at, from its own HEAD's reflog: its last checkout, or the `git worktree add`
 *  that made it (an entry without words); undefined: none said. */
export async function placedAt(wt: string): Promise<string | undefined> {
  const r = await gitTry(wt, ['log', '-g', '-n', '100', '--format=%H%x09%gs', 'HEAD'])
  if (!r.ok) return undefined
  return r.out.split('\n').map((l) => l.split('\t')).find(([, gs]) => !gs || gs.startsWith('checkout:'))?.[0]
}

/** How many commits of the person's own the worktree's HEAD has that nothing else keeps: made since it was last put
 *  somewhere (placedAt), on no branch, remote branch or tag. Removing the worktree loses them. 0 when it can't be told. */
export async function looseCommits(wt: string): Promise<number> {
  const from = await placedAt(wt)
  if (!from) return 0
  const n = await gitOut(wt, ['rev-list', '--count', 'HEAD', '--not', from, '--branches', '--remotes', '--tags'])
  return Number(n) || 0
}
