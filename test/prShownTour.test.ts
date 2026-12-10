// The tour shown in a pull request's window (src/prs/tour/shownTour.ts, tourBar.ts tourLine, outOfDate.ts): one value
// whose every change redraws the panel and the sidebar together, and one definition of "out of date" for the card,
// the status item and the line's Refresh.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { LoadedJourney, StepAt } from '../src/journeys/steps'
import { staleSteps } from '../src/journeys/steps'
import { outOfDateOf } from '../src/prs/tour/outOfDate'
import { ShownTour } from '../src/prs/tour/shownTour'
import { tourLine, type TourStanding } from '../src/prs/tour/tourBar'
import type { FoundTour, LookupResult } from '../src/prs/tour/tourLookup'
import { changeTitle, gapTitle, isRangeTitle, rangeFileTitle, rangeTitle } from '../src/prs/tour/diffTitles'

const own: FoundTour = { source: 'personal', file: '/s/pr-7.json', tour: {} }
const tours: LookupResult = { all: [own], passedOver: [] }
const at = (stale: boolean): StepAt => ({ start: 1, end: 2, stale })
const steps = [{ file: 'a.js', start: 1, end: 5 }, { file: 'b.js', start: 10, end: 12 }]
const journey = (outOfDate: number[] | undefined, lost: boolean[]) =>
  ({ key: 'pr-7', at: lost.map(at), pr: { source: 'personal', ...(outOfDate ? { outOfDate } : {}) } }) as unknown as LoadedJourney
const atHead: TourStanding = { by: 'Your tour', behindText: '', short: '' }
const behind: TourStanding = { by: 'Your tour', behind: { count: 2, rewritten: false }, behindText: '2 commits behind', short: 'behind' }
const rewritten: TourStanding = { by: 'Your tour', behind: { count: 0, rewritten: true }, behindText: 'written before a force-push', short: 'force-pushed' }

test('every change of the line redraws the panel and the sidebar: the steps on the change and what the tour leaves out too', () => {
  let drawn = 0
  const s = new ShownTour(() => { drawn++ })
  s.patch({ changed: [1] })
  assert.equal(drawn, 0, 'nothing shown: nothing to change')
  s.show(own, journey(undefined, [false, false]), { by: 'Your tour' })
  assert.equal(drawn, 1)
  s.patch({ changed: [2] })
  s.notCovered('Not in the tour: a.js line 3', { from: 'abc', gaps: [{ file: 'a.js', line: 3 }] })
  s.patch({ addSteps: { estimate: 'about 1 min', adding: true } })
  s.patch({ share: 'offer' })
  assert.equal(drawn, 5, 'one redraw per change, whichever path it came by')
  assert.deepEqual(s.bar, { by: 'Your tour', changed: [2], notCovered: 'Not in the tour: a.js line 3', addSteps: { estimate: 'about 1 min', adding: true }, share: 'offer' })
  assert.deepEqual(s.gaps?.from, 'abc')
})

test('out of date, one definition: at the head the steps whose code is lost count, and Refresh is offered for them', () => {
  const outOfDate = outOfDateOf(undefined, steps)
  assert.equal(outOfDate, undefined, 'no commits since the tour: not known from git')
  const lj = journey(outOfDate, [false, true])
  assert.deepEqual(staleSteps(lj), [2], 'the card counts the lost step')
  assert.equal(tourLine(own, atHead, lj, tours).refresh, true, 'and the line offers Refresh for it')
  assert.equal(tourLine(own, atHead, journey(undefined, [false, false]), tours).refresh, false, 'nothing lost: no Refresh')
})

test('out of date, one definition: behind by new commits, the steps they change (Add steps, not Refresh)', () => {
  const outOfDate = outOfDateOf(new Map([['b.js', [{ oldStart: 11, oldCount: 1, newStart: 11, newCount: 2 }]]]), steps)
  assert.deepEqual(outOfDate, [2])
  const lj = journey(outOfDate, [true, false])
  assert.deepEqual(staleSteps(lj), [2], 'what the commits changed, not what the locator lost (the walk follows that)')
  const line = tourLine(own, behind, lj, tours)
  assert.equal(line.refresh, false)
  assert.ok(line.addSteps && line.missed)
  assert.equal(tourLine(own, rewritten, lj, tours).refresh, true, 'a rewritten commit: Refresh')
})

test('diff tab titles: a range\'s tabs are told by their titles, a changed file\'s is not', () => {
  const range = rangeTitle(7, 'since the tour', 'a1b2c3d4e5', 'f6a7b8c9d0')
  assert.equal(range, '#7: since the tour (a1b2c3d..f6a7b8c)')
  for (const t of [range, rangeFileTitle('src/refund.js', rangeTitle(7, 'not in the tour', 'a1b2c3d', 'e4f5a6b')), gapTitle('src/refund.js', 7)]) {
    assert.ok(isRangeTitle(t), t)
  }
  assert.equal(isRangeTitle(changeTitle('src/refund.js', 7)), false)
  assert.equal(isRangeTitle('refund.js'), false)
})
