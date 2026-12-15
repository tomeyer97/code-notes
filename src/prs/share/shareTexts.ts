// What "Add this tour to the pull request" says, in words (no vscode: unit-tested): the question with what the
// commit will be (a tour behind its head says so, with Refresh First), and what happened after: added, or why not.
import { COLLAPSED } from '../../core/prTour'
import { plural } from '../../core/text'
import { toursOf } from '../../core/tourCredit'
import type { PushRefusal } from './pushRefusal'
import type { ShareFailure, SharePlan } from './shareTour'

/** "Adds 1 commit (+559 lines, collapsed on GitHub) to feat/x; CI runs again." */
export const planText = (p: SharePlan) =>
  `Adds 1 commit (+${plural(p.added, 'line')}${p.collapsed ? `, ${COLLAPSED}` : ''}) to ${p.branch}; CI runs again.`

/** The question's buttons: add it; first bring it up to date (a tour behind new commits: its steps added). */
export const SHARE_YES = 'Add to Pull Request'
export const REFRESH_FIRST = 'Refresh First'
export const ADD_STEPS_FIRST = 'Add Steps First'

/** The tour sharing replaces, by whose it is (`credit`: core/tourCredit.ts, as its line in the panel says it): "Bob
 *  Martins's tour". */
export const replacedTour = (credit: string | undefined) => (credit ? toursOf(credit) : 'the tour shared before')

/** The modal question about adding the tour to pull request `n`: which tour it replaces (`replaces`: "Bob Martins's
 *  tour"), what a tour `behind` its head ("2 commits behind") gives reviewers, what the commit does; `refreshFirst`:
 *  the tour can be brought up to date first (by Add steps when `addSteps`). */
export function shareQuestion(
  n: number, p: SharePlan, behind?: { text: string; missesNew: boolean; addSteps?: boolean }, replaces?: string,
): { message: string; detail: string; refreshFirst: boolean; first?: string } {
  const repl = replaces ? `Replaces ${replaces} on the pull request. ` : ''
  const was = behind ? `This tour is ${behind.text}${behind.missesNew ? ' and misses new changes' : ''}: reviewers get it as it is. ` : ''
  return {
    message: `Add this tour to pull request #${n}?`,
    detail: `${repl}${was}${planText(p)}`,
    refreshFirst: !!behind,
    ...(behind ? { first: behind.addSteps ? ADD_STEPS_FIRST : REFRESH_FIRST } : {}),
  }
}

/** What the person is told about a refused push of `branch`. */
export function refusalText(r: PushRefusal, branch: string): string {
  switch (r) {
    case 'behind': return `${branch} has commits this worktree hasn't: open the pull request again from its link, then add the tour.`
    case 'denied': return `You can't push to ${branch} from here (no permission, or the branch is protected).`
    case 'other': return `Couldn't push to ${branch}: see the Code Journeys log.`
  }
}

/** What the person is told when adding the tour to `branch` failed, in words: the branch has this tour already, the
 *  commit's first line of git's own words (never node's "Command failed: git …"), or the push's refusal. */
export function shareFailureText(r: ShareFailure, branch: string): string {
  if (r.step === 'push') return refusalText(r.refusal ?? 'other', branch)
  if (r.nothing) return `${branch} has this tour already.`
  const said = r.detail.split('\n').map((l) => l.trim()).find((l) => l && !/^Command failed\b/.test(l))
  return `Couldn't commit the tour${said ? `: ${said}` : ': see the Code Journeys log.'}`
}

/** What the author is told once it is pushed: from the worktree, their own clone is one commit behind now. */
export const sharedText = (n: number, branch: string, where: 'clone' | 'worktree') => where === 'clone'
  ? `Tour added to #${n} as one commit on ${branch} (in your clone).`
  : `Tour added to #${n} as one commit on ${branch}: pull before you push again.`
