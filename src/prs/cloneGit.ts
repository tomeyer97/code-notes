// What git says about a folder that may be a clone: the clone's own folder (a linked worktree's main one) and its
// remotes. No vscode here (unit-tested on temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { parseRemotes, type Remote } from '../core/gitRemote'
import { gitTry, QUICK_GIT } from '../platform/git'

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
