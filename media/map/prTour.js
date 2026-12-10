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
 * @param {PrOffer} offer
 * @param {Post} post
 */
export function offerView(offer, post) {
  const page = el('div', 'proffer')
  const header = el('header')
  if (offer.back) {
    const back = button('link homeb prback', offer.back, offerAct(post, 'tour'))
    back.title = 'Back to the tour'
    header.append(back)
  }
  header.append(el('h1', 'q', offer.title), el('p', 'qsub', offer.sub))
  if (offer.closed) header.append(el('p', 'prclosed', offer.closed))
  page.append(header)
  if (offer.files) page.append(filesList(offer.files, post))
  for (const note of offer.notes ?? []) page.append(noteLine(note, post))
  const row = actions(offer, post)
  if (row.childElementCount) page.append(row)
  if (offer.why) page.append(el('p', 'prwhy', offer.why))
  const state = stateLine(offer, post)
  if (state) page.append(state)
  return page
}

/**
 * A click handler posting the page's `action` (with `extra` fields: a diff's path).
 * @param {Post} post
 * @param {import('../../src/protocol/map').PrOfferAction} action
 * @param {{ path?: string }} [extra]
 */
const offerAct = (post, action, extra = {}) => () => post({ type: 'prOffer', action, ...extra })

/** A button's classes: filled when it is the page's main action, a link otherwise. */
const kindClass = (isMain, name) => `${isMain ? 'btn' : 'link'} ${name}`

/** The changed files by top folder: "src/ a.ts, b.ts", each name opening its diff; then "… N more" (all of them). */
function filesList(files, post) {
  const section = el('section', 'prfiles')
  section.setAttribute('aria-label', 'Changed files')
  section.append(el('p', 'prlabel', `${files.total} changed file${files.total === 1 ? '' : 's'}`))
  const list = el('ul')
  for (const group of files.groups) {
    const item = el('li')
    if (group.folder) item.append(el('span', 'prdir', `${group.folder}/`), ' ')
    group.names.forEach((name, i) => {
      if (i) item.append(', ')
      const file = button('link prfile', name, offerAct(post, 'diff', { path: group.paths[i] }))
      file.title = `${group.paths[i]}: open the diff`
      item.append(file)
    })
    list.append(item)
  }
  if (files.more > 0) {
    const item = el('li', 'prmore')
    item.append(button('link prall', `… ${files.more} more`, offerAct(post, 'files')))
    list.append(item)
  }
  section.append(list)
  return section
}

/** One line of news, with its action ("This PR's tour needs a newer Code Journeys. · Update"). */
function noteLine(note, post) {
  const line = el('p', note.warn ? 'prnote warn' : 'prnote', note.text)
  if (note.action) line.append(' · ', button('link pract', note.action.label, offerAct(post, note.action.id)))
  return line
}

/** Write (filled when it is the page's main action, a link beside other news), Copy the prompt, Remove this worktree. */
function actions(offer, post) {
  const row = el('div', 'practions')
  const writing = offer.state?.kind === 'writing'
  if (offer.write !== 'none') {
    const estimate = offer.estimate ? ` · ${offer.estimate}` : ''
    const label = writing ? 'Writing the tour…' : `${offer.rewrite ? 'Rewrite my tour' : 'Write a tour of this PR'}${estimate}`
    const write = button(kindClass(offer.write === 'main', 'prwrite'), label, offerAct(post, 'write'))
    write.disabled = writing
    row.append(write)
  }
  const copyIsMain = offer.write === 'none' && !offer.remove
  if (offer.copy) row.append(button(kindClass(copyIsMain, 'prcopy'), 'Copy the prompt', offerAct(post, 'copy')))
  if (offer.remove) row.append(button('btn prremove', 'Remove this worktree', offerAct(post, 'remove')))
  return row
}

/** What happened last: the try failed (Try again), or the prompt was copied (the panel waits for the file). */
function stateLine(offer, post) {
  const state = offer.state
  if (!state || state.kind === 'writing') return undefined
  const line = el('p', `prstate ${state.kind}`)
  line.setAttribute('role', 'status')
  if (state.kind === 'failed') {
    line.append("Couldn't write the tour · ", button('link prretry', 'Try again', offerAct(post, 'write')))
  } else {
    line.append('Copied. The tour opens once your agent saves it.')
    line.title = state.path
  }
  return line
}

/**
 * One of the tour line's actions: a link posting `action`.
 * @typedef {{ cls: string, label: string, action: import('../../src/protocol/map').PrTourAction,
 *   disabled?: boolean, title?: string }} TourAction
 * @param {TourAction} a
 * @param {Post} post
 */
function tourButton(a, post) {
  const b = button(`link ${a.cls}`, a.label, () => post({ type: 'prTour', action: a.action }))
  if (a.disabled) b.disabled = true
  if (a.title) b.title = a.title
  return b
}

/**
 * The tour's line under the header: "Tour by Ann · written with Claude · for a1b2c3d" (muted), then how it stands,
 * amber ("1 commit behind": a link to what the tour misses), then Add steps for the new changes · Refresh · Write my
 * own · Your tour (3 steps); the changes no step covers (Show: the first one's diff); Add this tour to the pull request (its author only). None for other journeys.
 * @param {PrTourInfo['prTour']} pr
 * @param {Post} post
 */
export function prTourLines(pr, post) {
  if (!pr) return []
  const adding = !!pr.addSteps?.adding
  /** @type {(TourAction & { shown: boolean })[]} */
  const acts = [
    {
      shown: !!pr.addSteps, cls: 'praddsteps', action: 'addSteps', disabled: adding,
      label: adding ? 'Adding steps…' : `Add steps for the new changes · ${pr.addSteps?.estimate ?? ''}`,
      title: 'Your agent adds steps for the commits the tour doesn\'t cover yet',
    },
    { shown: !!pr.refresh, cls: 'prrefresh', label: 'Refresh', action: 'refresh' },
    { shown: !!pr.own, cls: 'prown', label: 'Write my own', action: 'own' },
    { shown: !!pr.other, cls: 'prother', label: pr.other ?? '', action: 'other' },
  ]
  const line = el('p', 'prline', pr.by)
  if (pr.behind) line.append(' · ', behindPart(pr, post))
  for (const a of acts) if (a.shown) line.append(' · ', tourButton(a, post))
  const out = [line]
  if (pr.newer) {
    const newer = el('p', 'prline prnewer', 'Author\'s tour needs a newer Code Journeys')
    newer.append(' · ', tourButton({ cls: 'prupdate', label: 'Update', action: 'update' }, post))
    out.push(newer)
  }
  if (pr.broken) {
    const broken = el('p', 'prline prnewer', 'Author\'s tour can\'t be read')
    broken.append(' · ', tourButton({ cls: 'propenfile', label: 'Open the file', action: 'openFile' }, post))
    out.push(broken)
  }
  if (pr.notCovered) {
    const missing = el('p', 'prline prmissing')
    missing.append(el('span', 'prbehind', pr.notCovered))
    missing.append(' · ', tourButton({ cls: 'prshow', label: 'Show', action: 'uncovered', title: 'The first one, in its diff' }, post))
    out.push(missing)
  }
  if (pr.share) {
    const sharing = pr.share === 'sharing'
    const share = el('p', 'prsharel')
    share.append(tourButton({
      cls: 'prshare',
      label: sharing ? 'Adding the tour to the pull request…' : 'Add this tour to the pull request',
      action: 'share',
      disabled: sharing,
      title: 'Commit it on the pull request\'s branch: every reviewer gets it',
    }, post))
    out.push(share)
  }
  return out
}

/** "1 commit behind", amber: a link to the diff the tour misses when there is one to show. */
function behindPart(pr, post) {
  if (!pr.missed) return el('span', 'prbehind', pr.behind)
  return tourButton({ cls: 'prbehind prmissed', label: pr.behind, action: 'missed', title: 'What the tour doesn\'t cover: the diff since its commit' }, post)
}

/** A step's tag on the storyline of a pull request's tour: "context" on a step the change didn't touch (the steps on
 *  the change, the usual case, carry none). Undefined: not a PR tour, or a step on the change. */
export function stepTag(pr, n) {
  if (!pr?.changed || pr.changed.includes(n)) return undefined
  const t = el('span', 'prtag', 'context')
  t.title = 'Code the change relies on, not changed by it'
  return t
}
