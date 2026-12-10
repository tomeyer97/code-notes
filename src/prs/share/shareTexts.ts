// What "Add this tour to the pull request" says, in words (no vscode: unit-tested): the question with what the
// commit will be (a tour behind its head says so, with Refresh First), and what happened after: added, or why not.
import { plural } from '../../core/text'
import type { PushRefusal } from './pushRefusal'
import type { ShareFailure, SharePlan } from './shareTour'

/** "Adds 1 commit (+559 lines, collapsed on GitHub) to feat/x; CI runs again." */
export const planText = (p: SharePlan) =>
  `Adds 1 commit (+${plural(p.added, 'line')}${p.collapsed ? ', collapsed on GitHub' : ''}) to ${p.branch}; CI runs again.`

/** The question's buttons. */
export const SHARE_YES = 'Add to Pull Request'
export const REFRESH_FIRST = 'Refresh First'

/** The modal question about adding the tour to pull request `n`: what the commit does, after what a tour `behind` its
 *  head ("2 commits behind") gives reviewers; `refreshFirst`: Refresh First is offered (the tour is behind). */
export function shareQuestion(n: number, p: SharePlan, behind?: { text: string; missesNew: boolean }): { message: string; detail: string; refreshFirst: boolean } {
  const was = behind ? `This tour is ${behind.text}${behind.missesNew ? ' and misses new changes' : ''}: reviewers get it as it is. ` : ''
  return { message: `Add this tour to pull request #${n}?`, detail: `${was}${planText(p)}`, refreshFirst: !!behind }
}

/** What the person is told about a refused push of `branch`. */
export function refusalText(r: PushRefusal, branch: string): string {
  switch (r) {
    case 'behind': return `${branch} has commits this worktree hasn't: open the pull request again from its link, then add the tour.`
    case 'denied': return `You can't push to ${branch} from here (no permission, or the branch is protected).`
    case 'other': return `Couldn't push to ${branch}: see the Code Journeys log.`
  }
}

/** What the person is told when adding the tour to `branch` failed: the commit's first line of git's words, or the
 *  push's refusal. */
export const shareFailureText = (r: ShareFailure, branch: string) =>
  r.step === 'commit' ? `Couldn't commit the tour: ${r.detail.split('\n')[0]}` : refusalText(r.refusal ?? 'other', branch)

/** What the author is told once it is pushed: from the worktree, their own clone is one commit behind now. */
export const sharedText = (n: number, branch: string, where: 'clone' | 'worktree') => where === 'clone'
  ? `Tour added to #${n} as one commit on ${branch} (in your clone).`
  : `Tour added to #${n} as one commit on ${branch}: pull before you push again.`
