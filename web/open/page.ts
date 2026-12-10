// The open page (docs/open/index.html, served by GitHub Pages): a PR comment's badge links here with the pull request
// link's values in the fragment (`#repo=…&pr=…&head=…`; a fragment never reaches a server). It checks them with the
// extension's own rules (src/core/prLink.ts, bundled in) and opens the one vscode:// link it builds itself: it never
// goes to a URL it was given. A bad fragment gets a plain message and no navigation. A good one also gets a way back to
// the pull request (built from the checked values), and a host other than github.com is named (prLink.ts namesHost).
// Then: opening → done (the page lost the focus within a moment: VS Code took it, it opened) or help (it still has it:
// no VS Code, no Code Journeys, or VS Code's permission prompt behind the browser; or it gets it back without having
// lost it).
import { brokenLinkReason, namesHost, parsePrFragment, prLabel, prLinkUri, prWebUrl, type PrLink, type PrLinkError } from '../../src/core/prLink'

/** How long VS Code gets to take the focus before the page decides whether it did. */
const HELP_AFTER_MS = 2000

const el = (id: string) => document.getElementById(id) as HTMLElement

/** A link that can't be opened: why, and nothing else. */
function broken(e: PrLinkError): void {
  const why = brokenLinkReason(e)
  document.title = 'Broken link · Code Journeys'
  el('title').textContent = 'This link can\'t be opened'
  el('why').textContent = `${why[0].toUpperCase()}${why.slice(1)}. Use the link in the pull request again.`
  el('why').hidden = false
}

/** The links back to the pull request: at the top, and for a reader without VS Code (a phone). */
function linkBack(l: PrLink): void {
  const back = el('back') as HTMLAnchorElement
  back.href = prWebUrl(l)
  back.textContent = `‹ Back to pull request #${l.pr}${namesHost(l) ? ` on ${l.host}` : ''}`
  back.hidden = false
  ;(el('github') as HTMLAnchorElement).href = prWebUrl(l)
  el('elsewhere').hidden = false
}

// ---------- the states after a good link: opening, then done or help ----------

function opening(l: PrLink): void {
  el('title').textContent = `Opening pull request ${prLabel(l)} in VS Code…`
}

function done(l: PrLink): void {
  el('title').textContent = `Opened pull request ${prLabel(l)} in VS Code`
  el('done').hidden = false
}

function help(): void {
  el('done').hidden = true
  el('help').hidden = false
}

/**
 * `decide(left)` HELP_AFTER_MS from now: `left` is whether the page lost the focus meanwhile (the window lost it, or the
 * tab was hidden: VS Code taking the focus is the only sign it opened). A tab opened in the background never had the
 * focus: it decides when the reader comes to it.
 */
function watchFocus(decide: (left: boolean) => void): void {
  let left = false
  window.addEventListener('blur', () => { left = true })
  document.addEventListener('visibilitychange', () => { if (document.hidden) left = true })
  setTimeout(() => {
    if (left || document.hasFocus()) return decide(left)
    window.addEventListener('focus', () => decide(left), { once: true })
  }, HELP_AFTER_MS)
}

function open(): void {
  const r = parsePrFragment(location.hash)
  if (!r.ok) return broken(r.error)
  const l = r.link
  const go = () => { location.href = prLinkUri(l) }
  opening(l)
  linkBack(l)
  el('again').addEventListener('click', go)
  el('notopened').addEventListener('click', help)
  go()
  watchFocus((left) => (left ? done(l) : help()))
}

open()
// Another pull request's link in this same tab changes only the fragment: start over with its values.
window.addEventListener('hashchange', () => location.reload())
