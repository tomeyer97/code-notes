// "Add this tour to the pull request" (docs/pr-tours.md): the personal tour committed on the head branch and pushed,
// so every later reviewer gets it at once. Into the check file's `journey` when the branch has a check file without a
// tour (and the tour fits it, as the check would take it), else as the shared tour .code-notes/tours/<branch-slug>.json
// with who shared it (`pr.sharedBy`: the credit, whoever commits the file later). Only the tour: the .gitattributes line
// that marks shared tours generated is the setup command's (Add PR Tours to This Repo), never this commit's. The person
// confirms first (one commit, its size, whether GitHub collapses it, CI runs again). The commit is made in the
// person's own clone when it has the branch checked out at the pull request's head (so their next push isn't refused),
// else in the worktree. One commit, one push; a refused push is explained, never forced. No vscode here (unit-tested
// against temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { fileFor, slugOf, writeCheck } from '../../cli/understanding/checkFile'
import type { Check } from '../../cli/understanding/types'
import { SHARED_TOURS_DIR, sharedTourPath, withPr, type PrRef } from '../core/prTour'
import { plural } from '../core/text'
import { gitTry, NETWORK_GIT } from '../platform/git'
import { adoptTour } from '../check/sharedTour'

export const SHARE_COMMIT = 'Add a tour of this change'
/** The .gitattributes line that marks shared tours generated: collapsed in GitHub's diff, left out of language stats. */
export const GENERATED_LINE = `${SHARED_TOURS_DIR}/** linguist-generated=true`

/** Where the tour goes on the branch (relative to the repository), the file's new text, and how many lines it adds. */
export interface ShareTarget { kind: 'check' | 'shared'; file: string; text: string; added: number; write(abs: string): void }

/** The lines of `text` that `old` hasn't (as many times as they are new): what a diff counts as added, near enough. */
function addedLines(old: string, text: string): number {
  const had = new Map<string, number>()
  for (const l of old.split('\n')) had.set(l, (had.get(l) ?? 0) + 1)
  let added = 0
  for (const l of text.split('\n').slice(0, -1)) {
    const n = had.get(l) ?? 0
    if (n) had.set(l, n - 1)
    else added++
  }
  return added
}

/** The check file's tour when the branch has a check file without one that the tour fits; else the shared tour (with
 *  `sharedBy` in its `pr`, when known). */
export function shareTarget(wt: string, branch: string, tour: Record<string, unknown>, ref: PrRef, now: Date, sharedBy?: string): ShareTarget {
  const checkRel = fileFor(branch)
  let old = '', check: Check | undefined
  try { old = fs.readFileSync(path.join(wt, checkRel), 'utf8'); check = JSON.parse(old) as Check } catch { /* no check file */ }
  if (check && !check.journey) {
    const r = adoptTour(check, tour, now)
    if (r.ok) {
      const text = `${JSON.stringify(r.check, null, 2)}\n`
      return { kind: 'check', file: checkRel, text, added: addedLines(old, text), write: (abs) => writeCheck(abs, r.check) }
    }
  }
  const pr = withPr(tour, ref)
  const text = `${JSON.stringify(sharedBy ? { ...pr, pr: { ...(pr.pr as object), sharedBy } } : pr, null, 2)}\n`
  return {
    kind: 'shared', file: sharedTourPath(slugOf(branch)), text, added: text.split('\n').length - 1,
    write: (abs) => { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text) },
  }
}

/** The repository's .gitattributes with GENERATED_LINE, when it lacks it (undefined: it has it). */
export function withGeneratedLine(attrs: string): string | undefined {
  if (attrs.split('\n').some((l) => l.trim().startsWith(`${SHARED_TOURS_DIR}/`) && /linguist-generated/.test(l))) return undefined
  return `${attrs}${attrs && !attrs.endsWith('\n') ? '\n' : ''}${GENERATED_LINE}\n`
}

/** Why a push was refused, as the person can act on it. */
export type PushRefusal = 'behind' | 'denied' | 'other'

/** git push's words when the branch has commits the push hasn't. */
const BEHIND = [
  /\[rejected\]/i, //            ! [rejected]        HEAD -> feat/x (fetch first)
  /non-fast-forward/i, //        ! [rejected]        HEAD -> feat/x (non-fast-forward)
  /fetch first/i, //             ! [rejected]        HEAD -> feat/x (fetch first)
  /\(stale info\)/i, //          ! [rejected]        HEAD -> feat/x (stale info)
]

/** git push's (or the server's) words when the person may not push to the branch. */
const DENIED = [
  /permission/i, //              remote: Permission to octo/shop.git denied to ann.
  /denied/i, //                  ERROR: Permission to octo/shop.git denied to deploy key
  /\b403\b/, //                  The requested URL returned error: 403
  /not allowed/i, //             remote: error: … You're not allowed to push code to protected branches on this project.
  /protected branch/i, //        remote: error: GH006: Protected branch update failed for refs/heads/main.
  /authentication failed/i, //   fatal: Authentication failed for 'https://github.com/octo/shop.git/'
  /could not read username/i, // fatal: could not read Username for 'https://github.com': terminal prompts disabled
]

/** git push's error output read as a refusal. */
export function pushRefusal(err: string): PushRefusal {
  if (BEHIND.some((p) => p.test(err))) return 'behind'
  if (DENIED.some((p) => p.test(err))) return 'denied'
  return 'other'
}

/** What the person is told about a refused push of `branch`. */
export function refusalText(r: PushRefusal, branch: string): string {
  switch (r) {
    case 'behind': return `${branch} has commits this worktree hasn't: open the pull request again from its link, then add the tour.`
    case 'denied': return `You can't push to ${branch} from here (no permission, or the branch is protected).`
    case 'other': return `Couldn't push to ${branch}: see the Code Journeys log.`
  }
}

/** What the commit will be, for the person to confirm: its lines, whether GitHub collapses it. */
export interface SharePlan { added: number; collapsed: boolean; branch: string }

/** "Adds 1 commit (+559 lines, collapsed on GitHub) to feat/x; CI runs again." */
export const planText = (p: SharePlan) =>
  `Adds 1 commit (+${plural(p.added, 'line')}${p.collapsed ? ', collapsed on GitHub' : ''}) to ${p.branch}; CI runs again.`

/** A commit or push that failed. */
export type ShareFailure = { ok: false; step: 'commit' | 'push'; refusal?: PushRefusal; detail: string }

export type ShareResult =
  | { ok: true; target: ShareTarget['kind']; file: string; commit: string; where: 'clone' | 'worktree' }
  | ShareFailure
  | { ok: false; step: 'cancelled' }

/** What the person is told when adding the tour to `branch` failed: the commit's first line of git's words, or the
 *  push's refusal. */
export const shareFailureText = (r: ShareFailure, branch: string) =>
  r.step === 'commit' ? `Couldn't commit the tour: ${r.detail.split('\n')[0]}` : refusalText(r.refusal ?? 'other', branch)

/** GitHub collapses a shared tour in "Files changed": the repository's .gitattributes (at `file`) has the line. */
const collapsedOnGitHub = (file: string) => withGeneratedLine(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '') === undefined

/** The person's own clone of the worktree `wt` when it has `branch` checked out at `head` (else undefined). */
export async function ownCheckout(wt: string, branch: string, head: string): Promise<string | undefined> {
  const common = await gitTry(wt, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  if (!common.ok || path.basename(common.out) !== '.git') return undefined
  const clone = path.dirname(common.out)
  if (path.resolve(clone) === path.resolve(wt)) return undefined
  const [b, h] = await Promise.all([gitTry(clone, ['branch', '--show-current']), gitTry(clone, ['rev-parse', 'HEAD'])])
  return b.ok && h.ok && b.out === branch && h.out === head ? clone : undefined
}

/**
 * Commits the tour and pushes it to `branch` on `remote`: in the person's own clone when it has the branch at the pull
 * request's head, else on the worktree's HEAD (detached). `confirm` is asked first with what the commit will be; no:
 * nothing is written. `sharedBy`: who shares it (the GitHub login, else the git name), written into a shared tour.
 */
export async function shareTour(o: {
  wt: string; remote: string; branch: string; tour: Record<string, unknown>; ref: PrRef; now: Date; sharedBy?: string
  confirm?: (p: SharePlan) => Promise<boolean>
}): Promise<ShareResult> {
  const head = (await gitTry(o.wt, ['rev-parse', 'HEAD'])).out
  const clone = await ownCheckout(o.wt, o.branch, head)
  const dir = clone ?? o.wt
  const target = shareTarget(dir, o.branch, o.tour, o.ref, o.now, o.sharedBy)
  const plan = { added: target.added, collapsed: target.kind === 'shared' && collapsedOnGitHub(path.join(dir, '.gitattributes')), branch: o.branch }
  if (o.confirm && !(await o.confirm(plan))) return { ok: false, step: 'cancelled' }
  target.write(path.join(dir, target.file))
  // -f: the notes folder ignores what is in it; --only: nothing else the person staged goes with it.
  const add = await gitTry(dir, ['add', '-f', '--', target.file])
  const commit = add.ok ? await gitTry(dir, ['commit', '-q', '-m', SHARE_COMMIT, '--only', '--', target.file]) : add
  if (!commit.ok) return { ok: false, step: 'commit', detail: commit.err }
  const sha = (await gitTry(dir, ['rev-parse', 'HEAD'])).out
  const push = await gitTry(dir, ['push', o.remote, `HEAD:refs/heads/${o.branch}`], NETWORK_GIT)
  if (!push.ok) return { ok: false, step: 'push', refusal: pushRefusal(push.err), detail: push.err }
  return { ok: true, target: target.kind, file: target.file, commit: sha, where: clone ? 'clone' : 'worktree' }
}

/** What the author is told once it is pushed: from the worktree, their own clone is one commit behind now. */
export const sharedText = (n: number, branch: string, where: 'clone' | 'worktree') => where === 'clone'
  ? `Tour added to #${n} as one commit on ${branch} (in your clone).`
  : `Tour added to #${n} as one commit on ${branch}: pull before you push again.`
