// "Add this tour to the pull request" (src/prs/shareTour.ts) against temporary repositories: where the tour goes (the
// check file's journey, else the shared tour), one commit pushed to the head branch, a refused push explained.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import type { Check } from '../cli/understanding/types'
import { pushRefusal, refusalText, SHARE_COMMIT, shareTarget, shareTour } from '../src/prs/shareTour'
import { prRepos, type PrRepos } from './helpers/prRepo'
import { checkIn } from './checkFixtures'
import { REF, tourOn } from './helpers/prTours'

const BRANCH = 'feat/refunds'
const CHECK = 'understanding/feat-refunds.json'
const SHARED = '.code-notes/tours/feat-refunds.json'

/** The pull request's branch upstream (with `files`), and the clone at its head, detached, as its worktree is. */
function onBranch(r: PrRepos, files: Record<string, string> = {}): string {
  r.upstream.git('checkout', '-q', '-b', BRANCH)
  r.upstream.commit('refunds', { 'api/orders.js': 'x\n', ...files })
  const sha = r.upstream.git('rev-parse', 'HEAD')
  r.upstream.git('checkout', '-q', 'main')
  r.inClone('fetch', '-q', 'origin')
  r.inClone('checkout', '-q', '--detach', sha)
  return sha
}

/** A check of feat/refunds with its three questions, a small change (a tour of 2-3 steps). */
const checkFile = (over: Partial<Check> = {}): Check => ({ ...checkIn(), branch: BRANCH, head: 'abcdef1', diffStat: { files: 1, added: 5, removed: 0 }, ...over })
const fits = () => tourOn(['api/orders.js', 'worker/queue.js'])

test('the commit target: the check file\'s journey when the branch has a check file without a tour', () => {
  const r = prRepos()
  try {
    onBranch(r, { [CHECK]: JSON.stringify(checkFile()) })
    const t = shareTarget(r.clone, BRANCH, fits(), REF, new Date())
    assert.deepEqual([t.kind, t.file], ['check', CHECK])
  } finally { r.cleanup() }
})

test('the commit target: the shared tour when the check file has a tour, when there is none, or when the tour doesn\'t fit it', () => {
  const r = prRepos()
  try {
    onBranch(r)
    assert.deepEqual([shareTarget(r.clone, BRANCH, fits(), REF, new Date()).kind], ['shared'], 'no check file')
    fs.mkdirSync(path.join(r.clone, 'understanding'))
    const withTour = { ...checkFile(), journey: tourOn(['api/orders.js', 'worker/queue.js'], null) }
    fs.writeFileSync(path.join(r.clone, CHECK), JSON.stringify(withTour))
    assert.deepEqual([shareTarget(r.clone, BRANCH, fits(), REF, new Date()).file], [SHARED], 'the check has its tour')
    fs.writeFileSync(path.join(r.clone, CHECK), JSON.stringify(checkFile()))
    const tooLong = tourOn(['api/orders.js', 'worker/queue.js', 'a.js', 'b.js', 'c.js'])
    assert.equal(shareTarget(r.clone, BRANCH, tooLong, REF, new Date()).kind, 'shared', 'too long for this check')
  } finally { r.cleanup() }
})

test('shared: one commit "Add a tour of this change" pushed to the head branch, the tour with its pr', async () => {
  const r = prRepos()
  try {
    const head = onBranch(r)
    const res = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date() })
    assert.ok(res.ok, JSON.stringify(res))
    assert.deepEqual([res.target, res.file], ['shared', SHARED])
    assert.equal(r.upstream.git('rev-parse', BRANCH), res.commit, 'pushed')
    assert.equal(r.upstream.git('log', '-1', '--format=%s', BRANCH), SHARE_COMMIT)
    assert.equal(r.upstream.git('rev-parse', `${BRANCH}~1`), head, 'one commit on the head')
    assert.equal(r.upstream.git('diff', '--name-only', head, BRANCH), SHARED, 'only the tour')
    const shared = JSON.parse(r.upstream.git('show', `${BRANCH}:${SHARED}`))
    assert.deepEqual(shared.pr, { ...REF, head })
  } finally { r.cleanup() }
})

test('check: the tour goes into the check file\'s journey, each question after the step that shows its file', async () => {
  const r = prRepos()
  try {
    const head = onBranch(r, { [CHECK]: JSON.stringify(checkFile()) })
    // Something the person staged in the worktree stays out of the commit.
    fs.writeFileSync(path.join(r.clone, 'other.js'), 'mine\n')
    r.inClone('add', 'other.js')
    const res = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date() })
    assert.ok(res.ok && res.target === 'check', JSON.stringify(res))
    assert.equal(r.upstream.git('diff', '--name-only', head, BRANCH), CHECK)
    const check = JSON.parse(r.upstream.git('show', `${BRANCH}:${CHECK}`)) as Check
    assert.equal(check.journey?.steps.length, 2)
    assert.equal((check.journey as Record<string, unknown>).pr, undefined)
    assert.deepEqual(check.questions.map((q) => q.step), [1, 1, 1])
  } finally { r.cleanup() }
})

test('a refused push is explained and nothing is forced: the branch moved on upstream', async () => {
  const r = prRepos()
  try {
    const head = onBranch(r)
    r.upstream.git('checkout', '-q', BRANCH)
    r.upstream.commit('more', { 'more.js': 'm\n' })
    const theirs = r.upstream.git('rev-parse', 'HEAD')
    r.upstream.git('checkout', '-q', 'main')
    const res = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date() })
    assert.ok(!res.ok && res.step === 'push' && res.refusal === 'behind', JSON.stringify(res))
    assert.equal(r.upstream.git('rev-parse', BRANCH), theirs, 'their commit kept')
  } finally { r.cleanup() }
})

test('push refusals in words', () => {
  assert.equal(pushRefusal(' ! [rejected]        HEAD -> feat (non-fast-forward)'), 'behind')
  assert.equal(pushRefusal(' ! [rejected]        HEAD -> feat (fetch first)'), 'behind')
  assert.equal(pushRefusal('remote: Permission to octo/hello.git denied to someone.\nfatal: unable to access'), 'denied')
  assert.equal(pushRefusal('remote: error: GH006: Protected branch update failed'), 'denied')
  assert.equal(pushRefusal('fatal: could not read Username for \'https://github.com\': terminal prompts disabled'), 'denied')
  assert.equal(pushRefusal('fatal: unable to access: Could not resolve host'), 'other')
  assert.match(refusalText('behind', BRANCH), /^feat\/refunds has commits this worktree hasn't/)
  assert.match(refusalText('denied', BRANCH), /^You can't push to feat\/refunds/)
})
