// The one rule both the Action and the extension use to skip the tour offer on small changes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeSize, isDocFile, TINY_CODE_LINES } from '../src/core/prSize'

test('documentation files are told apart from code', () => {
  for (const p of ['README.md', 'docs/setup.ts', 'doc/a.png', 'guide.rst', 'LICENSE', 'sub/CHANGELOG.md', '.github/CODEOWNERS']) {
    assert.ok(isDocFile(p), p)
  }
  for (const p of ['src/docs.ts', 'api/refunds.js', 'charts/shop/values.yaml', 'mydocs/x.ts']) assert.ok(!isDocFile(p), p)
})

test('a docs-only change is small whatever its size', () => {
  const s = changeSize([{ path: 'README.md', added: 400, removed: 10 }])
  assert.deepEqual(s, { codeLines: 0, docsOnly: true, small: true })
})

test('code lines decide: under the threshold small, at it not', () => {
  const at = (n: number) => changeSize([{ path: 'api/a.js', added: n, removed: 0 }, { path: 'README.md', added: 50, removed: 0 }])
  assert.equal(at(TINY_CODE_LINES - 1).small, true)
  assert.equal(at(TINY_CODE_LINES).small, false)
  assert.equal(at(TINY_CODE_LINES).codeLines, TINY_CODE_LINES)
  assert.equal(at(TINY_CODE_LINES).docsOnly, false)
})

test('no files: not docs-only, small', () => {
  assert.deepEqual(changeSize([]), { codeLines: 0, docsOnly: false, small: true })
})
