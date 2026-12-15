// "Add this tour to the pull request" (docs/pr-tours.md): the personal tour committed on the head branch and pushed, so
// every later reviewer gets it at once. Into the check file's `journey` when the branch has a check file without a tour
// (and the tour fits it, as the check would take it), else as the shared tour .code-notes/tours/<branch-slug>.json with
// who shared it (`pr.sharedBy`: the credit, whoever commits the file later). Only the tour: the .gitattributes line
// that marks shared tours generated is the setup command's (Add PR Tours to This Repo), never this commit's. The person
// confirms first (one commit, its size, whether GitHub collapses it, CI runs again). The commit is made in the person's
// own clone when it has the branch checked out at the pull request's head (so their next push isn't refused), else in
// the worktree. One commit, one push; a refused push is read (pushRefusal.ts) and explained (shareTexts.ts), never
// forced. No vscode here (unit-tested against temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { fileFor, slugOf, writeCheck } from '../../../cli/understanding/checkFile'
import type { Check } from '../../../cli/understanding/types'
import { sharedTourPath, toursMarked, withPr, type PrRef } from '../../core/prTour'
import { gitTry, NETWORK_GIT, noHooks } from '../../platform/git'
import { adoptTour } from '../../check/sharedTour'
import { checkedOut } from '../open/cloneGit'
import { readAttributes } from '../workflow/workflowFile'
import { pushRefusal, type PushRefusal } from './pushRefusal'

export const SHARE_COMMIT = 'Add a tour of this change'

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
  const text = `${JSON.stringify(withPr(tour, ref, sharedBy), null, 2)}\n`
  const file = sharedTourPath(slugOf(branch))
  let was = ''
  try { was = fs.readFileSync(path.join(wt, file), 'utf8') } catch { /* no shared tour yet */ }
  return {
    // A shared tour there already (replaced): the lines this one changes, as the diff will count them.
    kind: 'shared', file, text, added: addedLines(was, text),
    write: (abs) => { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text) },
  }
}

/** What the commit will be, for the person to confirm: its lines, whether GitHub collapses it. */
export interface SharePlan { added: number; collapsed: boolean; branch: string }

/** A commit or push that failed; `nothing`: the commit had nothing to commit (the branch has this tour already). */
export type ShareFailure = { ok: false; step: 'commit' | 'push'; refusal?: PushRefusal; detail: string; nothing?: true }

/** git commit's words when there was nothing to commit (they go to its output, not its errors). */
const NOTHING = /nothing to commit|nothing added to commit|no changes added to commit/i

/** The person's answer to the plan: add it; first bring the tour up to date (`refresh`: nothing written); or no. */
export type ShareAnswer = 'yes' | 'refresh' | undefined

export type ShareResult =
  | { ok: true; target: ShareTarget['kind']; file: string; commit: string; where: 'clone' | 'worktree' }
  | ShareFailure
  | { ok: false; step: 'cancelled' }
  | { ok: false; step: 'refresh' }

/** The person's own clone of the worktree `wt` when it has `branch` checked out at `head` (else undefined). */
export async function ownCheckout(wt: string, branch: string, head: string): Promise<string | undefined> {
  const common = await gitTry(wt, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  if (!common.ok || path.basename(common.out) !== '.git') return undefined
  const clone = path.dirname(common.out)
  if (path.resolve(clone) === path.resolve(wt)) return undefined
  return (await checkedOut(clone, branch, head)) ? clone : undefined
}

/**
 * Commits the tour and pushes it to `branch` on `remote`: in the person's own clone when it has the branch at the pull
 * request's head, else on the worktree's HEAD (detached). `confirm` is asked first with what the commit will be;
 * anything but yes: nothing is written (the result's step says which answer). `sharedBy`: who shares it (the GitHub
 * login, else the git name), written into a shared tour.
 */
export async function shareTour(o: {
  wt: string; remote: string; branch: string; tour: Record<string, unknown>; ref: PrRef; now: Date; sharedBy?: string
  confirm?: (p: SharePlan) => Promise<ShareAnswer>
}): Promise<ShareResult> {
  const head = (await gitTry(o.wt, ['rev-parse', 'HEAD'])).out
  const clone = await ownCheckout(o.wt, o.branch, head)
  const dir = clone ?? o.wt
  const target = shareTarget(dir, o.branch, o.tour, o.ref, o.now, o.sharedBy)
  // GitHub collapses a shared tour in "Files changed" when the repository's .gitattributes marks it generated.
  const collapsed = target.kind === 'shared' && toursMarked(await readAttributes(dir))
  const answer = o.confirm ? await o.confirm({ added: target.added, collapsed, branch: o.branch }) : 'yes'
  if (answer === 'refresh') return { ok: false, step: 'refresh' }
  if (answer !== 'yes') return { ok: false, step: 'cancelled' }
  target.write(path.join(dir, target.file))
  // -f: the notes folder ignores what is in it; --only: nothing else the person staged goes with it. No hooks: in a
  // review worktree they would be the pull request's own, and the commit is one tour file.
  const add = await gitTry(dir, ['add', '-f', '--', target.file])
  const commit = add.ok ? await gitTry(dir, ['commit', '-q', '-m', SHARE_COMMIT, '--only', '--', target.file], noHooks()) : add
  if (!commit.ok) {
    const detail = [commit.err, commit.out].filter(Boolean).join('\n')
    return { ok: false, step: 'commit', detail, ...(NOTHING.test(detail) ? { nothing: true as const } : {}) }
  }
  const sha = (await gitTry(dir, ['rev-parse', 'HEAD'])).out
  const push = await gitTry(dir, ['push', o.remote, `HEAD:refs/heads/${o.branch}`], noHooks(NETWORK_GIT))
  if (!push.ok) return { ok: false, step: 'push', refusal: pushRefusal(push.err), detail: push.err }
  return { ok: true, target: target.kind, file: target.file, commit: sha, where: clone ? 'clone' : 'worktree' }
}
