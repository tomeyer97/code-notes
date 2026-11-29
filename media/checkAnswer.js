// The Check view's answer box (check.js draws it: answerBoxes): under the selected question, a textarea for the
// answer (Ctrl+Enter sends it, Esc goes back to the code), its latest grade with the code links clickable, and "Next
// question ›" once it is done. Plain DOM, textContent only. It handles the view's `focus` (the keyboard into a
// question's box) and posts answer, draft, link, next, escape, regrade, focused and concern (src/protocol/check.ts).
//
// check.js draws the whole page again on every view, the box with it: the keyboard is saved before (saveFocus) and put
// back after (restoreFocus), and a `focus` stays pending until its box is drawn (a slow first render can take
// seconds), unless the person types or clicks in the page first.
import { el, button, joinDots } from './common.js'
import { watched } from './report.js'
import { plainText } from './codeSpans.js'

/** The answer box shows two lines and grows with the answer up to this many: the other questions stay in view. */
const MAX_LINES = 6
/** How long a draft waits for typing to pause before it is sent (ms). */
const DRAFT_DEBOUNCE_MS = 300
/** After a { type: 'focus' }: when to report whether the keyboard reached the box (ms). */
const FOCUS_CHECK_MS = 1200

/** Question `id`'s box (null: not drawn). */
const boxOf = (id) => /** @type {HTMLElement | null} */ (document.querySelector(`.answer[data-id="${CSS.escape(id)}"]`))
/** Element `e` is in question `id`'s box. */
const inBox = (e, id) => {
  const w = boxOf(id)
  return !!w && !!e && w.contains(e)
}
/** Nothing has the keyboard (the body has it): what was focused went with a redraw. */
const keyboardFree = () => !document.activeElement || document.activeElement === document.body

/** The keyboard into question `id`'s box, scrolled into view. Whether its box is drawn. */
function focusInto(id) {
  const w = boxOf(id)
  if (!w) return false
  focusBox(w)
  w.scrollIntoView({ block: 'nearest' })
  return true
}

/** The keyboard into box `w`: its textarea, the caret at `caret` ([start, end]; undefined: the end; null: left as
 *  it is), or else its "Next question ›". Whether there was one. */
function focusBox(w, caret) {
  const t = w.querySelector('textarea')
  const target = /** @type {HTMLElement | null} */ (t || w.querySelector('.next'))
  if (!target) return false
  target.focus()
  if (t && caret !== null) {
    const [start, end] = caret || [t.value.length, t.value.length]
    t.setSelectionRange(start, end)
  }
  return true
}

/** ⚠ then `text`: only the glyph takes the warning colour (amber text is too faint to read on light themes). */
export function warned(text) {
  return [el('span', 'warn-mark', '⚠'), ` ${text}`]
}

/**
 * The answer boxes of one page, posting with `post`. What they keep between renders lives here: what was typed, the
 * draft's timer, and the question whose answer was just sent.
 * @param {(m: import('../src/protocol/check').FromCheck) => void} post
 */
export function answerBoxes(post) {
  /** What was typed here, newer than the drafts the extension sends back. */
  const drafts = Object.create(null)
  let draftTimer
  /** The question whose answer was just sent from its box: once graded, the keyboard goes back into it (or onto "Next"). */
  let sent
  /** A `focus` whose box is not drawn yet: applied by the render that draws it (restoreFocus). */
  let pending
  // The person acted in the page first: their keyboard wins over a pending focus.
  for (const type of ['keydown', 'mousedown']) document.addEventListener(type, () => { pending = undefined }, true)

  /** Grade text: plain text and code links (a click lights the code; the keyboard stays in the box). */
  function parts(ps, id, w) {
    const s = el('span')
    for (const p of ps) {
      if (p.link === undefined) { s.append(p.text); continue }
      const b = button('codelink', p.text, () => {
        post({ type: 'link', id, i: p.link })
        const t = w.querySelector('textarea')
        if (t) t.focus()
      })
      b.title = 'Show this code'
      s.append(b)
    }
    return s
  }

  /** The textarea of answer `a` (row `r`): the draft kept, Ctrl+Enter sends it, Esc goes back to the code. */
  function answerArea(a, r) {
    const t = watched(el('textarea', 'box'))
    t.placeholder = 'Answer in 1–3 sentences'
    t.rows = 2
    const grow = () => {
      t.style.height = ''
      const lh = parseFloat(getComputedStyle(t).lineHeight) || 18
      if (t.scrollHeight > t.clientHeight) t.style.height = `${Math.min(t.scrollHeight + 2, MAX_LINES * lh + 10)}px`
    }
    t.setAttribute('aria-label', `Your answer to question ${a.n}: ${plainText(r.text)} (Ctrl+Enter sends it)`)
    t.value = drafts[a.id] ?? a.draft
    // Never disabled while checking: a disabled box drops the keyboard, and what is typed next after the grade
    // would go nowhere. It can't be sent again until the grade is in.
    if (a.checking) t.setAttribute('aria-busy', 'true')
    requestAnimationFrame(grow)
    // What is typed: kept here at once, sent to the extension once typing pauses.
    t.oninput = () => {
      grow()
      drafts[a.id] = t.value
      clearTimeout(draftTimer)
      draftTimer = setTimeout(() => post({ type: 'draft', id: a.id, text: t.value }), DRAFT_DEBOUNCE_MS)
    }
    // Keys bubble on to VS Code (its shortcuts work from here: Ctrl+G, Ctrl+P, Ctrl+' D); check.js leaves the
    // arrows in a box alone.
    t.onkeydown = (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        const text = t.value.trim()
        if (!text || a.checking) return
        drafts[a.id] = ''; clearTimeout(draftTimer)
        sent = a.id
        post({ type: 'answer', id: a.id, text })
      } else if (e.key === 'Escape') { e.preventDefault(); post({ type: 'escape' }) }
    }
    return t
  }

  /** The latest grade: ✓ and the feedback, a hint, what to say back. */
  function gradeBlock(a, w) {
    const g = el('div', `grade${a.grade.pass ? ' pass' : ''}`)
    const f = watched(el('p'))
    if (a.grade.pass) f.append(el('span', 'mark', '✓ '))
    f.append(parts(a.grade.feedback, a.id, w))
    g.append(f)
    if (a.grade.hint) {
      const h = watched(el('p', 'hint'))
      h.append(el('b', null, 'Hint: '), parts(a.grade.hint, a.id, w))
      g.append(h)
    }
    if (a.grade.say) g.append(watched(el('p', 'say', a.grade.say)))
    return g
  }

  /** A concern about the code and its actions (also here: the box may be closed after a pass). Its fix is in the
   *  code: said; it goes with Commit & push. */
  function concernBlock(a) {
    const c = el('div', 'concern')
    const said = el('p')
    said.append(...warned(a.concern.text))
    c.append(said)
    const acts = el('p', 'acts')
    const act = (label, action) => button('link', label, () => post({ type: 'concern', id: a.id, action }))
    if (a.concern.applied) {
      acts.append(...joinDots(
        el('span', 'applied', 'Fix applied · not committed'),
        act('Dismiss', 'dismiss'),
      ))
    } else {
      acts.append(...joinDots(
        act('Suggest a fix', 'fix'),
        act('Add TODO', 'todo'),
        act(a.concern.flagged ? 'Flagged ✓' : 'Flag for reviewer', 'flag'),
        act('Dismiss', 'dismiss'),
      ))
    }
    c.append(acts)
    return c
  }

  /**
   * The answer was sent from box `sent` and its grade is in: the keyboard back in that box (a retry, say it back) or
   * on "Next", when the keyboard was there before the render (`k`) or nothing has it now. Whether it went there.
   */
  function backToSentBox(k) {
    if (!sent) return false
    const w = boxOf(sent)
    // Its box is gone (another question selected): nothing to go back to.
    if (!w) { sent = undefined; return false }
    const graded = !w.querySelector('.checking')
    const wasThere = !!k && k.id === sent
    if (!graded || !(wasThere || keyboardFree())) return false
    sent = undefined
    return focusBox(w)
  }

  return {
    /** The box of answer view `a` (src/check/checkViewTypes.ts AnswerBox), for row `r`. */
    box(a, r) {
      const w = el('div', 'answer')
      w.dataset.id = a.id
      if (a.open) w.append(answerArea(a, r))
      if (a.checking) w.append(el('p', 'checking', 'Checking…'))
      // Couldn't grade it (the answer is kept): why, and Try again.
      else if (a.error) {
        const p = watched(el('p', 'failed'))
        p.append(...warned(`${a.error} `), button('link', 'Try again', () => post({ type: 'regrade', id: a.id })))
        w.append(p)
      } else if (a.grade) w.append(gradeBlock(a, w))
      if (a.concern) w.append(concernBlock(a))
      if (a.next) w.append(watched(button('link next', 'Next question ›', () => post({ type: 'next' }))))
      return w
    },
    /** Before the view is drawn again: where the keyboard is in a box ({ id, inBox: in its textarea, caret:
     *  [start, end] }), or undefined. */
    saveFocus() {
      const focused = /** @type {HTMLTextAreaElement | null} */ (document.activeElement)
      const w = /** @type {HTMLElement | null} */ (focused && focused.closest && focused.closest('.answer'))
      if (!focused || !w) return undefined
      const caret = [focused.selectionStart, focused.selectionEnd]
      return { id: w.dataset.id, inBox: focused.tagName === 'TEXTAREA', caret }
    },
    /** After: the keyboard back where it was (the box gone after a pass: on "Next question ›"). */
    restoreFocus(k) {
      if (pending && (!k || k.id === pending) && keyboardFree() && focusInto(pending)) { pending = undefined; return }
      if (backToSentBox(k) || !k) return
      const w = boxOf(k.id)
      if (w) focusBox(w, k.inBox ? k.caret : null)
    },
    /** The keyboard into question `id`'s box; about a second later, whether it got there is posted ('focused': the
     *  extension may try once more, src/check/view.ts). */
    focus(id) {
      setTimeout(() => {
        const ok = document.hasFocus() && inBox(document.activeElement, id)
        post({ type: 'focused', id, ok })
      }, FOCUS_CHECK_MS)
      // Its box may not be drawn yet (its view update can come seconds later on a slow machine): then the render that
      // draws it puts the keyboard there.
      pending = id
      requestAnimationFrame(() => { if (pending === id && focusInto(id)) pending = undefined })
    },
  }
}
