// A pull request's tour as a file (src/core/prTour.ts), its byline (tourByline.ts) and credit (tourCredit.ts): journey
// format v2 plus `pr`, read and checked with the journey checks and the published schema; where tours are kept; the
// "behind" wording; whose a tour is and who may add one to the pull request.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { personalTourPath, readPrRef, readPrTour, sharedTourPath, withPr } from '../src/core/prTour'
import { writeEstimate } from '../src/core/prTourPrompt'
import { agentOf, behindText, tourByline } from '../src/core/tourByline'
import { canShareTour, loginOf, sameLogin, sharedByOf, sharerName, tourBy, tourCredit, toursOf } from '../src/core/tourCredit'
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

test('behind, one wording for the panel and the PR comment: N commits, before a force-push, or "earlier"', () => {
  assert.equal(behindText({ count: 3, rewritten: false }), '3 commits behind')
  assert.equal(behindText({ count: 1, rewritten: false }), '1 commit behind')
  assert.equal(behindText({ count: 0, rewritten: true }), 'written before a force-push')
  assert.equal(behindText({ count: 0, rewritten: false, unknown: true }), 'written for an earlier commit')
  assert.equal(behindText({ count: 0, rewritten: false }), '', 'current: nothing to say')
})

test('byline: plain words, never a model code name; personal "Written with Claude for <sha>", shared "Tour by <who>"', () => {
  assert.equal(agentOf('claude-sonnet-4-5'), 'Claude')
  assert.equal(agentOf('sonnet'), 'Claude')
  assert.equal(agentOf('Placeholder'), '')
  assert.equal(agentOf('gpt-5'), 'gpt-5')
  assert.equal(tourByline({ source: 'personal', model: 'sonnet', head: HEAD }), 'Written with Claude for aaaaaaa')
  assert.equal(tourByline({ source: 'personal', head: HEAD, behind: { count: 2, rewritten: false } }), 'Written for aaaaaaa · 2 commits behind')
  assert.equal(tourByline({ source: 'shared', by: 'Ann', model: 'opus', head: HEAD, behind: { count: 0, rewritten: true } }),
    'Tour by Ann · written with Claude · for aaaaaaa · written before a force-push')
  assert.equal(tourByline({ source: 'check' }), 'Tour')
  assert.equal(tourByline({ source: 'copy', by: 'Ann', head: HEAD, behind: { count: 1, rewritten: false } }),
    'Refreshed from Ann\'s tour · for aaaaaaa · 1 commit behind', 'a refreshed copy is the person\'s: never "Tour by"')
  assert.equal(tourByline({ source: 'copy' }), 'Refreshed from the author\'s tour')
})

test('credit: who shared it, else the author\'s GitHub name, else their login; one line, never an @-mention', async () => {
  const asked: string[] = []
  const names: Record<string, string> = { ann: 'Ann Lee', bob: ' Bob\n Martins ' }
  const nameOf = async (login: string) => { asked.push(login); return names[login] }
  assert.equal(await tourCredit({ sharedBy: 'Bob Martins' }, 'ann', nameOf), 'Bob Martins')
  assert.deepEqual(asked, [], 'who shared it wins: the author\'s name is never asked for')
  assert.equal(await tourCredit({}, 'bob', nameOf), 'Bob Martins')
  assert.equal(await tourCredit({}, '@carl', nameOf), 'carl', 'no GitHub name: the login')
  assert.equal(await tourCredit({ sharedBy: '  ' }, 'carl', nameOf), 'carl', 'a blank sharedBy is no credit')
  assert.equal(await tourCredit({}, undefined, nameOf), undefined)
  assert.equal(tourBy('Bob Martins'), 'Tour by Bob Martins')
  assert.equal(tourBy(undefined), 'Tour')
  assert.equal(toursOf('Bob Martins'), 'Bob Martins\'s tour')
})

test('who shares: the signed-in login (the author\'s first, any case), by its GitHub name; not signed in, the git name', async () => {
  assert.equal(sameLogin('Octo', 'octo'), true)
  assert.equal(sameLogin(undefined, undefined), false)
  assert.equal(loginOf(['someone', 'Octo'], 'octo'), 'Octo')
  assert.equal(loginOf(['someone'], 'octo'), 'someone')
  assert.equal(loginOf([], 'octo'), undefined)
  const git = async () => 'Git Name'
  assert.equal(await sharerName('octo', async () => 'Octo Cat', git), 'Octo Cat')
  assert.equal(await sharerName('octo', async () => undefined, git), 'octo')
  assert.equal(await sharerName(undefined, async () => 'x', git), 'Git Name')
})

test('the write estimate follows the tour\'s size', () => {
  assert.equal(writeEstimate(3), 'about 2 min')
  assert.equal(writeEstimate(10), 'about 3 min')
})

test('add to the pull request: only its author (any case), only on a branch of this repository', () => {
  assert.equal(canShareTour({ login: 'Octo', author: 'octo', sameRepo: true }), true)
  assert.equal(canShareTour({ login: 'someone', author: 'octo', sameRepo: true }), false, 'a reviewer')
  assert.equal(canShareTour({ login: 'octo', author: 'octo', sameRepo: false }), false, 'a fork')
  assert.equal(canShareTour({ login: undefined, author: 'octo', sameRepo: true }), false, 'not signed in, no commit of theirs')
  assert.equal(canShareTour({ login: undefined, author: 'octo', sameRepo: true, committedHere: true }), true, 'not signed in, but their git identity wrote a commit of it: the push decides')
  assert.equal(canShareTour({ login: 'someone', author: 'octo', sameRepo: true, committedHere: true }), false, 'signed in as someone else: a reviewer')
  assert.equal(canShareTour({ login: 'octo', author: undefined, sameRepo: true }), false, 'a link without author')
})

test('withPr replaces any pr the tour had', () => {
  const t = withPr(tourOn(['a.js', 'b.js'], { ...REF, number: 1 }), REF)
  assert.deepEqual(t.pr, REF)
})

test('sharedBy: read from the tour\'s pr, kept when the pr is set again', () => {
  const ref = { host: 'github.com', repo: 'octo/hello', number: 7, head: 'a'.repeat(40) }
  assert.equal(sharedByOf({ pr: { ...ref, sharedBy: ' ann ' } }), 'ann')
  assert.equal(sharedByOf({ pr: { sharedBy: '  Bob\n Martins ' } }), 'Bob Martins', 'on one line')
  assert.equal(sharedByOf({ pr: { sharedBy: '@bob' } }), 'bob', 'named, never mentioned')
  for (const bad of [undefined, '', '  ', '@', 42, { name: 'x' }]) assert.equal(sharedByOf({ pr: { sharedBy: bad } }), undefined)
  assert.equal(sharedByOf({ pr: ref }), undefined)
  assert.deepEqual(withPr({ pr: { ...ref, sharedBy: 'ann' } }, { ...ref, head: 'b'.repeat(40) }).pr, { ...ref, head: 'b'.repeat(40), sharedBy: 'ann' })
  assert.deepEqual(withPr({ pr: { ...ref, sharedBy: 'ann' } }, ref, ' Bob\n Martins ').pr, { ...ref, sharedBy: 'Bob Martins' }, 'who shares it now wins, cleaned')
})
