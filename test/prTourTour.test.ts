// Where a pull request's tour comes from, the part the PR panel and the PR comment share (src/core/prTourLookup.ts):
// the check file's journey, then the branch's shared tour, read through any `read`, and which files are passed over
// and why. The extension's worktree reads: test/prTourLookup.test.ts; the Action's, through a fake GitHub API:
// test/cli/pr-tour-comment.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkFileOf, sharedTourOf, slugOf } from '../src/core/ownFiles'
import { branchTours, stepCount, writtenFor, type ReadText } from '../src/core/prTourLookup'
import { REF, tourOn } from './helpers/prTours'

const HEAD = REF.head
const OF = { repo: REF.repo, number: REF.number }
const journey = (n = 2) => tourOn(['a.js', 'b.js', 'c.js'].slice(0, n), null)
const prTour = (pr: object = {}) => ({ ...journey(), pr: { ...REF, ...pr } })
const files = (f: Record<string, unknown>): ReadText => async (file) =>
  file in f ? (typeof f[file] === 'string' ? f[file] as string : JSON.stringify(f[file])) : undefined

test('the branch\'s files: its slug, under the check\'s folder and .code-notes/tours', () => {
  assert.equal(slugOf('Feat/Refunds'), 'feat-refunds')
  assert.equal(checkFileOf('feat/refunds'), 'understanding/feat-refunds.json')
  assert.equal(sharedTourOf('feat/refunds'), '.code-notes/tours/feat-refunds.json')
})

test('the check file\'s journey first, then the shared tour; who shared it and the commit it was written for', async () => {
  const r = await branchTours(files({
    [checkFileOf('b')]: { head: 'c'.repeat(40), journey: journey(3) },
    [sharedTourOf('b')]: prTour({ sharedBy: ' @Ann\n Lee ' }),
  }), 'b', OF)
  assert.deepEqual(r.all.map((t) => [t.source, stepCount(t)]), [['check', 3], ['shared', 2]])
  assert.equal(writtenFor(r.all[0]), 'c'.repeat(40))
  assert.equal(writtenFor(r.all[1]), HEAD)
  assert.equal(r.all[1].sharedBy, 'Ann Lee')
  assert.deepEqual(r.passedOver, [])
})

test('passed over, and why: not JSON (its line), a newer format, steps the reader leaves out, another pull request\'s', async () => {
  const r = await branchTours(files({ [checkFileOf('b')]: '{"a":\n1,\n]', [sharedTourOf('b')]: prTour({ number: 3 }) }), 'b', OF)
  assert.deepEqual(r.passedOver.map((p) => [p.source, p.kind, p.line ?? p.why]), [
    ['check', 'broken', 3],
    ['shared', 'other', 'it is the tour of #3 of octo/hello'],
  ])
  const newer = await branchTours(files({ [sharedTourOf('b')]: { ...prTour(), version: 9 } }), 'b', OF)
  assert.deepEqual(newer.passedOver.map((p) => [p.kind, p.version]), [['newer', 9]])
  const noPr = await branchTours(files({ [sharedTourOf('b')]: journey() }), 'b', OF)
  assert.deepEqual(noPr.passedOver.map((p) => p.kind), ['broken'], 'a shared tour says which pull request it is of')
  const none = await branchTours(files({ [checkFileOf('b')]: { head: HEAD } }), 'b', OF)
  assert.deepEqual(none, { all: [], passedOver: [] }, 'a check file without a journey: no tour, nothing wrong')
})
