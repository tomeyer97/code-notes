// The open page (docs/open/index.html, served by GitHub Pages): a PR comment's badge links here with the pull request
// link's values in the fragment (`#repo=…&pr=…&head=…`; a fragment never reaches a server). It checks them with the
// extension's own rules (src/core/prLink.ts, bundled in) and opens the one vscode:// link it builds itself: it never
// goes to a URL it was given. A bad fragment gets a plain message and no navigation. A good one also gets a way back to
// the pull request (built from the checked values), and a host other than github.com is named (prLink.ts namesHost).
// Then: opening ("If VS Code asks, allow it") → done (the page lost the focus within a moment and didn't get it back:
// VS Code took it; only then "You can close this tab"), allow (it lost the focus and got it back: a prompt of the
// browser's own took it; VS Code's may wait behind this window), or help (it never lost it: no VS Code, no Code
// Journeys, or VS Code's permission prompt behind the browser). On a phone or tablet nothing is opened (no VS Code
// there): the way back to the pull request leads. The version to update to is package.json's (written in by the build).
import { brokenLinkReason, namesHost, parsePrFragment, prLabel, prLinkUri, prWebUrl, type PrLink, type PrLinkError } from '../../src/core/prLink'

/** How long VS Code gets to take the focus before the page decides whether it did. */
const HELP_AFTER_MS = 2000

declare const CODE_NOTES_VERSION: string
/** The Code Journeys version that opens these links, as people say it ("0.28"): package.json's, written in by the build. */
const MIN_VERSION = (typeof CODE_NOTES_VERSION === 'string' ? CODE_NOTES_VERSION : '').split('.').slice(0, 2).join('.')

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
  ;(el('github') as HTMLAnchorElement).href = prWebUrl(l)
  el('elsewhere').hidden = false
}

// ---------- the states after a good link: opening, then done or help ----------

function opening(l: PrLink): void {
  setBreakable(el('title'), `Opening pull request ${prLabel(l)} in VS Code…`)
  el('wait').hidden = false
}

/** VS Code took the focus and kept it: it opened. */
function done(l: PrLink): void {
  setBreakable(el('title'), `Opened pull request ${prLabel(l)} in VS Code`)
  el('wait').hidden = true
  el('done').hidden = false
}

/** The focus went and came back (a prompt of the browser's own): VS Code's question may wait behind this window. */
function allow(): void {
  el('wait').hidden = true
  el('allow').hidden = false
}

function help(): void {
  for (const id of ['wait', 'done', 'allow']) el(id).hidden = true
  el('help').hidden = false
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

/**
 * `decide(focus)` HELP_AFTER_MS from now: whether the page lost the focus meanwhile (the window lost it, or the tab was
 * hidden: VS Code taking the focus is the only sign it opened), and whether it got it back. A tab opened in the
 * background never had the focus: it decides when the reader comes to it.
 */
function watchFocus(decide: (f: Focus) => void): void {
  let left = false, back = false
  window.addEventListener('blur', () => { left = true; back = false })
  window.addEventListener('focus', () => { if (left) back = true })
  document.addEventListener('visibilitychange', () => { if (document.hidden) { left = true; back = false } })
  const now = (): Focus => (!left ? 'here' : back ? 'back' : 'away')
  setTimeout(() => {
    if (left || document.hasFocus()) return decide(now())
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
  if (MIN_VERSION) el('version').textContent = MIN_VERSION
  opening(l)
  el('again').addEventListener('click', go)
  for (const id of ['notopened', 'notallowed']) el(id).addEventListener('click', help)
  go()
  watchFocus((f) => (f === 'away' ? done(l) : f === 'back' ? allow() : help()))
}

open()
// Another pull request's link in this same tab changes only the fragment: start over with its values.
window.addEventListener('hashchange', () => location.reload())
