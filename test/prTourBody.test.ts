// The PR tour CLI's words (cli/pr-tour/body.ts): the tour's status line, the badge's address, a journey title made
// plain. The whole comment, byte for byte: test/cli/golden-pr-tour.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { badgeUrl, NO_TOUR, plain, statusLine } from '../cli/pr-tour/body'

test('statusLine: whose tour (never an @-mention), how many steps, how far behind in words; never a bare commit hash', () => {
  assert.equal(statusLine(undefined), NO_TOUR)
  assert.equal(NO_TOUR, 'Opens this PR in VS Code · no tour yet')
  assert.equal(statusLine({ steps: 7, by: 'Ada Lovelace' }), 'Tour by Ada Lovelace · 7 steps')
  assert.equal(statusLine({ steps: 1, by: 'ada', behind: { count: 1, rewritten: false } }), 'Tour by ada · 1 step · 1 commit behind')
  assert.equal(statusLine({ steps: 4, by: 'ada', behind: { count: 3, rewritten: false } }), 'Tour by ada · 4 steps · 3 commits behind')
  assert.equal(statusLine({ steps: 4, by: 'ada', behind: { count: 0, rewritten: true } }), 'Tour by ada · 4 steps · written before a force-push')
  assert.equal(statusLine({ steps: 4, by: 'ada', behind: { count: 0, rewritten: false, unknown: true } }), 'Tour by ada · 4 steps · written for an earlier commit')
  assert.equal(statusLine({ steps: 2 }), 'Tour · 2 steps')
  assert.equal(statusLine({ steps: 2, by: 'A *bold* [name]' }), 'Tour by A \\*bold\\* \\[name\\] · 2 steps')
  assert.equal(statusLine({ source: 'check', kind: 'newer', why: 'x', file: 'u.json', version: 3 }), 'The tour in `u.json` is format v3: it needs a newer Code Journeys')
  assert.equal(statusLine({ source: 'shared', kind: 'broken', why: 'not valid JSON (line 4)', file: 't.json', line: 4 }), 'The tour in `t.json` (line 4) can\'t be read: fix or delete it')
})

test('badgeUrl: the SVG committed in action/ at the action\'s ref', () => {
  for (const ref of ['v9.9.9', 'feat/x', 'f'.repeat(40)]) {
    assert.equal(badgeUrl(ref), `https://raw.githubusercontent.com/tomeyer97/code-notes/${ref}/action/tour-badge.svg?sanitize=true`)
  }
})

test('plain: one line, Markdown and mentions escaped, at most 80 characters', () => {
  assert.equal(plain('  Pay [now](x)\n *fast* @team <b> '), 'Pay \\[now\\]\\(x\\) \\*fast\\* \\@team \\<b\\>')
  assert.equal(plain('x'.repeat(100)).length, 80)
})
