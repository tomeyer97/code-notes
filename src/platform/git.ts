// The extension host's git: one asynchronous runner (spawnGit: its environment, its limits) under gitRaw and gitTry,
// the limits it runs with by kind of call (DEFAULT_GIT, QUICK_GIT, HISTORY_GIT, NETWORK_GIT), and the parsers of `git status --porcelain=v2 -z`. No
// vscode here: unit tests use it as is.
//
// Not the only git runner yet: the understanding CLI has its own two (cli/understanding/git.ts: `git`, synchronous,
// 64 MiB, no timeout, run on a worker thread with READ_ONLY_GIT; `gitRun` for commit and push, 60 s). The CLI is plain
// JavaScript today; once it is TypeScript it can use these limits too.
import { execFile, type ExecFileException } from 'child_process'
import { existsSync } from 'fs'

/**
 * The environment of the extension's git commands: no optional lock (a `git status` then never rewrites the index, so
 * another watcher, VS Code's Git view or ours, sees no change). A command that writes still takes the locks it needs.
 */
export const READ_ONLY_GIT: NodeJS.ProcessEnv = { GIT_OPTIONAL_LOCKS: '0' }

/** How long a git command may take (then the caller sees undefined), and how much output it may print. */
export interface GitLimits {
  timeoutMs?: number
  maxBuffer?: number
  /** More environment for this call (a temporary index: GIT_INDEX_FILE). */
  env?: Record<string, string>
}

/** Every call unless it says otherwise: reads, and the check's small local writes (add, commit, pull). Output: execFile's
 *  default, 1 MiB. */
export const DEFAULT_GIT = { timeoutMs: 5000 } as const satisfies GitLimits
/** Identity and branch reads on the way to drawing a note: a git that hangs is given up sooner. */
export const QUICK_GIT = { timeoutMs: 3000 } as const satisfies GitLimits
/** A long history's log (the renames since a journey's commit): more output than 1 MiB. */
export const HISTORY_GIT = { maxBuffer: 8 << 20 } as const satisfies GitLimits
type GitDone = (err: ExecFileException | null, out: string, errOut: string) => void

/** git run in `cwd` with READ_ONLY_GIT (plus `env`, then the call's own) and `limits` over DEFAULT_GIT. */
function spawnGit(cwd: string, args: string[], limits: GitLimits, env: Record<string, string>, done: GitDone): void {
  const all = { ...process.env, ...READ_ONLY_GIT, ...env, ...limits.env }
  const max = limits.maxBuffer ? { maxBuffer: limits.maxBuffer } : {} // an undefined maxBuffer would lift the limit
  execFile('git', args, { cwd, env: all, timeout: limits.timeoutMs ?? DEFAULT_GIT.timeoutMs, ...max }, (err, out, errOut) => {
    done(err, String(out), String(errOut))
  })
}

/** git's output as printed, or undefined when it fails. With READ_ONLY_GIT; `limits` over DEFAULT_GIT. */
export function gitRaw(repo: string, args: string[], limits: GitLimits = {}): Promise<string | undefined> {
  return new Promise((resolve) => spawnGit(repo, args, limits, {}, (err, out) => resolve(err ? undefined : out)))
}

/** git's output (trimmed), or undefined when it fails; `allowEmpty`: an empty output is '' (else undefined). With READ_ONLY_GIT. */
export async function gitOut(repo: string, args: string[], allowEmpty = false, limits?: GitLimits): Promise<string | undefined> {
  const out = await gitRaw(repo, args, limits)
  return out === undefined ? undefined : out.trim() || (allowEmpty ? '' : undefined)
}

/** The paths of the entries of `git status --porcelain=v2 -z` output (renames: the new path; headers skipped). */
export function statusPaths(out: string): string[] {
  const recs = out.split('\0')
  const paths: string[] = []
  // Fields before the path: "1 XY sub mH mI mW hH hI path", "2 XY sub mH mI mW hH hI Xscore path\0orig",
  // "u XY sub m1 m2 m3 mW h1 h2 h3 path", "? path", "! path".
  const skip: Record<string, number> = { '1': 8, '2': 9, u: 10, '?': 1, '!': 1 }
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i]
    const n = skip[r[0]]
    if (!r || r[1] !== ' ' || n === undefined) continue
    const p = r.split(' ').slice(n).join(' ')
    if (p) paths.push(p)
    if (r[0] === '2') i++ // the original path follows as its own record
  }
  return paths
}

/** The branch `git status --porcelain=v2 --branch` names ("(detached)" when HEAD is detached), or undefined. */
export function statusBranch(out: string): string | undefined {
  for (const r of out.split('\0')) if (r.startsWith('# branch.head ')) return r.slice('# branch.head '.length)
  return undefined
}

/** A git command's whole outcome, for the callers that say why it failed. */
export interface GitResult {
  ok: boolean
  /** Its output, trimmed. */
  out: string
  /** Its error output, trimmed (git's progress lines included). */
  err: string
  /** git itself could not be started (not installed, not on the PATH). */
  spawnFailed: boolean
}

/** Network calls (fetch, clone) and checkouts of a whole tree: minutes, not seconds. */
export const NETWORK_GIT = { timeoutMs: 10 * 60_000, maxBuffer: 8 << 20 } as const satisfies GitLimits

/**
 * No hooks for this call: git run on a pull request's code (its review worktree, a fetch of it). A clone whose
 * core.hooksPath is relative (.githooks, .husky) would otherwise run the hooks the pull request itself ships, on a
 * checkout or any ref update. Set through git's environment, which outranks the repository's config.
 */
const NO_HOOKS_ENV = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' }
export const noHooks = (limits: GitLimits = {}): GitLimits => ({ ...limits, env: { ...limits.env, ...NO_HOOKS_ENV } })

/**
 * git's outcome, never a rejection. Unlike gitRaw it may ask nothing: no terminal prompt for credentials (a link
 * clicked in a browser must not hang on a password nobody sees). With READ_ONLY_GIT; `limits` over DEFAULT_GIT.
 */
export function gitTry(cwd: string, args: string[], limits: GitLimits = {}): Promise<GitResult> {
  return new Promise((resolve) => spawnGit(cwd, args, limits, { GIT_TERMINAL_PROMPT: '0' }, (err, out, errOut) => {
    // ENOENT is also a missing working folder: only with the folder there is it git that is missing.
    const spawnFailed = (err as NodeJS.ErrnoException | null)?.code === 'ENOENT' && existsSync(cwd)
    const why = err?.killed ? 'git timed out' : err && !spawnFailed ? err.message : ''
    resolve({ ok: !err, out: out.trim(), err: errOut.trim() || why, spawnFailed })
  }))
}

/** A name no other fetch uses, in this window or another. */
let fetches = 0
const fetchRef = () => `refs/code-notes/fetch/${process.pid}-${Date.now().toString(36)}-${++fetches}`

/**
 * Fetches `ref` (a full ref name) of `remote`: git's outcome, its `out` the fetched commit. Never read from FETCH_HEAD:
 * that is one file per checkout, and another window, or VS Code's own background fetch, may write it before it is read
 * (a pull request then opened at another one's commit). The commit comes through a ref of this call's own, removed after.
 */
export async function fetchCommit(cwd: string, remote: string, ref: string): Promise<GitResult> {
  const limits = noHooks(NETWORK_GIT), mine = fetchRef()
  const fetched = await gitTry(cwd, ['fetch', '--no-tags', '--', remote, `+${ref}:${mine}`], limits)
  if (!fetched.ok) return fetched
  const commit = await gitTry(cwd, ['rev-parse', '--verify', `${mine}^{commit}`])
  await gitTry(cwd, ['update-ref', '-d', mine], limits)
  return commit
}

/** The repository at `dir` has commit `sha` (false for none, or anything that is no commit). */
export async function hasCommit(dir: string, sha: string | undefined): Promise<boolean> {
  return !!sha && (await gitTry(dir, ['cat-file', '-e', `${sha}^{commit}`])).ok
}
