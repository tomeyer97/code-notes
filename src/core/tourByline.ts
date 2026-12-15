// A pull request tour's byline (the line under its header in the panel; its parts in the PR comment): whose it is
// (tourCredit.ts), the agent it was written with, its commit and how far behind the head it is. No vscode here
// (unit-tested).
import { shortSha } from './prLink'
import { tourBy, toursOf } from './tourCredit'

/** How a tour stands against the head: N commits behind; its commit rewritten (a force-push: no count means
 *  anything); or `unknown` (behind, but how far can't be told: GitHub can't compare). The PR panel's and the PR
 *  comment's words for it are behindText's. */
export interface TourBehind { count: number; rewritten: boolean; unknown?: boolean }

/** "3 commits behind", "written before a force-push", "written for an earlier commit"; '' when current. */
export function behindText(b: TourBehind | undefined): string {
  if (!b) return ''
  if (b.rewritten) return 'written before a force-push'
  if (b.unknown) return 'written for an earlier commit'
  return b.count ? `${b.count} commit${b.count === 1 ? '' : 's'} behind` : ''
}

/** "Written with Claude for a1b2c3d": either part left out when unknown. */
const writtenLine = (sha: string, agent = '') => `Written${agent ? ` with ${agent}` : ''}${sha ? ` for ${sha}` : ''}`

/** The agent a tour was written with, in plain words: "Claude" for any Claude model (its code name means nothing to a
 *  reader), another agent's name as written, '' when unknown. */
export function agentOf(model: unknown): string {
  if (typeof model !== 'string' || !model.trim() || /^placeholder$/i.test(model)) return ''
  return /^(claude|sonnet|opus|haiku|fable)\b/i.test(model) ? 'Claude' : model.trim()
}

/** What a tour's byline says: where the tour is from, who shared it, the agent, its commit and how it stands. */
export interface TourBylineFacts {
  /** `copy`: the person's refreshed copy of the author's tour (theirs now: never "Tour by"). */
  source: 'check' | 'shared' | 'personal' | 'copy'
  /** Whose it is (a shared tour, or the tour a copy is of): tourCredit. */
  by?: string
  /** The model it was written with (agentOf names it). */
  model?: unknown
  /** The commit it was written for. */
  head?: string
  behind?: TourBehind
}

/** The tour's byline: whose it is, written with what, for which commit, and how it stands.
 *  Personal: "Written with Claude for a1b2c3d · 3 commits behind". Shared: "Tour by Ann · written with Claude · for
 *  a1b2c3d · written before a force-push". A copy: "Refreshed from Ann's tour · for a1b2c3d". */
export function tourByline(o: TourBylineFacts): string {
  const agent = agentOf(o.model)
  const sha = o.head ? shortSha(o.head) : ''
  const stand = behindText(o.behind)
  if (o.source === 'personal') return [writtenLine(sha, agent), stand].filter(Boolean).join(' · ')
  const parts = [
    o.source === 'copy' ? `Refreshed from ${o.by ? toursOf(o.by) : 'the author\'s tour'}` : tourBy(o.by),
    agent ? `written with ${agent}` : '',
    sha ? `for ${sha}` : '',
    stand,
  ]
  return parts.filter(Boolean).join(' · ')
}
