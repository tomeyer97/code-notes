// One tour per pull request (src/check/sharedTour.ts): when the check is about to write its tour and the branch has a
// shared tour of the same code, that tour becomes the check's journey (checked like tour-finish) instead of another.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import type { Check } from '../cli/understanding/types'
import { validateCheck } from '../cli/understanding/validate'
import { adoptTour, sameCode, sharedTourFor, tourFromShared } from '../src/check/sharedTour'
import { checkIn } from './checkFixtures'
import { gitRepo } from './helpers/gitRepo'
import { REF, tourOn } from './helpers/prTours'

const NOW = new Date('2026-12-01T10:00:00.000Z')
/** A check of a small change (its tour: 2-3 steps). */
const small = (over: Partial<Check> = {}): Check => ({ ...checkIn(), branch: 'feat/refunds', head: 'abcdef1', diffStat: { files: 2, added: 6, removed: 1 }, ...over })

test('adopted: the journey without pr or animations, id tour, at the check\'s head; each question after its file\'s first step', () => {
  const t = tourOn(['web/a.ts', 'worker/queue.js', 'api/orders.js'])
  ;(t.steps as Record<string, unknown>[])[0].scene = { actors: [] }
  const r = adoptTour(small(), t, NOW)
  assert.ok(r.ok, !r.ok ? r.why : '')
  const j = r.check.journey as unknown as Record<string, unknown> & { steps: Record<string, unknown>[] }
  assert.deepEqual([j.id, j.commit, j.createdAt, j.pr], ['tour', 'abcdef1', NOW.toISOString(), undefined])
  assert.equal(j.steps[0].scene, undefined)
  // q1, q3 are on api/orders.js (step 3); q2 also reads worker/queue.js (step 2).
  assert.deepEqual(r.check.questions.map((q) => q.step), [3, 2, 3])
  assert.deepEqual(validateCheck(r.check), [])
})

test('not adopted: the wrong length for the change, a question no step shows, a tour that can\'t be walked', () => {
  const long = adoptTour(small(), tourOn(['api/orders.js', 'a.js', 'b.js', 'c.js']), NOW)
  assert.ok(!long.ok && long.why === '4 steps: a tour of this change has 2-3')
  const missing = adoptTour(small(), tourOn(['web/a.ts', 'web/b.ts']), NOW)
  assert.ok(!missing.ok && /no step shows q1's file/.test(missing.why))
  const broken = adoptTour(small(), { ...tourOn(['api/orders.js', 'b.js']), version: 1 }, NOW)
  assert.equal(broken.ok, false)
})

test('the same code: the same head, or only Code Journeys\' own files changed since (the commit that added the tour)', async () => {
  const repo = gitRepo({ files: { 'api/orders.js': 'x\n' } })
  try {
    const a = repo.git('rev-parse', 'HEAD')
    repo.commit('Add a tour of this change', { '.code-notes/tours/feat-refunds.json': '{}' })
    const b = repo.git('rev-parse', 'HEAD')
    repo.commit('code', { 'api/orders.js': 'y\n' })
    const c = repo.git('rev-parse', 'HEAD')
    assert.equal(await sameCode(repo.dir, a, a), true)
    assert.equal(await sameCode(repo.dir, a, b), true)
    assert.equal(await sameCode(repo.dir, a, c), false)
  } finally { fs.rmSync(repo.dir, { recursive: true, force: true }) }
})

test('the writer\'s branch: a shared tour of this head is used instead of writing another; of other code, it is not', async () => {
  const repo = gitRepo({ files: { 'api/orders.js': 'x\n' } })
  try {
    const head = repo.git('rev-parse', 'HEAD')
    const tour = { ...tourOn(['api/orders.js', 'worker/queue.js']), pr: { ...REF, head } }
    repo.write({ '.code-notes/tours/feat-refunds.json': JSON.stringify(tour) })
    const check = small({ head })
    const r = await tourFromShared(repo.dir, check, NOW)
    assert.ok(r?.ok, r && !r.ok ? r.why : 'no shared tour found')
    assert.equal(r.check.journey?.steps.length, 2)
    assert.equal(r.check.journey?.commit, head)
    // Written for other code: not this check's.
    repo.commit('code', { 'api/orders.js': 'y\n' })
    const later = repo.git('rev-parse', 'HEAD')
    assert.equal(await sharedTourFor(repo.dir, 'feat/refunds', later), undefined)
    assert.equal(await tourFromShared(repo.dir, small({ head: later }), NOW), undefined)
    // No shared tour on another branch.
    assert.equal(await sharedTourFor(repo.dir, 'feat/other', head), undefined)
  } finally { fs.rmSync(repo.dir, { recursive: true, force: true }) }
})
