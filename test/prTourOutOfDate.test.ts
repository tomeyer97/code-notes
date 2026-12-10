// Out of date steps of a pull request's tour (src/prs/tour/outOfDate.ts): from the tour's own commit, by line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { outdatedSteps } from '../src/prs/tour/outOfDate'

test('a step is out of date only when the new commits changed its own lines; other files and other lines never', () => {
  const steps = [
    { file: 'server.js', start: 10, end: 20 },
    { file: 'refunds.js', start: 30, end: 40 },
    { file: 'refunds.js', start: 50, end: 55 },
    { file: 'refunds.js', start: 60, end: 62 },
    { file: 'worker.js', start: 1, end: 5 },
  ]
  const hunks = new Map([
    ['refunds.js', [
      { oldStart: 37, oldCount: 1, newStart: 37, newCount: 1 }, // a line of step 2 changed
      { oldStart: 52, oldCount: 0, newStart: 53, newCount: 2 }, // lines added inside step 3
      { oldStart: 62, oldCount: 0, newStart: 65, newCount: 1 }, // added after step 4's last line: not its code
    ]],
    ['other.js', [{ oldStart: 1, oldCount: 3, newStart: 1, newCount: 0 }]],
  ])
  assert.deepEqual(outdatedSteps(hunks, steps), [2, 3])
  assert.deepEqual(outdatedSteps(new Map(), steps), [], 'nothing changed since: none, however often a step is visited')
  assert.deepEqual(outdatedSteps(new Map([['worker.js', [{ oldStart: 1, oldCount: 5, newStart: 0, newCount: 0 }]]]), steps), [5], 'its file deleted')
})
