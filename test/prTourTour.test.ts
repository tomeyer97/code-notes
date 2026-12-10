// The PR tour CLI's tour lookup (cli/pr-tour/tour.ts): where a branch's shared tour is, and the line a broken tour file
// stops at. Looking it up through a fake GitHub API: test/cli/pr-tour-comment.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readJson, sharedBy, tourFileFor } from '../cli/pr-tour/tour'

test('tourFileFor: the branch\'s slug under .code-notes/tours', () => {
  assert.equal(tourFileFor('feat/refunds'), '.code-notes/tours/feat-refunds.json')
})

test('readJson: the line a broken file stops at', () => {
  assert.deepEqual(readJson(undefined), { ok: false, missing: true })
  assert.deepEqual(readJson('{"a":\n1,\n]'), { ok: false, missing: false, line: 3 })
  assert.deepEqual(readJson('{"a":1}'), { ok: true, value: { a: 1 } })
})

test('sharedBy: the name the tour was shared under, on one line, never an @-mention', () => {
  assert.equal(sharedBy('  Bob\n Martins '), 'Bob Martins')
  assert.equal(sharedBy('@bob'), 'bob')
  for (const bad of [undefined, '', '  ', '@', 42, { name: 'x' }]) assert.equal(sharedBy(bad), undefined)
})
