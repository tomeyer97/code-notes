// A pull request in the journey panel (src/prs/, docs/pr-tours.md): its page when no tour is shown (its title and
// state, the changed files, each opening its diff, a few notes, and the offer to write a tour when one is worth it;
// never written on its own), and a tour's line under its header (whose it is, for which commit, how it stands ·
// Refresh · Write my own · the other tour; Add this tour to the pull request).
import { el, button } from '../common.js'

/** @typedef {import('../../src/protocol/map').PrOffer} PrOffer */
/** @typedef {import('../../src/protocol/map').PrTourInfo} PrTourInfo */
/** @typedef {(m: import('../../src/protocol/map').FromMap) => void} Post */

/**
 * The page, in place of a journey.
 * @param {PrOffer} o
 * @param {Post} post
 */
export function offerView(o, post) {
  const d = el('div', 'proffer')
  const h = el('header')
  h.append(el('h1', 'q', o.title), el('p', 'qsub', o.sub))
  if (o.closed) h.append(el('p', 'prclosed', o.closed))
  d.append(h)
  if (o.files) d.append(filesList(o.files, post))
  for (const n of o.notes ?? []) d.append(noteLine(n, post))
  const a = actions(o, post)
  if (a.childElementCount) d.append(a)
  if (o.why) d.append(el('p', 'prwhy', o.why))
  const state = stateLine(o, post)
  if (state) d.append(state)
  return d
}

/** The changed files by top folder: "src/ a.ts, b.ts", each name opening its diff; then "… N more" (all of them). */
function filesList(files, post) {
  const s = el('section', 'prfiles')
  s.setAttribute('aria-label', 'Changed files')
  s.append(el('p', 'prlabel', `${files.total} changed file${files.total === 1 ? '' : 's'}`))
  const ul = el('ul')
  for (const g of files.groups) {
    const li = el('li')
    if (g.folder) li.append(el('span', 'prdir', `${g.folder}/`), ' ')
    g.names.forEach((name, i) => {
      if (i) li.append(', ')
      const b = button('link prfile', name, () => post({ type: 'prOffer', action: 'diff', path: g.paths[i] }))
      b.title = `${g.paths[i]}: open the diff`
      li.append(b)
    })
    ul.append(li)
  }
  if (files.more > 0) {
    const li = el('li', 'prmore')
    li.append(button('link prall', `… ${files.more} more`, () => post({ type: 'prOffer', action: 'files' })))
    ul.append(li)
  }
  s.append(ul)
  return s
}

/** One line of news, with its action ("This PR's tour needs a newer Code Notes. · Update"). */
function noteLine(n, post) {
  const p = el('p', n.warn ? 'prnote warn' : 'prnote', n.text)
  if (n.action) {
    const id = n.action.id
    p.append(' · ', button('link pract', n.action.label, () => post({ type: 'prOffer', action: id })))
  }
  return p
}

/** Write (filled when it is the page's main action, a link beside other news), Copy the prompt, Remove this worktree. */
function actions(o, post) {
  const a = el('div', 'practions')
  const writing = o.state?.kind === 'writing'
  if (o.write !== 'none') {
    const label = writing ? 'Writing the tour…' : `Write a tour of this PR${o.estimate ? ` · ${o.estimate}` : ''}`
    const w = button(o.write === 'main' ? 'btn prwrite' : 'link prwrite', label, () => post({ type: 'prOffer', action: 'write' }))
    w.disabled = writing
    a.append(w)
  }
  if (o.copy) a.append(button(o.write === 'none' && !o.remove ? 'btn prcopy' : 'link prcopy', 'Copy the prompt', () => post({ type: 'prOffer', action: 'copy' })))
  if (o.remove) a.append(button('btn prremove', 'Remove this worktree', () => post({ type: 'prOffer', action: 'remove' })))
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
    p.append('Copied. The tour opens once your agent saves it.')
    p.title = st.path
  }
  return p
}

/**
 * The tour's line under the header: "Shared by Ann · written with Claude · for a1b2c3d · 1 commit behind · Refresh ·
 * Write my own · Your tour (3 steps)" (amber when behind); what a Refresh found missing; Add this tour to the pull
 * request (its author only). None for other journeys.
 * @param {PrTourInfo['prTour']} pr
 * @param {Post} post
 */
export function prTourLines(pr, post) {
  if (!pr) return []
  const out = []
  const line = el('p', pr.behind ? 'prline prbehind' : 'prline', pr.by)
  /** @type {[string, string, import('../../src/protocol/map').PrTourAction][]} */
  const acts = []
  if (pr.refresh) acts.push(['prrefresh', 'Refresh', 'refresh'])
  if (pr.own) acts.push(['prown', 'Write my own', 'own'])
  if (pr.other) acts.push(['prother', pr.other, 'other'])
  for (const [cls, label, action] of acts) line.append(' · ', button(`link ${cls}`, label, () => post({ type: 'prTour', action })))
  out.push(line)
  if (pr.notCovered) out.push(el('p', 'prline prbehind prmissing', pr.notCovered))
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

/** A step's tag on the storyline of a pull request's tour: on the change, or context. Undefined: not a PR tour. */
export function stepTag(pr, n) {
  if (!pr?.changed) return undefined
  const on = pr.changed.includes(n)
  const t = el('span', on ? 'prtag on' : 'prtag', on ? 'changed' : 'context')
  t.title = on ? 'This step is on lines the pull request changed' : 'Code the change relies on, not changed by it'
  return t
}
