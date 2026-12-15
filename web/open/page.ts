// The open page (docs/open/index.html, served by GitHub Pages): a PR comment's badge links here with the pull request
// link's values in the fragment (`#repo=…&pr=…&head=…`; a fragment never reaches a server). It checks them with the
// extension's own rules (src/core/prLink.ts, bundled in) and opens the one vscode:// link it builds itself: it never
// goes to a URL it was given. A bad fragment gets a plain message and no navigation. A good one also gets a way back to
// the pull request (built from the checked values), and a host other than github.com is named (prLink.ts namesHost).
// Then one State at a time (SHOWN), opening first, then by what the focus did (AFTER). On a phone or tablet nothing is
// opened (no VS Code there): the way back to the pull request leads. The version to update to is package.json's.
import { brokenLinkReason, namesHost, parsePrFragment, prLabel, prLinkUri, prWebUrl, type PrLink, type PrLinkError } from '../../src/core/prLink'

/** How long VS Code gets to take the focus before the page decides whether it did. */
const HELP_AFTER_MS = 2000

/** package.json's version, written in by the build (scripts/build/openPage.mjs). */
declare const CODE_NOTES_VERSION: string
/** The Code Journeys version that opens these links, as people say it ("0.28"). */
const MIN_VERSION = CODE_NOTES_VERSION.split('.').slice(0, 2).join('.')

const el = (id: string) => document.getElementById(id) as HTMLElement

/** A link that can't be opened: why, and nothing else. */
function broken(e: PrLinkError): void {
  const why = brokenLinkReason(e)
  document.title = 'Broken link · Code Journeys'
  el('title').textContent = 'This link can\'t be opened'
  el('why').textContent = `${why[0].toUpperCase()}${why.slice(1)}. Use the link in the pull request again.`
  el('why').hidden = false
}

/** `text` in `node`, a line break allowed after each "/" (a repository's name breaks there, never mid-word). */
function setBreakable(node: HTMLElement, text: string): void {
  node.textContent = ''
  text.split('/').forEach((part, i) => {
    if (i) node.append('/', document.createElement('wbr'))
    node.append(part)
  })
}

/** The links back to the pull request: at the top, and for a reader without VS Code (a phone). */
function linkBack(l: PrLink): void {
  const back = el('back') as HTMLAnchorElement
  back.href = prWebUrl(l)
  back.textContent = `‹ Back to PR #${l.pr}${namesHost(l) ? ` on ${l.host}` : ''}`
  back.hidden = false
  const web = el('github') as HTMLAnchorElement
  web.href = prWebUrl(l)
  web.textContent = `Review the pull request on ${namesHost(l) ? l.host : 'GitHub'}`
  el('elsewhere').hidden = false
}

// ---------- the states after a good link: opening, then done, allow or help ----------

/** opening: "If VS Code asks, allow it". done: VS Code took the focus and kept it ("You can close this tab"). allow:
 *  the focus went and came back (a prompt of the browser's own): VS Code's question may wait behind this window. help:
 *  it never went (no VS Code, no Code Journeys, or VS Code's permission prompt behind the browser), or the reader
 *  says it didn't open. */
type State = 'opening' | 'done' | 'allow' | 'help'

/** The one element each state shows; the others' are hidden. */
const SHOWN: Record<State, string> = { opening: 'wait', done: 'done', allow: 'allow', help: 'help' }

/** The title a state gives the page (none: it keeps the last one). */
const TITLE: Partial<Record<State, (l: PrLink) => string>> = {
  opening: (l) => `Opening pull request ${prLabel(l)} in VS Code…`,
  done: (l) => `Opened pull request ${prLabel(l)} in VS Code`,
}

function show(state: State, l: PrLink): void {
  const title = TITLE[state]
  if (title) setBreakable(el('title'), title(l))
  for (const [s, id] of Object.entries(SHOWN)) el(id).hidden = s !== state
}

/** A phone or a tablet: no VS Code there. Nothing is opened; the way back to the pull request leads. */
function noVsCode(l: PrLink): void {
  setBreakable(el('title'), `Pull request ${prLabel(l)} opens in VS Code on a computer`)
  el('back').classList.add('lead')
  el('elsewhere').hidden = true
}

/** A phone or a tablet, as the browser says it. */
const mobile = () => (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true
  || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)

/** What the focus did after the link was opened: went and stayed away (VS Code took it), went and came back (a
 *  prompt of the browser's own), or never went. */
type Focus = 'away' | 'back' | 'here'

/** The state each of them leads to. */
const AFTER: Record<Focus, State> = { away: 'done', back: 'allow', here: 'help' }

/**
 * `decide(focus)` HELP_AFTER_MS from now: whether the page lost the focus meanwhile (the window lost it, or the tab was
 * hidden: VS Code taking the focus is the only sign it opened), and whether it got it back. A tab opened in the
 * background never had the focus: it decides when the reader comes to it.
 */
function watchFocus(decide: (f: Focus) => void): void {
  let focus: Focus = 'here'
  const away = () => { focus = 'away' }
  window.addEventListener('blur', away)
  window.addEventListener('focus', () => { if (focus !== 'here') focus = 'back' })
  document.addEventListener('visibilitychange', () => { if (document.hidden) away() })
  setTimeout(() => {
    if (focus !== 'here' || document.hasFocus()) return decide(focus)
    window.addEventListener('focus', () => decide('here'), { once: true })
  }, HELP_AFTER_MS)
}

function open(): void {
  const r = parsePrFragment(location.hash)
  if (!r.ok) return broken(r.error)
  const l = r.link
  const go = () => { location.href = prLinkUri(l) }
  linkBack(l)
  if (mobile()) return noVsCode(l)
  el('version').textContent = MIN_VERSION
  show('opening', l)
  el('again').addEventListener('click', go)
  for (const id of ['notopened', 'notallowed']) el(id).addEventListener('click', () => show('help', l))
  go()
  watchFocus((f) => show(AFTER[f], l))
}

open()
// Another pull request's link in this same tab changes only the fragment: start over with its values.
window.addEventListener('hashchange', () => location.reload())
