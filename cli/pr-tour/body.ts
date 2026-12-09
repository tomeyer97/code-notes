// The comment's text: three short lines and the marker that finds it again. Pure: the golden tests pin it.
//   [badge](https redirect to the vscode:// link)
//   Tour by @ada · 7 steps · for a1b2c3d (2 commits behind)      or      No tour yet. Click to write one in VS Code.
//   Journeys that walk this code: Placing an order step 3 · Refunds step 1      (only when there are any)
import { prRedirectUrl, type PrLink } from '../../src/core/prLink'
import type { JourneyPick } from './journeys'
import type { SharedTour } from './tour'

/** Finds the comment again on the next run (an HTML comment: not shown). */
export const MARKER = '<!-- code-notes-pr-tour -->'
export const BADGE_TEXT = 'Tour this PR in VS Code'
export const NO_TOUR = 'No tour yet. Click to write one in VS Code.'

/** The badge image of release `version`: the SVG committed in action/, by its tag's raw URL. */
export const badgeUrl = (version: string): string =>
  `https://raw.githubusercontent.com/tomeyer97/code-notes/v${version}/action/tour-badge.svg?sanitize=true`

export interface CommentParts {
  link: PrLink
  version: string
  tour?: SharedTour
  /** The tour's author (the pull request's: only the author commits a tour to the branch). */
  login: string
  journeys: JourneyPick[]
}

export function commentBody(p: CommentParts): string {
  const lines = [`[![${BADGE_TEXT}](${badgeUrl(p.version)})](${prRedirectUrl(p.link)})`, statusLine(p.tour, p.login)]
  if (p.journeys.length) lines.push(`Journeys that walk this code: ${p.journeys.map((j) => `${plain(j.title)} step ${j.step}`).join(' · ')}`)
  return `${lines.join('\n')}\n\n${MARKER}\n`
}

/** The tour's line: who, how long, for which commit and how far behind; or the invitation to write one. */
export function statusLine(tour: SharedTour | undefined, login: string): string {
  if (!tour) return NO_TOUR
  const parts = [login ? `Tour by @${login}` : 'Tour', count(tour.steps, 'step')]
  if (tour.commit) parts.push(`for ${tour.commit.slice(0, 7)}${behindText(tour.behind)}`)
  return parts.join(' · ')
}

function behindText(behind: number | null | undefined): string {
  if (behind === undefined) return ''
  return behind === null ? ' (an older head)' : ` (${count(behind, 'commit')} behind)`
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A journey title as plain text on one line: Markdown, HTML and @mentions escaped, at most 80 characters. */
export function plain(title: string): string {
  const one = title.replace(/\s+/g, ' ').trim()
  const short = one.length > 80 ? `${one.slice(0, 79)}…` : one
  return short.replace(/[\\`*_{}[\]()<>#+!|~@]/g, (c) => `\\${c}`)
}
