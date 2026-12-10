// "Add this tour to the pull request" (src/prs/share/shareTour.ts) against temporary repositories: where the tour goes
// (the check file's journey, else the shared tour), one commit pushed to the head branch, a refused push read
// (src/prs/share/pushRefusal.ts) and explained, and what the flow says (src/prs/share/shareTexts.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import type { Check } from '../cli/understanding/types'
import { pushRefusal } from '../src/prs/share/pushRefusal'
import { planText, refusalText, shareFailureText, sharedText, shareQuestion } from '../src/prs/share/shareTexts'
import { GENERATED_TOURS, withGeneratedTours } from '../src/core/prTour'
import { SHARE_COMMIT, shareTarget, shareTour, type ShareFailure } from '../src/prs/share/shareTour'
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
    const res = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date(), sharedBy: 'ann' })
    assert.ok(res.ok, JSON.stringify(res))
    assert.deepEqual([res.target, res.file], ['shared', SHARED])
    assert.equal(r.upstream.git('rev-parse', BRANCH), res.commit, 'pushed')
    assert.equal(r.upstream.git('log', '-1', '--format=%s', BRANCH), SHARE_COMMIT)
    assert.equal(r.upstream.git('rev-parse', `${BRANCH}~1`), head, 'one commit on the head')
    assert.equal(r.upstream.git('diff', '--name-only', head, BRANCH), SHARED, 'only the tour (the .gitattributes line is the setup command\'s)')
    assert.equal(res.where, 'worktree')
    const shared = JSON.parse(r.upstream.git('show', `${BRANCH}:${SHARED}`))
    assert.deepEqual(shared.pr, { ...REF, head, sharedBy: 'ann' }, 'the credit is in the tour, whoever commits the file later')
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
  assert.equal(shareFailureText({ ok: false, step: 'commit', detail: 'error: one\nerror: two' }, 'feat'), 'Couldn\'t commit the tour: error: one')
  assert.equal(shareFailureText({ ok: false, step: 'commit', detail: 'Command failed: git commit -q -m x --only -- t.json' }, 'feat'), 'Couldn\'t commit the tour: see the Code Journeys log.', 'never node\'s raw words')
  assert.equal(shareFailureText({ ok: false, step: 'commit', detail: 'Command failed: git commit\nnothing to commit', nothing: true }, 'feat'), 'feat has this tour already.')
  assert.equal(shareFailureText({ ok: false, step: 'push', refusal: 'behind', detail: '' }, 'feat'), refusalText('behind', 'feat'))
  assert.match(refusalText('behind', BRANCH), /^feat\/refunds has commits this worktree hasn't/)
  assert.match(refusalText('denied', BRANCH), /^You can't push to feat\/refunds/)
})

test('confirmed first, with what it does; no: nothing is written or committed', async () => {
  const r = prRepos()
  try {
    const head = onBranch(r)
    const plans: unknown[] = []
    const res = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date(), confirm: async (p) => { plans.push(p); return undefined } })
    assert.deepEqual(res, { ok: false, step: 'cancelled' })
    assert.equal(plans.length, 1)
    const p = plans[0] as { added: number; collapsed: boolean; branch: string }
    assert.deepEqual([p.collapsed, p.branch], [false, BRANCH], 'not collapsed: the repository has no .gitattributes line')
    assert.ok(p.added > 10, 'the tour\'s lines')
    assert.equal(r.inClone('status', '--porcelain'), '', 'nothing written')
    assert.equal(r.inClone('rev-parse', 'HEAD'), head)
    const first = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date(), confirm: async () => 'refresh' })
    assert.deepEqual(first, { ok: false, step: 'refresh' }, 'Refresh First: the answer comes back, nothing written')
    assert.equal(r.inClone('status', '--porcelain'), '')
    assert.equal(planText({ added: 559, collapsed: true, branch: 'feat/x' }), 'Adds 1 commit (+559 lines, collapsed on GitHub) to feat/x; CI runs again.')
  } finally { r.cleanup() }
})

test('.gitattributes: the generated line added once, after what the repository has', () => {
  assert.equal(withGeneratedTours(''), `${GENERATED_TOURS}\n`)
  assert.equal(withGeneratedTours('*.png binary'), `*.png binary\n${GENERATED_TOURS}\n`)
  assert.equal(withGeneratedTours(`${GENERATED_TOURS}\n`), undefined)
})

test('the author\'s own clone has the branch at the pull request\'s head: the commit is made there (their next push is not refused)', async () => {
  const r = prRepos()
  try {
    const head = onBranch(r)
    r.inClone('checkout', '-q', '-B', BRANCH, head)
    const wt = `${r.clone}.worktrees/hello-pr-7`
    r.inClone('worktree', 'add', '-q', '--detach', wt, head)
    const res = await shareTour({ wt, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date() })
    assert.ok(res.ok && res.where === 'clone', JSON.stringify(res))
    assert.equal(r.inClone('rev-parse', 'HEAD'), r.upstream.git('rev-parse', BRANCH), 'the clone\'s branch is the pushed one')
    assert.equal(sharedText(7, BRANCH, 'clone'), 'Tour added to #7 as one commit on feat/refunds (in your clone).')
    assert.equal(sharedText(7, BRANCH, 'worktree'), 'Tour added to #7 as one commit on feat/refunds: pull before you push again.')
  } finally { r.cleanup() }
})

test('the plan says "collapsed on GitHub" only when the repository marks shared tours generated', async () => {
  const r = prRepos()
  try {
    const head = onBranch(r, { '.gitattributes': `${GENERATED_TOURS}\n` })
    const plans: { collapsed: boolean }[] = []
    await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date(), confirm: async (p) => { plans.push(p); return undefined } })
    assert.equal(plans[0]?.collapsed, true)
  } finally { r.cleanup() }
})

test('the question: what the commit does; a tour behind its head says so first and offers Refresh First', () => {
  const plan = { added: 1, collapsed: false, branch: 'feat/x' }
  assert.deepEqual(shareQuestion(7, plan), { message: 'Add this tour to pull request #7?', detail: 'Adds 1 commit (+1 line) to feat/x; CI runs again.', refreshFirst: false })
  const behind = shareQuestion(7, plan, { text: '2 commits behind', missesNew: true })
  assert.equal(behind.detail, 'This tour is 2 commits behind and misses new changes: reviewers get it as it is. Adds 1 commit (+1 line) to feat/x; CI runs again.')
  assert.equal(behind.refreshFirst, true)
  assert.match(shareQuestion(7, plan, { text: '1 commit behind', missesNew: false }).detail, /^This tour is 1 commit behind: reviewers/)
  assert.equal(shareQuestion(7, plan, { text: '1 commit behind', missesNew: false, addSteps: true }).first, 'Add Steps First')
  assert.equal(shareQuestion(7, plan, undefined, 'Bob Martins\'s tour').detail, 'Replaces Bob Martins\'s tour on the pull request. Adds 1 commit (+1 line) to feat/x; CI runs again.')
})

test('sharing again what the branch has: said in words; replacing a shared tour counts only the lines it changes', async () => {
  const r = prRepos()
  try {
    const head = onBranch(r)
    const first = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date(), sharedBy: 'ann' })
    assert.ok(first.ok)
    const again = await shareTour({ wt: r.clone, remote: 'origin', branch: BRANCH, tour: fits(), ref: { ...REF, head }, now: new Date(), sharedBy: 'ann' })
    assert.ok(!again.ok && again.step === 'commit' && again.nothing, JSON.stringify(again))
    assert.equal(shareFailureText(again as ShareFailure, BRANCH), `${BRANCH} has this tour already.`)
    const t = fits()
    const changed = { ...t, title: 'Another title' }
    assert.equal(shareTarget(r.clone, BRANCH, changed, { ...REF, head }, new Date(), 'ann').added, 1, 'one line differs from the shared tour there')
  } finally { r.cleanup() }
})
