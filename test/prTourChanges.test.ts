// The PR tour CLI's changed lines (cli/pr-tour/changes.ts): a patch's base lines and their weights (on prDiffMap's
// hunk parser), and the change's size from the files API.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changedLines, changedWeights, changesOf } from '../cli/pr-tour/changes'

test('changedLines: removed lines, the line above added ones, merged into spans', () => {
  assert.deepEqual(changedLines('@@ -10,4 +10,4 @@\n a\n-b\n-c\n+B\n d'), [{ start: 11, end: 12 }])
  assert.deepEqual(changedLines('@@ -5,2 +5,3 @@\n a\n+new\n b'), [{ start: 5, end: 5 }])
  assert.deepEqual(changedLines('@@ -7,0 +8,2 @@\n+x\n+y'), [{ start: 7, end: 7 }], '-a,0: added after base line a')
  assert.deepEqual(changedLines('@@ -0,0 +1 @@\n+x'), [{ start: 1, end: 1 }])
  assert.deepEqual(changedLines('@@ -1,3 +1,3 @@\n-a\n+A\n b\n-c\n\\ No newline at end of file\n+C'), [{ start: 1, end: 1 }, { start: 3, end: 3 }])
  assert.deepEqual(changedLines('@@ -1,2 +1,2 @@\n a\n b\n@@ -40 +40 @@\n-x\n+y'), [{ start: 40, end: 40 }])
})

test('changedWeights: every changed line counts, added ones on the base line above them', () => {
  assert.deepEqual(changedWeights('@@ -10,4 +10,6 @@\n a\n-b\n+B\n+B2\n+B3\n d'), new Map([[11, 4]]), 'a line replaced by three: 4 changed lines there')
  const patch = '@@ -1,2 +1,4 @@\n a\n+x\n+y\n+z\n-b'
  assert.deepEqual(changesOf([{ filename: 'a.js', status: 'modified', additions: 3, deletions: 1, patch }]).files[0].weights, new Map([[1, 3], [2, 1]]))
})

test('changesOf: added files and files without a patch have no base lines; a renamed file is named by its old path', () => {
  const patch = '@@ -1 +1 @@\n-a\n+b'
  const files = changesOf([
    { filename: 'new.js', status: 'added', patch: '@@ -0,0 +1 @@\n+n' },
    { filename: 'huge.js', status: 'modified' },
    { filename: 'now.js', previous_filename: 'was.js', status: 'renamed', patch },
  ]).files
  assert.deepEqual(files, [{ file: 'was.js', spans: [{ start: 1, end: 1 }], weights: new Map([[1, 2]]) }])
})

test('changesOf: the size by src/core/prSize\'s rule, from the files API\'s additions and deletions', () => {
  const f = (filename: string, additions: number, deletions = 0) => ({ filename, status: 'modified', additions, deletions, patch: '@@ -1 +1 @@\n-a\n+b' })
  assert.equal(changesOf([f('README.md', 200)]).size.small, true, 'docs only')
  assert.equal(changesOf([f('a.js', 10, 9)]).size.small, true, '19 code lines')
  assert.equal(changesOf([f('a.js', 10, 10)]).size.small, false, '20 code lines')
  assert.equal(changesOf([]).size.small, true)
})

test('changesOf: Code Journeys\' own files (a shared tour, the check file) count neither for the total nor the size', () => {
  const f = (filename: string, additions: number, deletions = 0) => ({ filename, status: 'modified', additions, deletions })
  const c = changesOf([f('a.js', 10, 2), { ...f('b.js', 30), status: 'added' }, f('.code-notes/tours/x.json', 600), f('understanding/x.json', 80)])
  assert.equal(c.total, 42, 'new files count; own files don\'t')
  assert.equal(changesOf([f('a.js', 5), f('.code-notes/tours/x.json', 600)]).size.small, true, 'a shared tour doesn\'t make a small change big')
})
