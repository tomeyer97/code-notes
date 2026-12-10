// The open page (docs/open/index.html, served by GitHub Pages): a PR comment's badge links here with the pull request
// link's values in the fragment (`#repo=…&pr=…&head=…`; a fragment never reaches a server). It checks them with the
// extension's own rules (src/core/prLink.ts, bundled in) and opens the one vscode:// link it builds itself: it never
// goes to a URL it was given. A bad fragment gets a plain message and no navigation. If the page still has the focus
// a moment later (nothing took it: no VS Code, no Code Journeys, or VS Code's permission prompt behind the browser), or
// gets it back, it says what to do.
import { parsePrFragment, prLinkUri, prName, type PrLinkError } from '../../src/core/prLink'

/** How long VS Code gets to take the focus before the help shows. */
const HELP_AFTER_MS = 2000

const el = (id: string) => document.getElementById(id) as HTMLElement

function broken(e: PrLinkError): void {
  document.title = 'Broken link · Code Journeys'
  el('title').textContent = 'This link can\'t be opened'
  el('why').textContent = `Its "${e.param}" value is ${e.reason}. Use the link in the pull request again.`
  el('why').hidden = false
}

function open(): void {
  const r = parsePrFragment(location.hash)
  if (!r.ok) return broken(r.error)
  const target = prLinkUri(r.link)
  el('title').textContent = `Opening pull request ${prName(r.link)} in VS Code…`
  const go = () => { location.href = target }
  const help = el('help')
  const showHelp = () => { help.hidden = false }
  el('again').addEventListener('click', go)
  go()
  setTimeout(() => {
    if (document.hasFocus()) showHelp()
    // Back from another window (VS Code asked, or nothing happened there): the help is what's needed now.
    else window.addEventListener('focus', showHelp, { once: true })
  }, HELP_AFTER_MS)
}

open()
// Another pull request's link in this same tab changes only the fragment: start over with its values.
window.addEventListener('hashchange', () => location.reload())
