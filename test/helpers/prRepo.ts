// A forge and a clone for the pull request tests: an "upstream" repository with a pull request's head under
// refs/pull/<n>/head (as GitHub keeps it), and a clone of it (remote origin) on its own branch.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { gitRepo, type GitRepo } from './gitRepo'

export interface PrRepos {
  /** The folder both are in (removed by cleanup). */
  root: string
  upstream: GitRepo
  /** The clone's folder. */
  clone: string
  /** Runs git in the clone. */
  inClone(...args: string[]): string
  /** Adds a commit to pull request `pr` upstream (creating it); its sha. */
  pushPr(pr: number, files: Record<string, string>): string
  cleanup(): void
}

export function prRepos(): PrRepos {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-pr-'))
  const upstream = gitRepo({ prefix: 'cn-pr-upstream-' })
  const clone = path.join(root, 'hello')
  const env = upstream.env
  execFileSync('git', ['clone', '-q', upstream.dir, clone], { env })
  const inClone = (...args: string[]) => execFileSync('git', args, { cwd: clone, env, encoding: 'utf8' }).trim()
  inClone('config', 'user.name', 'A')
  inClone('config', 'user.email', 'a@example.com')
  const pushPr = (pr: number, files: Record<string, string>) => {
    const ref = `refs/pull/${pr}/head`
    const has = (() => { try { upstream.git('rev-parse', '--verify', ref); return true } catch { return false } })()
    upstream.git('checkout', '-q', '--detach', has ? ref : 'main')
    upstream.commit(`pr ${pr}`, files)
    const sha = upstream.git('rev-parse', 'HEAD')
    upstream.git('update-ref', ref, sha)
    upstream.git('checkout', '-q', 'main')
    return sha
  }
  const cleanup = () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.rmSync(`${clone}.worktrees`, { recursive: true, force: true })
    fs.rmSync(upstream.dir, { recursive: true, force: true })
  }
  return { root, upstream, clone, inClone, pushPr, cleanup }
}
