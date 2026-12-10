// The PR tour CLI's words (cli/pr-tour/body.ts): the tour's status line, the badge's address, a journey title made
// plain. The whole comment and check run, byte for byte: test/cli/golden-pr-tour.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { badgeUrl, NO_TOUR, plain, statusLine } from '../cli/pr-tour/body'

test('statusLine: who committed it (never an @-mention), how many steps, which commit; never how far behind', () => {
  const head = 'a1b2c3d4e5'
  assert.equal(statusLine(undefined), NO_TOUR)
  assert.equal(NO_TOUR, 'Opens this PR in VS Code · no tour yet')
  assert.equal(statusLine({ steps: 7, commit: head, by: 'ada' }), 'Tour by `ada` · 7 steps · for a1b2c3d')
  assert.equal(statusLine({ steps: 1, commit: head, by: 'ada' }), 'Tour by `ada` · 1 step · for a1b2c3d')
  assert.equal(statusLine({ steps: 2 }), 'Tour · 2 steps')
  assert.equal(statusLine({ steps: 2, by: 'x`y' }), 'Tour by the author · 2 steps')
  assert.equal(statusLine({ problem: 'unreadable', file: 't.json', line: 4 }), 'The tour in `t.json` (line 4) can\'t be read: fix or delete it')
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
