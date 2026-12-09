// "Add this tour to the pull request" (its author only, docs/pr-tours.md): the personal tour committed on the head
// branch and pushed, so every later reviewer gets it at once. Into the check file's `journey` when the branch has a
// check file without a tour (and the tour fits it, as the check would take it), else as the shared tour
// .code-notes/tours/<branch-slug>.json. One commit, one push to the branch; a refused push is explained, never forced.
// No vscode here (unit-tested against temporary repositories).
import * as fs from 'fs'
import * as path from 'path'
import { fileFor, slugOf, writeCheck } from '../../cli/understanding/checkFile'
import type { Check } from '../../cli/understanding/types'
import { sharedTourPath, withPr, type PrRef } from '../core/prTour'
import { gitTry, NETWORK_GIT } from '../platform/git'
import { adoptTour } from '../check/sharedTour'

export const SHARE_COMMIT = 'Add a tour of this change'

/** Where the tour goes on the branch (relative to the repository), and the file's new content. */
export interface ShareTarget { kind: 'check' | 'shared'; file: string; write(abs: string): void }

/** The check file's tour when the branch has a check file without one that the tour fits; else the shared tour. */
export function shareTarget(wt: string, branch: string, tour: Record<string, unknown>, ref: PrRef, now: Date): ShareTarget {
  const checkRel = fileFor(branch)
  let check: Check | undefined
  try { check = JSON.parse(fs.readFileSync(path.join(wt, checkRel), 'utf8')) as Check } catch { /* no check file */ }
  if (check && !check.journey) {
    const r = adoptTour(check, tour, now)
    if (r.ok) return { kind: 'check', file: checkRel, write: (abs) => writeCheck(abs, r.check) }
  }
  const text = `${JSON.stringify(withPr(tour, ref), null, 2)}\n`
  return {
    kind: 'shared', file: sharedTourPath(slugOf(branch)),
    write: (abs) => { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, text) },
  }
}

/** Why a push was refused, as the person can act on it. */
export type PushRefusal = 'behind' | 'denied' | 'other'

/** git push's error output read as a refusal. */
export function pushRefusal(err: string): PushRefusal {
  if (/\[rejected\]|non-fast-forward|fetch first|\(stale info\)/i.test(err)) return 'behind'
  if (/permission|denied|\b403\b|not allowed|protected branch|authentication failed|could not read username/i.test(err)) return 'denied'
  return 'other'
}

/** What the person is told about a refused push of `branch`. */
export function refusalText(r: PushRefusal, branch: string): string {
  switch (r) {
    case 'behind': return `${branch} has commits this worktree hasn't: open the pull request again from its link, then add the tour.`
    case 'denied': return `You can't push to ${branch} from here (no permission, or the branch is protected).`
    case 'other': return `Couldn't push to ${branch}: see the Code Notes log.`
  }
}

export type ShareResult =
  | { ok: true; target: ShareTarget['kind']; file: string; commit: string }
  | { ok: false; step: 'commit' | 'push'; refusal?: PushRefusal; detail: string }

/** Commits the tour on HEAD (the pull request's head, detached) and pushes it to `branch` on `remote`. */
export async function shareTour(o: {
  wt: string; remote: string; branch: string; tour: Record<string, unknown>; ref: PrRef; now: Date
}): Promise<ShareResult> {
  const target = shareTarget(o.wt, o.branch, o.tour, o.ref, o.now)
  target.write(path.join(o.wt, target.file))
  // -f: the notes folder ignores what is in it; --only: nothing else the person staged goes with it.
  const add = await gitTry(o.wt, ['add', '-f', '--', target.file])
  const commit = add.ok ? await gitTry(o.wt, ['commit', '-q', '-m', SHARE_COMMIT, '--only', '--', target.file]) : add
  if (!commit.ok) return { ok: false, step: 'commit', detail: commit.err }
  const sha = (await gitTry(o.wt, ['rev-parse', 'HEAD'])).out
  const push = await gitTry(o.wt, ['push', o.remote, `HEAD:refs/heads/${o.branch}`], NETWORK_GIT)
  if (!push.ok) return { ok: false, step: 'push', refusal: pushRefusal(push.err), detail: push.err }
  return { ok: true, target: target.kind, file: target.file, commit: sha }
}
