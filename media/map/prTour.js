// A pull request's tour in the journey panel (src/prs/, docs/pr-tours.md): the offer when the pull request has no tour
// yet (its title, the changed files by top folder, Write a tour of this PR, Copy the prompt; never written on its
// own), and the lines under a tour's header (written for an older head · Refresh; Add this tour to the pull request).
import { el, button } from '../common.js'

/** @typedef {import('../../src/protocol/map').PrOffer} PrOffer */
/** @typedef {import('../../src/protocol/map').PrTourInfo} PrTourInfo */

/** How long writing a tour takes, about (the extension's WRITE_ESTIMATE). */
const ESTIMATE = 'about 3 min'

/**
 * The offer, in place of a journey.
 * @param {PrOffer} o
 * @param {(m: import('../../src/protocol/map').FromMap) => void} post
 */
export function offerView(o, post) {
  const d = el('div', 'proffer')
  const h = el('header')
  h.append(el('h1', 'q', o.title), el('p', 'qsub', o.sub))
  d.append(h)
  if (o.files) d.append(filesList(o.files))
  d.append(actions(o, post))
  if (!o.write && o.why) d.append(el('p', 'prwhy', o.why))
  const state = stateLine(o, post)
  if (state) d.append(state)
  return d
}

/** The changed files by top folder: "src/ a.ts, b.ts", then "… N more". */
function filesList(files) {
  const s = el('section', 'prfiles')
  s.setAttribute('aria-label', 'Changed files')
  s.append(el('p', 'prlabel', `${files.total} changed file${files.total === 1 ? '' : 's'}`))
  const ul = el('ul')
  for (const g of files.groups) {
    const li = el('li')
    if (g.folder) li.append(el('span', 'prdir', `${g.folder}/`), ' ')
    li.append(el('span', 'prnames', g.names.join(', ')))
    ul.append(li)
  }
  if (files.more > 0) ul.append(el('li', 'prmore', `… ${files.more} more`))
  s.append(ul)
  return s
}

/** Write (when Claude Code can) and Copy the prompt. */
function actions(o, post) {
  const a = el('div', 'practions')
  const writing = o.state?.kind === 'writing'
  if (o.write) {
    const w = button('btn prwrite', writing ? 'Writing the tour…' : `Write a tour of this PR · ${ESTIMATE}`, () => post({ type: 'prOffer', action: 'write' }))
    w.disabled = writing
    a.append(w)
  }
  a.append(button(o.write ? 'link prcopy' : 'btn prcopy', 'Copy the prompt', () => post({ type: 'prOffer', action: 'copy' })))
  return a
}

/** What happened last: the try failed (Try again), or the prompt was copied (the panel waits for the file). */
function stateLine(o, post) {
  const st = o.state
  if (!st || st.kind === 'writing') return undefined
  const p = el('p', `prstate ${st.kind}`)
  p.setAttribute('role', 'status')
  if (st.kind === 'failed') {
    p.append("Couldn't write the tour · ", button('link prretry', 'Try again', () => post({ type: 'prOffer', action: 'write' })))
  } else {
    p.append('Copied. The tour opens here once your agent saves ', el('code', '', st.path))
  }
  return p
}

/**
 * The lines under a pull request tour's header: "Written for a1b2c3d · 3 commits behind · Refresh", and Add this tour
 * to the pull request (its author only). None for other journeys.
 * @param {PrTourInfo['prTour']} pr
 * @param {(m: import('../../src/protocol/map').FromMap) => void} post
 */
export function prTourLines(pr, post) {
  if (!pr) return []
  const out = []
  if (pr.behind) {
    const p = el('p', 'prbehind', `${pr.behind} · `)
    p.append(button('link prrefresh', 'Refresh', () => post({ type: 'prTour', action: 'refresh' })))
    out.push(p)
  }
  if (pr.share) {
    const sharing = pr.share === 'sharing'
    const b = button('link prshare', sharing ? 'Adding the tour to the pull request…' : 'Add this tour to the pull request', () => post({ type: 'prTour', action: 'share' }))
    b.disabled = sharing
    b.title = 'Commit it on the pull request\'s branch: every reviewer gets it'
    const p = el('p', 'prsharel')
    p.append(b)
    out.push(p)
  }
  return out
}
