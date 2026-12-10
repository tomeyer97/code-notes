// Whose a pull request's tour is (src/prs/tour/ownTour.ts): the person's own, or the author's (check file, shared, or
// the person's copy), and the word a worktree's record keeps for the tour shown last.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasOwn, isOwn, isRecorded, recordedTour } from '../src/prs/tour/ownTour'

test('only a personal tour is the person\'s own', () => {
  assert.equal(isOwn({ source: 'personal' }), true)
  assert.equal(isOwn({ source: 'shared' }), false)
  assert.equal(isOwn({ source: 'check' }), false)
  assert.equal(hasOwn([{ source: 'check' }, { source: 'personal' }]), true)
  assert.equal(hasOwn([{ source: 'check' }, { source: 'shared' }]), false)
  assert.equal(hasOwn([]), false)
})

test('the record\'s word, both ways', () => {
  assert.equal(recordedTour({ source: 'personal' }), 'personal')
  assert.equal(recordedTour({ source: 'shared' }), 'author')
  assert.equal(recordedTour({ source: 'check' }), 'author')
  assert.equal(isRecorded({ source: 'check' }, 'author'), true)
  assert.equal(isRecorded({ source: 'shared' }, 'personal'), false)
  assert.equal(isRecorded({ source: 'personal' }, 'personal'), true)
})
