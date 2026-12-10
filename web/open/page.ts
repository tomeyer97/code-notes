// The open page (docs/open/index.html, served by GitHub Pages): a PR comment's badge links here with the pull request
// link's values in the fragment (`#repo=…&pr=…&head=…`; a fragment never reaches a server). It checks them with the
// extension's own rules (src/core/prLink.ts, bundled in) and opens the one vscode:// link it builds itself: it never
// goes to a URL it was given. A bad fragment gets a plain message and no navigation. A good one also gets a way back to
// the pull request (built from the checked values), and a host other than github.com is named. If the page lost the
// focus within a moment (VS Code took it: it opened), it says so; if it still has it (no VS Code, no Code Journeys, or
// VS Code's permission prompt behind the browser), or gets it back without having lost it, it says what to do.
import { DEFAULT_HOST, parsePrFragment, prLinkUri, prName, type PrLink, type PrLinkError } from '../../src/core/prLink'

/** How long VS Code gets to take the focus before the page decides whether it did. */
const HELP_AFTER_MS = 2000

const el = (id: string) => document.getElementById(id) as HTMLElement

function broken(e: PrLinkError): void {
  document.title = 'Broken link · Code Journeys'
  el('title').textContent = 'This link can\'t be opened'
  el('why').textContent = `Its "${e.param}" value is ${e.reason}. Use the link in the pull request again.`
  el('why').hidden = false
}

/** The pull request's page on its forge. */
const prUrl = (l: PrLink) => `https://${l.host}/${l.repo}/pull/${l.pr}`

/** The links back to the pull request: at the top, and for a reader without VS Code (a phone). */
function linkBack(l: PrLink): void {
  const back = el('back') as HTMLAnchorElement
  back.href = prUrl(l)
  back.textContent = `‹ Back to pull request #${l.pr}${l.host === DEFAULT_HOST ? '' : ` on ${l.host}`}`
  back.hidden = false
  ;(el('github') as HTMLAnchorElement).href = prUrl(l)
  el('elsewhere').hidden = false
}

function open(): void {
  const r = parsePrFragment(location.hash)
  if (!r.ok) return broken(r.error)
  const l = r.link
  const target = prLinkUri(l)
  // A host other than github.com is named, as VS Code's question names it: the page never vouches for a stranger's.
  const name = `${prName(l)}${l.host === DEFAULT_HOST ? '' : ` from ${l.host}`}`
  el('title').textContent = `Opening pull request ${name} in VS Code…`
  linkBack(l)
  const go = () => { location.href = target }
  const showHelp = () => {
    el('done').hidden = true
    el('help').hidden = false
  }
  const showDone = () => {
    el('title').textContent = `Opened pull request ${name} in VS Code`
    el('done').hidden = false
  }
  // VS Code taking the focus is the only sign it opened: the window loses it, or the tab is hidden.
  let left = false
  window.addEventListener('blur', () => { left = true })
  document.addEventListener('visibilitychange', () => { if (document.hidden) left = true })
  el('again').addEventListener('click', go)
  el('notopened').addEventListener('click', showHelp)
  go()
  setTimeout(() => {
    if (left) return showDone()
    if (document.hasFocus()) return showHelp()
    // A tab opened in the background never had the focus: decide when the reader comes to it.
    window.addEventListener('focus', () => (left ? showDone() : showHelp()), { once: true })
  }, HELP_AFTER_MS)
}

open()
// Another pull request's link in this same tab changes only the fragment: start over with its values.
window.addEventListener('hashchange', () => location.reload())
