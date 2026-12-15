// The PR tour CLI's journeys (cli/pr-tour/journeys.ts): which of the base branch's journeys walk the changed lines,
// ranked by the changed lines their steps cover, each at its step covering the most.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { FileChange } from '../cli/pr-tour/changes'
import { MIN_LINES, MIN_SHARE, rankJourneys, type JourneySteps } from '../cli/pr-tour/journeys'

/** A journey titled `title` whose steps are at `places` ([file, start, end]). */
const journey = (title: string, places: [string, number, number][]): JourneySteps =>
  ({ title, steps: places.map(([file, start, end]) => ({ file, start, end })) })
/** A changed file: base line → changed lines there. */
const change = (file: string, weights: [number, number][]): FileChange => ({ file, spans: [], weights: new Map(weights) })
const pick = (title: string, step: number, file: string, start: number, end: number) => ({ title, step, file, range: { start, end } })
const titles = (picks: { title: string }[]) => picks.map((p) => p.title)

test('rankJourneys: by changed lines covered (weighted), at the step covering most; at most 3', () => {
  const changes = [change('a.js', [[10, 1], [50, 6]]), change('b.js', [[5, 3]])]
  const journeys = [
    journey('near-miss', [['a.js', 11, 20]]),
    journey('one', [['b.js', 1, 9]]),
    journey('both', [['x.js', 1, 2], ['a.js', 8, 12], ['a.js', 49, 60]]),
    journey('b-heavy', [['b.js', 4, 6], ['b.js', 30, 31]]),
    journey('fourth', [['a.js', 10, 10]]),
  ]
  assert.deepEqual(rankJourneys(journeys, changes), [pick('both', 3, 'a.js', 49, 60), pick('one', 1, 'b.js', 1, 9), pick('b-heavy', 1, 'b.js', 4, 6)])
  assert.deepEqual(titles(rankJourneys(journeys, changes, undefined, 5)), ['both', 'one', 'b-heavy'], 'fourth covers 1 of 10: under the bar')
  assert.deepEqual(rankJourneys(journeys, []), [])
})

test('rankJourneys: a journey on a few incidental lines of a bigger change is not named (MIN_SHARE, MIN_LINES)', () => {
  assert.equal(MIN_SHARE, 0.2)
  assert.equal(MIN_LINES, 50)
  // 45 changed lines (server.js 27, worker.js 16, secret.yaml 2): the Helm journey covers 2 (4%), under 20%.
  const changes = [change('server.js', [[10, 27]]), change('worker.js', [[59, 16]]), change('secret.yaml', [[3, 2]])]
  const journeys = [journey('helm', [['secret.yaml', 1, 9]]), journey('email', [['worker.js', 50, 70]]), journey('routing', [['server.js', 1, 20]])]
  assert.deepEqual(titles(rankJourneys(journeys, changes)), ['routing', 'email'])
  // 20%: exactly enough.
  assert.deepEqual(titles(rankJourneys([journey('j', [['s.js', 1, 2]])], [change('s.js', [[1, 1], [9, 9]])])), [])
  assert.deepEqual(titles(rankJourneys([journey('j', [['s.js', 1, 1]])], [change('s.js', [[1, 2], [9, 8]])])), ['j'])
  // A big change: 50 lines are always enough, even under 20%.
  const big = [change('s.js', [[1, 50], [100, 950]])]
  assert.deepEqual(titles(rankJourneys([journey('j', [['s.js', 1, 1]]), journey('k', [['s.js', 2, 99]])], big)), ['j'])
})

test('rankJourneys: new files count in the whole; a route inserted beside the one a journey walks is not that journey', () => {
  // A refunds PR: 9 lines inserted after the order route (server.js:151), refunds.js (71 lines) and a test are new.
  const changes = [change('server.js', [[151, 9]])]
  const journeys = [journey('Checkout form', [['server.js', 148, 155]])]
  assert.deepEqual(titles(rankJourneys(journeys, changes)), ['Checkout form'], 'base files alone: the insertion is all of it')
  assert.deepEqual(titles(rankJourneys(journeys, changes, 9 + 71 + 85)), [], 'the whole pull request: 9 of 165 lines, under the bar')
})
