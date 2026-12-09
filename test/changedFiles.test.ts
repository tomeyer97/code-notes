// The offer's changed files (src/core/changedFiles.ts): by top folder, at most 6 names, then "… N more".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupChangedFiles, moreLine } from '../src/core/changedFiles'

test('grouped by top folder, the biggest group first; root files in the "" group', () => {
  const r = groupChangedFiles(['src/a.ts', 'README.md', 'src/b/c.ts', 'test/a.test.ts'])
  assert.deepEqual(r, {
    groups: [{ folder: 'src', names: ['a.ts', 'b/c.ts'] }, { folder: '', names: ['README.md'] }, { folder: 'test', names: ['a.test.ts'] }],
    more: 0, total: 4,
  })
})

test('at most 6 names in all, then "… N more"', () => {
  const files = [...Array.from({ length: 5 }, (_, i) => `src/f${i}.ts`), ...Array.from({ length: 4 }, (_, i) => `test/t${i}.ts`)]
  const r = groupChangedFiles(files)
  assert.deepEqual(r.groups, [{ folder: 'src', names: ['f0.ts', 'f1.ts', 'f2.ts', 'f3.ts', 'f4.ts'] }, { folder: 'test', names: ['t0.ts'] }])
  assert.equal(r.groups.flatMap((g) => g.names).length, 6)
  assert.equal(r.more, 3)
  assert.equal(moreLine(r.more), '… 3 more')
  assert.equal(moreLine(0), '')
})

test('a file listed twice counts once; none: no groups', () => {
  assert.equal(groupChangedFiles(['a.js', 'a.js']).total, 1)
  assert.deepEqual(groupChangedFiles([]), { groups: [], more: 0, total: 0 })
})
