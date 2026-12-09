// Where a pull request's tour comes from (src/prs/tourLookup.ts), first found wins: the check file's journey, the
// shared tour on the branch, the personal tour in the notes folder, none. Fixture files in a temporary worktree.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { findPrTour, personalTourFile, type LookupInput } from '../src/prs/tourLookup'
import { REF, tourOn, writeJson } from './helpers/prTours'

const CHECK = 'understanding/feat-refunds.json'
const SHARED = '.code-notes/tours/feat-refunds.json'
const PERSONAL = '.code-notes/pr-tours/github.com/octo/hello/7.json'

/** A worktree with the files given (each written as JSON), and the lookup's input for it. */
function worktree(files: Record<string, unknown>): LookupInput & { cleanup(): void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-prtour-'))
  for (const [rel, v] of Object.entries(files)) writeJson(dir, rel, v)
  return { worktree: dir, branch: 'feat/refunds', notesFolder: '.code-notes', ref: REF, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

const checkWith = (journey?: unknown) => ({ version: 1, branch: 'feat/refunds', head: REF.head, questions: [], ...(journey ? { journey } : {}) })
const tour = (title: string) => ({ ...tourOn(['a.js', 'b.js']), title })

test('(a) the check file\'s journey comes first', async () => {
  const w = worktree({ [CHECK]: checkWith(tour('check')), [SHARED]: tour('shared'), [PERSONAL]: tour('personal') })
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'check')
    assert.equal(r.found?.file, path.join(w.worktree, CHECK))
    assert.equal(r.found?.tour.title, 'check')
  } finally { w.cleanup() }
})

test('(b) then the shared tour on the branch (a check file without a tour is no tour)', async () => {
  const w = worktree({ [CHECK]: checkWith(), [SHARED]: tour('shared'), [PERSONAL]: tour('personal') })
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'shared')
    assert.deepEqual(r.found?.pr, REF)
  } finally { w.cleanup() }
})

test('(c) then the personal tour, keyed by host, repository and number', async () => {
  const w = worktree({ [PERSONAL]: tour('personal') })
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'personal')
    assert.equal(r.found?.file, personalTourFile(w))
    assert.equal(r.found?.file, path.join(w.worktree, PERSONAL))
  } finally { w.cleanup() }
})

test('(d) none: nothing found, nothing passed over', async () => {
  const w = worktree({})
  try {
    assert.deepEqual(await findPrTour(w), { passedOver: [] })
  } finally { w.cleanup() }
})

test('a file there that can\'t be walked is passed over (and said why); the next place is looked at', async () => {
  const w = worktree({
    [CHECK]: checkWith({ ...tour('broken'), version: 3 }),
    [SHARED]: { ...tour('no pr'), pr: undefined },
    [PERSONAL]: tour('personal'),
  })
  fs.writeFileSync(path.join(w.worktree, SHARED), '{ not json')
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'personal')
    assert.equal(r.passedOver.length, 2)
    assert.match(r.passedOver[0], /^check tour: format v3 is newer/)
    assert.equal(r.passedOver[1], 'shared tour: not valid JSON')
  } finally { w.cleanup() }
})

test('a personal tour of another pull request is not this one\'s; without a branch only the personal tour is looked for', async () => {
  const w = worktree({ [PERSONAL]: { ...tour('other'), pr: { ...REF, number: 8 } }, [SHARED]: tour('shared') })
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'shared')
    const noBranch = await findPrTour({ ...w, branch: undefined })
    assert.equal(noBranch.found, undefined)
    assert.deepEqual(noBranch.passedOver, ['personal tour: it is the tour of #8 of octo/hello'])
  } finally { w.cleanup() }
})
