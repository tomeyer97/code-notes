// The comment's text and the check run's: a few short lines and the marker that finds the comment again. Pure: the
// golden tests pin it.
//   [badge](the open page, which opens the vscode:// link)
//   Tour by `ada` · 7 steps · for a1b2c3d      or      Opens this PR in VS Code · no tour yet
//   (or why the tour file there can't be used: unreadable, or a newer format)
//   Journeys that walk this code: [Placing an order](…#L12-L30) step 3 · …      (only when there are any)
// A small change (src/core/prSize.ts) gets one line: [Open in VS Code](…), and its tour when it has one.
import { prOpenUrl, REPO, shortSha, validLinkValue, type PrLink } from '../../src/core/prLink'
import type { JourneyPick } from './journeys'
import { isProblem, type FoundTour, type TourProblem } from './tour'

/** Finds the comment again on the next run (an HTML comment: not shown). */
export const MARKER = '<!-- code-notes-pr-tour -->'
export const BADGE_TEXT = 'Tour this PR in VS Code'
export const OPEN_TEXT = 'Open in VS Code'
/** No tour yet: what the click does, and that nothing is written by it. */
export const NO_TOUR = 'Opens this PR in VS Code · no tour yet'
/** The check run's name (the merge box and the Checks tab). */
export const CHECK_NAME = 'PR tour'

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

/** The check run: always a passing conclusion (it never blocks merging); the link as its details and in its summary. */
export interface CheckRunText { title: string; summary: string; conclusion: 'success' | 'neutral'; detailsUrl: string }

export function checkRunText(p: CommentParts): CheckRunText {
  const detailsUrl = prOpenUrl(p.link, p.openPage)
  const status = p.tour ? statusLine(p.tour) : p.small ? '' : NO_TOUR
  const summary = [`[${p.small ? OPEN_TEXT : BADGE_TEXT}](${detailsUrl})`, ...(status ? [status] : [])].join('\n\n')
  const ready = !!p.tour && !isProblem(p.tour)
  return { title: titleOf(p), summary, conclusion: ready ? 'success' : 'neutral', detailsUrl }
}

/** The check run's title: the tour's state, or why there is none. */
function titleOf(p: CommentParts): string {
  const t = p.tour
  if (isProblem(t)) return t.problem === 'newer' ? 'Tour needs a newer Code Journeys' : 'Tour can\'t be read'
  if (t) return `Tour ready · ${count(t.steps, 'step')}`
  return p.small ? 'Small change' : 'No tour yet'
}

/**
 * The tour's line: who committed it, how long, for which commit (not how far behind: the comment is not updated on
 * every push, VS Code shows that); why its file can't be used; or what the click does when there is none.
 */
export function statusLine(tour: FoundTour | undefined): string {
  if (!tour) return NO_TOUR
  if (isProblem(tour)) return problemLine(tour)
  const parts = [`Tour${byWhom(tour.by)}`, count(tour.steps, 'step')]
  if (tour.commit) parts.push(`for ${shortSha(tour.commit)}`)
  return parts.join(' · ')
}

function problemLine(t: TourProblem): string {
  if (t.problem === 'newer') return `The tour in \`${t.file}\` is format v${t.version}: it needs a newer Code Journeys`
  return `The tour in \`${t.file}\`${t.line ? ` (line ${t.line})` : ''} can't be read: fix or delete it`
}

/** Whoever committed the tour, named without a mention (a code span never notifies anyone). */
function byWhom(login: string | undefined): string {
  if (!login) return ''
  return validLinkValue('author', login) ? ` by \`${login}\`` : ' by the author'
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A journey as a link to its step's lines on the base commit, then the step's number. */
function journeyLink(p: CommentParts, j: JourneyPick): string {
  const file = j.file.split('/').map(encodeURIComponent).join('/')
  const lines = j.range.end > j.range.start ? `L${j.range.start}-L${j.range.end}` : `L${j.range.start}`
  return `[${plain(j.title)}](${p.web}/${p.link.repo}/blob/${p.baseSha}/${file}#${lines}) step ${j.step}`
}

/** A journey title as plain text on one line: Markdown, HTML and @mentions escaped, at most 80 characters. */
export function plain(title: string): string {
  const one = title.replace(/\s+/g, ' ').trim()
  const short = one.length > 80 ? `${one.slice(0, 79)}…` : one
  return short.replace(/[\\`*_{}[\]()<>#+!|~@]/g, (c) => `\\${c}`)
}
