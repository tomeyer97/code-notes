// A pull request's diff as line ranges (src/core/prDiffMap.ts) and what Refresh says of new commits
// (src/prs/tour/refreshTour.ts): changed lines, a step's old lines followed to their new place, changes no step covers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changedRanges, changedSteps, hunksOf, mapRange, parseHunks, uncoveredFiles, uncoveredHunks } from '../src/core/prDiffMap'
import { notInTourLine } from '../src/prs/tour/refreshTour'

const DIFF = [
  'diff --git a/src/a.js b/src/a.js', '--- a/src/a.js', '+++ b/src/a.js',
  '@@ -3,0 +4,2 @@', '+x', '+y',
  '@@ -10,3 +12,2 @@', '-a', '-b', '-c', '+d', '+e',
  'diff --git a/old.js b/old.js', '--- a/old.js', '+++ /dev/null', '@@ -1,2 +0,0 @@', '-1', '-2',
  'diff --git a/new.js b/new.js', '--- /dev/null', '+++ b/new.js', '@@ -0,0 +1 @@', '+n',
].join('\n')

test('parse: each file\'s hunks (a deleted file by its old path; a count left out is 1)', () => {
  const h = parseHunks(DIFF)
  assert.deepEqual([...h.keys()], ['src/a.js', 'old.js', 'new.js'])
  assert.deepEqual(h.get('src/a.js'), [{ oldStart: 3, oldCount: 0, newStart: 4, newCount: 2 }, { oldStart: 10, oldCount: 3, newStart: 12, newCount: 2 }])
  assert.deepEqual(h.get('new.js'), [{ oldStart: 0, oldCount: 0, newStart: 1, newCount: 1 }])
  assert.deepEqual(changedRanges(h.get('src/a.js')!), [{ start: 4, end: 5 }, { start: 12, end: 13 }])
  assert.deepEqual(changedRanges(h.get('old.js')!), [], 'only removed: no line to mark')
})

test('hunksOf: one file\'s patch (no file header) as hunks with their lines, by the same header rule', () => {
  const patch = ['@@ -3,0 +4,2 @@ name', '+x', '+y', '@@ -10 +12,2 @@', '-a', '+d', '+e', '\\ No newline at end of file'].join('\n')
  assert.deepEqual(hunksOf(patch), [
    { oldStart: 3, oldCount: 0, newStart: 4, newCount: 2, lines: ['+x', '+y'] },
    { oldStart: 10, oldCount: 1, newStart: 12, newCount: 2, lines: ['-a', '+d', '+e', '\\ No newline at end of file'] },
  ])
  assert.deepEqual(hunksOf('stray\n@@ -1 +1 @@\n-a'), [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, lines: ['-a'] }])
  assert.deepEqual(hunksOf(''), [])
})

test('a step\'s old lines through the hunks: shifted below an insertion; rewritten lines go to the hunk\'s new lines', () => {
  const hs = parseHunks(DIFF).get('src/a.js')!
  assert.deepEqual(mapRange(hs, { start: 1, end: 2 }), { start: 1, end: 2 }, 'above every hunk')
  assert.deepEqual(mapRange(hs, { start: 6, end: 8 }), { start: 8, end: 10 }, 'below the insertion of 2')
  assert.deepEqual(mapRange(hs, { start: 10, end: 12 }), { start: 12, end: 13 }, 'the rewritten lines: their new place')
  assert.deepEqual(mapRange(hs, { start: 20, end: 21 }), { start: 21, end: 22 }, '+2 -3 above: one up')
})

test('changes no step covers; steps on the change and context', () => {
  const h = parseHunks(DIFF)
  const steps = [{ file: 'src/a.js', start: 4, end: 6 }, { file: 'lib/b.js', start: 1, end: 5 }]
  assert.deepEqual(uncoveredFiles(h, steps), ['src/a.js', 'old.js', 'new.js'], 'the second hunk of a.js is 6 lines below the step')
  assert.deepEqual(uncoveredFiles(h, [...steps, { file: 'src/a.js', start: 12, end: 13 }, { file: 'old.js', start: 1, end: 1 }, { file: 'new.js', start: 1, end: 1 }]), [])
  const ranges = new Map([...h].map(([f, hs]) => [f, changedRanges(hs)]))
  assert.deepEqual(changedSteps(ranges, steps), [1])
})

test('coverage hunk by hunk: a file with a step on one hunk is named at the hunk it misses, never as a whole', () => {
  const h = parseHunks(DIFF)
  const steps = [{ file: 'src/a.js', start: 4, end: 6 }, { file: 'lib/b.js', start: 1, end: 5 }]
  assert.deepEqual(uncoveredHunks(h, steps), [{ file: 'src/a.js', line: 12 }, { file: 'old.js', line: 1 }, { file: 'new.js', line: 1 }])
  // A step on README.md 1-3 and a change at 50: only the change at 50 is missing.
  const readme = parseHunks(['--- a/README.md', '+++ b/README.md', '@@ -3 +3 @@', '-a', '+b', '@@ -50 +50,3 @@', '-c', '+d', '+e', '+f'].join('\n'))
  const gaps = uncoveredHunks(readme, [{ file: 'README.md', start: 1, end: 3 }])
  assert.deepEqual(gaps, [{ file: 'README.md', line: 50 }])
  assert.equal(notInTourLine(gaps, 'opened'), 'Not in the tour: README.md line 50')
  assert.equal(notInTourLine([], 'refreshed'), undefined)
  assert.equal(notInTourLine([{ file: 'src/a.js', line: 3 }, { file: 'b.js', line: 9 }], 'refreshed'), 'Not in the tour: new changes at a.js line 3 and b.js line 9')
  assert.equal(notInTourLine(['a', 'b', 'c', 'd', 'e'].map((file) => ({ file, line: 1 })), 'opened'), 'Not in the tour: a line 1, b line 1, c line 1 and 2 more')
  assert.equal(notInTourLine([], 'opened'), undefined)
})
