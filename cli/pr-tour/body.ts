// The comment's text: a few short lines and the marker that finds the comment again. Pure: the
// golden tests pin it.
//   [badge](the open page, which opens the vscode:// link)
//   Tour by Ada Lovelace · 7 steps · 2 commits behind      or      Opens this PR in VS Code · no tour yet
//   (or why the tour file there can't be used: unreadable, or a newer format)
//   Journeys that walk this code: [Placing an order](…#L12-L30) step 3 · …      (only when there are any)
// A small change (src/core/prSize.ts) gets one line: [Open in VS Code](…), and its tour when it has one.
import { prOpenUrl, REPO, type PrLink } from '../../src/core/prLink'
import type { JourneyPick } from './journeys'
import { isProblem, type FoundTour, type SharedTour, type TourProblem } from './tour'

/** Finds the comment again on the next run (an HTML comment: not shown). */
export const MARKER = '<!-- code-notes-pr-tour -->'
export const BADGE_TEXT = 'Tour this PR in VS Code'
export const OPEN_TEXT = 'Open in VS Code'
/** No tour yet: what the click does, and that nothing is written by it. */
export const NO_TOUR = 'Opens this PR in VS Code · no tour yet'

/** The badge image at `ref` of the action (the tag, branch or commit it runs from): the SVG committed in action/. */
export const badgeUrl = (ref: string): string =>
  `https://raw.githubusercontent.com/${REPO}/${ref}/action/tour-badge.svg?sanitize=true`

export interface CommentParts {
  link: PrLink
  /** The ref the action runs from: the badge is read there. */
  ref: string
  /** The https page the badge links to, the link's values in its fragment. */
  openPage: string
  tour?: FoundTour
  journeys: JourneyPick[]
  /** A small change: one line, no tour offered. */
  small: boolean
  /** Where the journeys' steps link to: the web origin and the base commit. */
  web: string
  baseSha: string
}

export function commentBody(p: CommentParts): string {
  const lines = p.small ? smallLines(p) : tourLines(p)
  return `${lines.join('\n')}\n\n${MARKER}\n`
}

/** A small change: one line, the link and the tour when it has one. */
function smallLines(p: CommentParts): string[] {
  const open = `[${OPEN_TEXT}](${prOpenUrl(p.link, p.openPage)})`
  return [[open, ...(p.tour ? [statusLine(p.tour)] : [])].join(' · ')]
}

/** The badge, the tour's line, and the journeys' when there are any. */
function tourLines(p: CommentParts): string[] {
  const badge = `[![${BADGE_TEXT}](${badgeUrl(p.ref)})](${prOpenUrl(p.link, p.openPage)})`
  return [badge, statusLine(p.tour), ...(p.journeys.length ? [journeysLine(p)] : [])]
}

const journeysLine = (p: CommentParts) =>
  `Journeys that walk this code: ${p.journeys.map((j) => journeyLink(p, j)).join(' · ')}`

/**
 * The tour's line: whose it is, how long, and how far behind the head it was when this ran, in words (no bare commit
 * hash: it means nothing to a reviewer); why its file can't be used; or what the click does when there is none.
 */
export function statusLine(tour: FoundTour | undefined): string {
  if (!tour) return NO_TOUR
  if (isProblem(tour)) return problemLine(tour)
  const parts = [`Tour${tour.by ? ` by ${plain(tour.by, 40)}` : ''}`, count(tour.steps, 'step')]
  const behind = behindText(tour.behind)
  if (behind) parts.push(behind)
  return parts.join(' · ')
}

/** How far behind, in words: a count of code commits, a force-push, or just "earlier" when GitHub can't say. */
function behindText(behind: SharedTour['behind']): string | undefined {
  if (behind === undefined) return undefined
  if (behind === 'rewritten') return 'written before a force-push'
  if (behind === 'unknown') return 'written for an earlier commit'
  return `${count(behind, 'commit')} behind`
}

function problemLine(t: TourProblem): string {
  if (t.problem === 'newer') return `The tour in \`${t.file}\` is format v${t.version}: it needs a newer Code Journeys`
  return `The tour in \`${t.file}\`${t.line ? ` (line ${t.line})` : ''} can't be read: fix or delete it`
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A journey as a link to its step's lines on the base commit, then the step's number. */
function journeyLink(p: CommentParts, j: JourneyPick): string {
  const file = j.file.split('/').map(encodeURIComponent).join('/')
  const lines = j.range.end > j.range.start ? `L${j.range.start}-L${j.range.end}` : `L${j.range.start}`
  return `[${plain(j.title)}](${p.web}/${p.link.repo}/blob/${p.baseSha}/${file}#${lines}) step ${j.step}`
}

/** Text as plain text on one line: Markdown, HTML and @mentions escaped, at most `max` characters. */
export function plain(title: string, max = 80): string {
  const one = title.replace(/\s+/g, ' ').trim()
  const short = one.length > max ? `${one.slice(0, max - 1)}…` : one
  return short.replace(/[\\`*_{}[\]()<>#+!|~@]/g, (c) => `\\${c}`)
}
