// steps.show's params (src/core/bridge/requests.ts readStepsShow, src/core/bridge/stepsShow.ts): the limits, the steps
// checked against their files (left out with a problem when they can't be shown), the journey they are wrapped in (a
// box per file) and the marks counted.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_BRIDGE_STEPS, MAX_TOUR_TITLE, readStepsShow, StepsShow, StepsShowContext } from '../src/core/bridge/requests'
import { namedFiles, startStep, StepFile } from '../src/core/bridge/stepsShow'
import { readJourney } from '../src/core/format/journeyModel'

/** src/cart.ts: 20 lines, `Math.floor(total)` on line 12; src/money.ts: 40 lines. */
const cart = Array.from({ length: 20 }, (_, i) => (i === 11 ? '  return Math.floor(total)' : `  line ${i + 1}`))
const money = Array.from({ length: 40 }, (_, i) => `const m${i + 1} = ${i}`)
const FILES: Record<string, StepFile> = {
  'src/cart.ts': { path: 'src/cart.ts', lines: cart },
  '/home/sam/shop/src/cart.ts': { path: 'src/cart.ts', lines: cart },
  'src/money.ts': { path: 'src/money.ts', lines: money },
  '/elsewhere/x.ts': { problem: 'outside' },
}
const ctx: StepsShowContext = {
  controller: 'Desk',
  file: (name) => FILES[name] ?? { problem: 'missing' },
  capture: (lines, r) => ({ captured: lines.slice(r.start - 1, r.end).length }),
}
const step = (o: Record<string, unknown> = {}) => ({ title: 'The cart sums cents', file: 'src/cart.ts', range: { start: 9, end: 20 }, lead: 'Summed in cents.', ...o })
const show = (params: unknown): StepsShow => {
  const r = readStepsShow(params, ctx)
  if (!r.ok) throw new Error(r.error)
  return r.value
}
const why = (params: unknown) => { const r = readStepsShow(params, ctx); return r.ok ? 'ok' : r.error }
const steps = (s: StepsShow) => (s.journey.steps as Record<string, unknown>[])

test('the limits: 1 to 12 steps; more, none or no list is refused', () => {
  assert.equal(why(undefined), 'steps: a list of 1 to 12 steps is needed')
  assert.equal(why({}), 'steps: a list of 1 to 12 steps is needed')
  assert.equal(why({ steps: [] }), 'steps: a list of 1 to 12 steps is needed')
  assert.equal(why({ steps: 'src/cart.ts' }), 'steps: a list of 1 to 12 steps is needed')
  assert.equal(why({ steps: Array.from({ length: MAX_BRIDGE_STEPS }, () => step()) }), 'ok')
  assert.equal(why({ steps: Array.from({ length: MAX_BRIDGE_STEPS + 1 }, () => step()) }), 'steps: at most 12 (got 13)')
  assert.equal(why({ steps: [step()], folder: 3 }), 'folder: a workspace folder path or URI')
})

test('the title: the one sent, cut to 50 characters; none: "From <controller>"', () => {
  assert.equal(show({ steps: [step()] }).journey.title, 'From Desk')
  assert.equal(show({ steps: [step()], title: '  ' }).journey.title, 'From Desk')
  assert.equal(show({ steps: [step()], title: 'Why the total rounds down' }).journey.title, 'Why the total rounds down')
  const long = show({ steps: [step()], title: 'x'.repeat(80) }).journey.title as string
  assert.equal(long.length, MAX_TOUR_TITLE)
  assert.ok(long.endsWith('…'))
})

test('bad steps are left out, each named in problems; the rest are shown', () => {
  const s = show({ steps: [
    step({ id: 'a' }),
    'nope',
    step({ file: '' }),
    step({ range: { start: 5, end: 2 } }),
    step({ lead: ' ' }),
    step({ file: 'src/gone.ts' }),
    step({ file: '/elsewhere/x.ts' }),
    step({ range: { start: 15, end: 25 } }),
    step({ id: 'b', file: 'src/money.ts', range: { start: 3 } }),
  ] })
  assert.deepEqual(steps(s).map((x) => x.id), ['a', 'b'])
  assert.deepEqual(s.problems, [
    'step 2: not an object; left out',
    'step 3 (): file: a path is needed; left out',
    'step 4 (src/cart.ts): range: {start, end} lines (1-based, end at or after start) are needed; left out',
    'step 5 (src/cart.ts): lead: text is needed; left out',
    'step 6 (src/gone.ts): file not found; left out',
    'step 7 (/elsewhere/x.ts): file outside the open folders; left out',
    'step 8 (src/cart.ts): lines 15-25 go past the end of the file (20 lines); left out',
  ])
  assert.deepEqual(steps(s)[1].range, { start: 3, end: 3 }, 'end defaults to start')
})

test('a missing file: that step is left out; when no step is left, the request fails with the reasons', () => {
  assert.deepEqual(show({ steps: [step({ file: 'src/gone.ts' }), step()] }).problems, ['step 1 (src/gone.ts): file not found; left out'])
  assert.equal(why({ steps: [step({ file: 'src/gone.ts' })] }), 'no step can be shown: step 1 (src/gone.ts): file not found; left out')
})

test('the journey: format v2, a module box per file (its basename), each step in its file\'s box, files folder-relative', () => {
  const s = show({ steps: [
    step({ file: '/home/sam/shop/src/cart.ts', links: [{ phrase: 'in cents', file: 'src/money.ts', start: 3, end: 5 }] }),
    step({ file: 'src/money.ts', range: { start: 30, end: 41 - 1 } }),
    step({ range: { start: 1, end: 2 }, anchor: { v: 3, head: 'x' } }),
  ] })
  assert.deepEqual(s.journey.nodes, [
    { id: 'file-1', kind: 'module', label: 'cart.ts', summary: '', path: 'src/cart.ts' },
    { id: 'file-2', kind: 'module', label: 'money.ts', summary: '', path: 'src/money.ts' },
  ])
  assert.deepEqual(steps(s).map((x) => [x.node, x.file]), [['file-1', 'src/cart.ts'], ['file-2', 'src/money.ts'], ['file-1', 'src/cart.ts']])
  assert.deepEqual(steps(s)[0].anchor, { captured: 12 }, 'no anchor: one taken from the code at its lines')
  assert.deepEqual(steps(s)[2].anchor, { v: 3, head: 'x' }, 'an anchor sent is kept')
  const read = readJourney(s.journey, 'bridge')
  assert.ok(read.ok)
  assert.deepEqual(read.value.stepsLeftOut, [])
  assert.deepEqual(read.value.journey.steps.map((x) => x.lead), ['Summed in cents.', 'Summed in cents.', 'Summed in cents.'])
  assert.equal(read.value.journey.steps[0].links?.[0].phrase, 'in cents')
  assert.equal(read.value.journey.commit, undefined, 'no commit: git has nothing to follow')
})

test('the marks: lit when their match is near their lines, missed (and said) otherwise, counted per tour step', () => {
  const s = show({ steps: [
    step({ file: 'src/gone.ts' }),
    step({ marks: [{ lines: [12, 12], match: 'Math.floor(total)' }, { lines: [3, 3], match: 'nowhere' }, { lines: [0, 1] }] }),
    step({ marks: [{ lines: [12, 12] }, { lines: [9, 9], match: 'Math.floor', file: 'src/money.ts' }] }),
  ] })
  assert.deepEqual(s.marks, [{ step: 1, lit: 1, missed: 2 }, { step: 2, lit: 1, missed: 1 }])
  assert.deepEqual(s.problems.slice(1).map((p) => p.replace(/:.*?: /, ': … ')), [
    'step 2: … lines must be [first, last] (1-based, first <= last), got [0,1]; ignored',
    'step 2: … "nowhere" isn\'t in line 3 of src/cart.ts, nor within 20 lines: nothing is lit',
    'step 3: … "Math.floor" isn\'t in line 9 of src/money.ts, nor within 20 lines: nothing is lit',
  ])
})

test('start: the step sent as start; left out, the next one kept; past the end, the last; bad, the first (said)', () => {
  const three = [step(), step({ file: 'src/gone.ts' }), step()]
  assert.equal(show({ steps: three }).start, 1)
  assert.equal(show({ steps: three, start: 3 }).start, 2, 'step 2 was left out: the third sent is the second shown')
  assert.equal(show({ steps: three, start: 2 }).start, 2)
  assert.equal(show({ steps: three, start: 9 }).start, 2)
  const bad = show({ steps: three, start: 'two' })
  assert.equal(bad.start, 1)
  assert.ok(bad.problems.includes('start: not a step number (1-based); the tour opens on its first step'))
  assert.equal(startStep(1, [2, 4]), 1)
})

test('namedFiles: every file the steps name, once', () => {
  assert.deepEqual(namedFiles([
    step({ marks: [{ lines: [1, 1], file: 'src/money.ts' }], links: [{ file: 'src/money.ts' }], values: [{ file: 'src/v.ts' }] }),
    step(), 'x', { file: 3 },
  ]), ['src/cart.ts', 'src/money.ts', 'src/v.ts'])
})
