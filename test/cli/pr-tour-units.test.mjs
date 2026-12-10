// The PR tour CLI's pure parts: the changed lines of a patch (base side) and their weights, the change's size, the
// journeys' ranking, the status line, a broken file's line and a journey title made plain.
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

const change = (file, weights) => ({ file, spans: [], weights: new Map(weights) })

test('changedWeights: every changed line counts, added ones on the base line above them', () => {
  assert.deepEqual(cli.changedWeights('@@ -10,4 +10,6 @@\n a\n-b\n+B\n+B2\n+B3\n d'), new Map([[11, 4]]), 'a line replaced by three: 4 changed lines there')
  assert.deepEqual(cli.changesOf([{ filename: 'a.js', status: 'modified', additions: 3, deletions: 1, patch: '@@ -1,2 +1,4 @@\n a\n+x\n+y\n+z\n-b' }]).files[0].weights, new Map([[1, 3], [2, 1]]))
})

test('changesOf: the size by src/core/prSize\'s rule, from the files API\'s additions and deletions', () => {
  const f = (filename, additions, deletions = 0) => ({ filename, status: 'modified', additions, deletions, patch: '@@ -1 +1 @@\n-a\n+b' })
  assert.equal(cli.changesOf([f('README.md', 200)]).size.small, true, 'docs only')
  assert.equal(cli.changesOf([f('a.js', 10, 9)]).size.small, true, '19 code lines')
  assert.equal(cli.changesOf([f('a.js', 10, 10)]).size.small, false, '20 code lines')
  assert.equal(cli.changesOf([]).size.small, true)
})

test('rankJourneys: by changed lines covered (weighted), at the step covering most; at most 3', () => {
  const changes = [change('a.js', [[10, 1], [50, 6]]), change('b.js', [[5, 1]])]
  const items = [
    item('near-miss', [['a.js', 11, 20]]),
    item('one', [['b.js', 1, 9]]),
    item('both', [['x.js', 1, 2], ['a.js', 8, 12], ['a.js', 49, 60]]),
    item('b-heavy', [['b.js', 4, 6], ['b.js', 30, 31]]),
    item('fourth', [['a.js', 10, 10]]),
  ]
  const pick = (title, step, file, start, end) => ({ title, step, file, range: { start, end } })
  assert.deepEqual(cli.rankJourneys(items, changes), [pick('both', 3, 'a.js', 49, 60), pick('one', 1, 'b.js', 1, 9), pick('b-heavy', 1, 'b.js', 4, 6)])
  assert.deepEqual(cli.rankJourneys(items, changes, 5).map((p) => p.title), ['both', 'one', 'b-heavy', 'fourth'])
  assert.deepEqual(cli.rankJourneys(items, []), [])
})

test('rankJourneys: a journey on a few incidental lines of a bigger change is not named (MIN_SHARE, MIN_LINES)', () => {
  assert.equal(cli.MIN_SHARE, 0.1)
  assert.equal(cli.MIN_LINES, 50)
  // 45 changed lines (server.js 27, worker.js 16, secret.yaml 2): the Helm journey covers 2 (4%), under 10%.
  const changes = [change('server.js', [[10, 27]]), change('worker.js', [[59, 16]]), change('secret.yaml', [[3, 2]])]
  const items = [item('helm', [['secret.yaml', 1, 9]]), item('email', [['worker.js', 50, 70]]), item('routing', [['server.js', 1, 20]])]
  assert.deepEqual(cli.rankJourneys(items, changes).map((p) => p.title), ['routing', 'email'])
  // 10%: exactly enough.
  assert.deepEqual(cli.rankJourneys([item('j', [['s.js', 1, 1]])], [change('s.js', [[1, 1], [9, 9]])]).map((p) => p.title), ['j'])
  // A big change: 50 lines are always enough, even under 10%.
  const big = [change('s.js', [[1, 50], [100, 950]])]
  assert.deepEqual(cli.rankJourneys([item('j', [['s.js', 1, 1]]), item('k', [['s.js', 2, 99]])], big).map((p) => p.title), ['j'])
})

test('statusLine: who committed it (never an @-mention), how many steps, which commit, how far behind', () => {
  const head = 'a1b2c3d4e5'
  assert.equal(cli.statusLine(undefined), cli.NO_TOUR)
  assert.equal(cli.NO_TOUR, 'Opens this PR in VS Code · no tour yet')
  assert.equal(cli.statusLine({ steps: 7, commit: head, by: 'ada' }), 'Tour by `ada` · 7 steps · for a1b2c3d')
  assert.equal(cli.statusLine({ steps: 1, commit: head, behind: 3, by: 'ada' }), 'Tour by `ada` · 1 step · for a1b2c3d (3 commits behind)')
  assert.equal(cli.statusLine({ steps: 2 }), 'Tour · 2 steps')
  assert.equal(cli.statusLine({ steps: 2, by: 'x`y' }), 'Tour by the author · 2 steps')
  assert.equal(cli.statusLine({ problem: 'unreadable', file: 't.json', line: 4 }), 'The tour in `t.json` (line 4) can\'t be read: fix or delete it')
})

test('readJson: the line a broken file stops at', () => {
  assert.deepEqual(cli.readJson(undefined), { ok: false, missing: true })
  assert.deepEqual(cli.readJson('{"a":\n1,\n]'), { ok: false, missing: false, line: 3 })
  assert.deepEqual(cli.readJson('{"a":1}'), { ok: true, value: { a: 1 } })
})

test('plain: one line, Markdown and mentions escaped, at most 80 characters', () => {
  assert.equal(cli.plain('  Pay [now](x)\n *fast* @team <b> '), 'Pay \\[now\\]\\(x\\) \\*fast\\* \\@team \\<b\\>')
  assert.equal(cli.plain('x'.repeat(100)).length, 80)
})

test('the journeys folder defaults to codeNotes.journeys.folder\'s default', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  assert.equal(cli.DEFAULT_JOURNEYS_FOLDER, pkg.contributes.configuration.properties['codeNotes.journeys.folder'].default)
})
