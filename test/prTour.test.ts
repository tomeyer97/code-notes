// A pull request's tour as a file (src/core/prTour.ts): journey format v2 plus `pr`, read and checked with the journey
// checks and the published schema; where tours are kept; the "behind" wording; who may add one to the pull request.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { behindLine, canShareTour, personalTourPath, readPrRef, readPrTour, sharedTourPath, withPr } from '../src/core/prTour'
import { checkSchema, type SchemaFiles } from '../src/core/format/schemaCheck'
import { HEAD, REF, tourOn } from './helpers/prTours'

const SCHEMAS = path.join(__dirname, '../../src/core/format/schema')
const files: SchemaFiles = Object.fromEntries(fs.readdirSync(SCHEMAS).filter((f) => f.endsWith('.schema.json'))
  .map((f) => [f, JSON.parse(fs.readFileSync(path.join(SCHEMAS, f), 'utf8'))]))
const schemaProblems = (v: unknown) => checkSchema(v, 'journey.schema.json', files).map((p) => `${p.path.join('.')}: ${p.message}`)

test('format: a shared tour is a v2 journey plus pr {host, repo, number, head}; the schema and the reader take it', () => {
  const t = tourOn(['api/orders.js', 'worker/queue.js'])
  assert.deepEqual(schemaProblems(t), [])
  const r = readPrTour(t)
  assert.ok(r.ok)
  assert.deepEqual(r.ok && r.pr, REF)
})

test('format: a bad pr field is refused by both the reader and the schema', () => {
  const bad: [string, unknown][] = [
    ['no pr', undefined],
    ['pr not an object', 'octo/hello#7'],
    ['short sha', { ...REF, head: 'abc1234' }],
    ['number 0', { ...REF, number: 0 }],
    ['number as text', { ...REF, number: '7' }],
    ['repo without owner', { ...REF, repo: 'hello' }],
  ]
  for (const [name, pr] of bad) {
    const t = { ...tourOn(['a.js', 'b.js']), pr }
    assert.equal(readPrTour(t).ok, false, `${name}: the reader takes it`)
    if (pr !== undefined) assert.notDeepEqual(schemaProblems(t), [], `${name}: the schema takes it`)
  }
  assert.equal(typeof readPrRef({ ...REF, extra: 1 }), 'object', 'unknown keys are ignored by the reader')
})

test('format: the journey checks apply: a journey the reader refuses, a step left out, no steps', () => {
  const t = tourOn(['a.js', 'b.js'])
  const v3 = readPrTour({ ...t, version: 3 })
  assert.ok(!v3.ok && /newer/.test(v3.why))
  const leftOut = readPrTour({ ...t, steps: [{ ...(t.steps as object[])[0], file: undefined }, (t.steps as object[])[1]] })
  assert.equal(leftOut.ok, false)
  const none = readPrTour({ ...t, steps: [] })
  assert.ok(!none.ok && /no steps/.test(none.why))
})

test('where tours are: shared on the branch by its slug; personal in the notes folder by host, repository and number', () => {
  assert.equal(sharedTourPath('feat-refunds'), '.code-notes/tours/feat-refunds.json')
  assert.equal(personalTourPath('.code-notes', REF), '.code-notes/pr-tours/github.com/octo/hello/7.json')
  assert.equal(personalTourPath('notes', { ...REF, host: 'git.example.com:8443' }), 'notes/pr-tours/git.example.com_8443/octo/hello/7.json')
})

test('behind: "Written for <short sha> · N commits behind"', () => {
  assert.equal(behindLine(HEAD, 3), 'Written for aaaaaaa · 3 commits behind')
  assert.equal(behindLine('1234567890abcdef', 1), 'Written for 1234567 · 1 commit behind')
})

test('add to the pull request: only its author (any case), only on a branch of this repository', () => {
  assert.equal(canShareTour({ login: 'Octo', author: 'octo', sameRepo: true }), true)
  assert.equal(canShareTour({ login: 'someone', author: 'octo', sameRepo: true }), false, 'a reviewer')
  assert.equal(canShareTour({ login: 'octo', author: 'octo', sameRepo: false }), false, 'a fork')
  assert.equal(canShareTour({ login: undefined, author: 'octo', sameRepo: true }), false, 'not signed in')
  assert.equal(canShareTour({ login: 'octo', author: undefined, sameRepo: true }), false, 'a link without author')
})

test('withPr replaces any pr the tour had', () => {
  const t = withPr(tourOn(['a.js', 'b.js'], { ...REF, number: 1 }), REF)
  assert.deepEqual(t.pr, REF)
})
