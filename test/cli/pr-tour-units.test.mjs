// The PR tour CLI's pure parts: the changed lines of a patch (base side), the journeys' ranking, the status line and
// a journey title made plain.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { root } from './helpers/repos.mjs'
import { prTourCli } from './helpers/prTour.mjs'

const cli = await prTourCli()
const item = (key, places) => ({ key, kind: 'journey', title: key, question: '', summary: '', files: places.map((p) => p[0]), stepTitles: [], ranges: places.map(([, start, end]) => ({ start, end })), steps: places.length, stale: 0, isNew: false, resume: 0 })

test('changedLines: removed lines, the line above added ones, merged into spans', () => {
  assert.deepEqual(cli.changedLines('@@ -10,4 +10,4 @@\n a\n-b\n-c\n+B\n d'), [{ start: 11, end: 12 }])
  assert.deepEqual(cli.changedLines('@@ -5,2 +5,3 @@\n a\n+new\n b'), [{ start: 5, end: 5 }])
  assert.deepEqual(cli.changedLines('@@ -7,0 +8,2 @@\n+x\n+y'), [{ start: 7, end: 7 }], '-a,0: added after base line a')
  assert.deepEqual(cli.changedLines('@@ -0,0 +1 @@\n+x'), [{ start: 1, end: 1 }])
  assert.deepEqual(cli.changedLines('@@ -1,3 +1,3 @@\n-a\n+A\n b\n-c\n\\ No newline at end of file\n+C'), [{ start: 1, end: 1 }, { start: 3, end: 3 }])
  assert.deepEqual(cli.changedLines('@@ -1,2 +1,2 @@\n a\n b\n@@ -40 +40 @@\n-x\n+y'), [{ start: 40, end: 40 }])
})

test('rankJourneys: only journeys on changed lines; most stretches best shown first; at most 3', () => {
  const changes = [{ file: 'a.js', spans: [{ start: 10, end: 10 }, { start: 50, end: 52 }] }, { file: 'b.js', spans: [{ start: 5, end: 5 }] }]
  const items = [
    item('near-miss', [['a.js', 11, 20]]),
    item('one', [['b.js', 1, 9]]),
    item('both', [['x.js', 1, 2], ['a.js', 8, 12], ['a.js', 49, 49], ['a.js', 51, 60]]),
    item('b-heavy', [['b.js', 4, 6], ['b.js', 30, 31]]),
    item('fourth', [['a.js', 10, 10]]),
  ]
  assert.deepEqual(cli.rankJourneys(items, changes), [{ title: 'both', step: 2 }, { title: 'fourth', step: 1 }, { title: 'b-heavy', step: 1 }])
  assert.deepEqual(cli.rankJourneys(items, changes, 5).map((p) => p.title), ['both', 'fourth', 'b-heavy', 'one'])
  assert.deepEqual(cli.rankJourneys(items, []), [])
})

test('statusLine: who, how many steps, which commit, how far behind', () => {
  const head = 'a1b2c3d4e5'
  assert.equal(cli.statusLine(undefined, 'ada'), cli.NO_TOUR)
  assert.equal(cli.statusLine({ steps: 7, commit: head }, 'ada'), 'Tour by @ada · 7 steps · for a1b2c3d')
  assert.equal(cli.statusLine({ steps: 1, commit: head, behind: 3 }, 'ada'), 'Tour by @ada · 1 step · for a1b2c3d (3 commits behind)')
  assert.equal(cli.statusLine({ steps: 2 }, ''), 'Tour · 2 steps')
})

test('plain: one line, Markdown and mentions escaped, at most 80 characters', () => {
  assert.equal(cli.plain('  Pay [now](x)\n *fast* @team <b> '), 'Pay \\[now\\]\\(x\\) \\*fast\\* \\@team \\<b\\>')
  assert.equal(cli.plain('x'.repeat(100)).length, 80)
})

test('the journeys folder defaults to codeNotes.journeys.folder\'s default', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.equal(cli.DEFAULT_JOURNEYS_FOLDER, pkg.contributes.configuration.properties['codeNotes.journeys.folder'].default)
})
