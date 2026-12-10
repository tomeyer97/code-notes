// Where a pull request's tour comes from (src/prs/tour/tourLookup.ts): the check file's journey, the shared tour on the
// branch (only when it is this pull request's), the personal tour in the extension's storage; every one found stays
// reachable; files that can't be walked are passed over with their kind (newer, broken with its line, another PR's).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { authorCopyFile, findPrTour, personalTourFile, tourHash, type LookupInput } from '../src/prs/tour/tourLookup'
import { jsonErrorLine } from '../src/platform/jsonFile'
import { REF, tourOn, writeJson } from './helpers/prTours'

const CHECK = 'understanding/feat-refunds.json'
const SHARED = '.code-notes/tours/feat-refunds.json'

/** A worktree with the files given (each written as JSON), a storage folder for personal tours, and the lookup's input. */
function worktree(files: Record<string, unknown>, personal?: unknown): LookupInput & { cleanup(): void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-prtour-'))
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-prstore-'))
  for (const [rel, v] of Object.entries(files)) writeJson(dir, rel, v)
  const i = { worktree: dir, branch: 'feat/refunds', personalDir: path.join(store, 'pr-tours'), ref: REF }
  if (personal) writeJson('/', personalTourFile(i), personal)
  return { ...i, cleanup: () => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(store, { recursive: true, force: true }) } }
}

const checkWith = (journey?: unknown) => ({ version: 1, branch: 'feat/refunds', head: REF.head, questions: [], ...(journey ? { journey } : {}) })
const tour = (title: string) => ({ ...tourOn(['a.js', 'b.js']), title })

test('(a) the check file\'s journey comes first; the others found stay reachable', async () => {
  const w = worktree({ [CHECK]: checkWith(tour('check')), [SHARED]: tour('shared') }, tour('personal'))
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'check')
    assert.equal(r.found?.file, path.join(w.worktree, CHECK))
    assert.deepEqual(r.all.map((t) => t.source), ['check', 'shared', 'personal'])
  } finally { w.cleanup() }
})

test('(b) then the shared tour on the branch (a check file without a tour is no tour)', async () => {
  const w = worktree({ [CHECK]: checkWith(), [SHARED]: tour('shared') }, tour('personal'))
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'shared')
    assert.deepEqual(r.found?.pr, REF)
  } finally { w.cleanup() }
})

test('(c) then the personal tour, outside the worktree (the extension\'s storage), by host, repository and number', async () => {
  const w = worktree({}, tour('personal'))
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'personal')
    assert.equal(r.found?.file, personalTourFile(w))
    assert.ok(!r.found!.file.startsWith(w.worktree), 'never in the worktree')
    assert.ok(personalTourFile(w).endsWith(path.join('github.com', 'octo', 'hello', '7.json')))
    assert.ok(personalTourFile({ ...w, ref: { ...REF, host: 'git.example.com:8443' } }).includes('git.example.com_8443'))
  } finally { w.cleanup() }
})

test('(d) none: nothing found, nothing passed over', async () => {
  const w = worktree({})
  try {
    assert.deepEqual(await findPrTour(w), { all: [], passedOver: [] })
  } finally { w.cleanup() }
})

test('a file there that can\'t be walked is passed over with its kind: a newer format, a broken file with its line', async () => {
  const w = worktree({ [CHECK]: checkWith({ ...tour('newer'), version: 3 }), [SHARED]: {} }, tour('personal'))
  fs.writeFileSync(path.join(w.worktree, SHARED), '{\n  "title": "x",\n  oops\n}')
  try {
    const r = await findPrTour(w)
    assert.equal(r.found?.source, 'personal')
    assert.deepEqual(r.passedOver.map((p) => [p.source, p.kind]), [['check', 'newer'], ['shared', 'broken']])
    assert.match(r.passedOver[0].why, /^format v3 is newer/)
    assert.equal(r.passedOver[1].line, 3)
    assert.equal(r.passedOver[1].why, 'not valid JSON (line 3)')
  } finally { w.cleanup() }
})

test('a tour of another pull request never counts: a shared one of a branch name used again, a personal one copied', async () => {
  const w = worktree({ [SHARED]: { ...tour('old merged PR'), pr: { ...REF, number: 3 } } }, { ...tour('other'), pr: { ...REF, number: 8 } })
  try {
    const r = await findPrTour(w)
    assert.equal(r.found, undefined)
    assert.deepEqual(r.passedOver.map((p) => [p.source, p.kind, p.why]), [
      ['shared', 'other', 'it is the tour of #3 of octo/hello'],
      ['personal', 'other', 'it is the tour of #8 of octo/hello'],
    ])
    const noBranch = await findPrTour({ ...w, branch: undefined })
    assert.deepEqual(noBranch.passedOver.map((p) => p.source), ['personal'], 'without a branch only the personal tour is looked for')
  } finally { w.cleanup() }
})

test('jsonErrorLine: from the message\'s line, or its position', () => {
  assert.equal(jsonErrorLine('{\n\nx', new SyntaxError('Unexpected token x in JSON at position 3')), 3)
  assert.equal(jsonErrorLine('', new SyntaxError('Expected property name (line 7 column 2)')), 7)
  assert.equal(jsonErrorLine('', new SyntaxError('Unexpected end')), undefined)
})

test('the author\'s tour refreshed by you: a copy stands in for it while it is unchanged; your own tour stays', async () => {
  const shared = tour('shared')
  const w = worktree({ [SHARED]: shared }, tour('personal'))
  try {
    writeJson('/', authorCopyFile(w), { ...tour('refreshed copy'), copyOf: tourHash(JSON.parse(fs.readFileSync(path.join(w.worktree, SHARED), 'utf8'))) })
    const r = await findPrTour(w)
    assert.deepEqual(r.all.map((t) => [t.source, t.tour.title, !!t.copy]), [['shared', 'refreshed copy', true], ['personal', 'personal', false]])
    assert.equal(r.all[1].file, personalTourFile(w), 'your own tour is its own file')
    assert.notEqual(authorCopyFile(w), personalTourFile(w))
    // The author shared a newer tour: it wins over the old copy.
    writeJson(w.worktree, SHARED, { ...shared, title: 'shared again' })
    const again = await findPrTour(w)
    assert.deepEqual(again.all.map((t) => t.tour.title), ['shared again', 'personal'])
  } finally { w.cleanup() }
})
