// The windows of pull request worktrees (src/prs/window/windowRegistry.ts): which window takes a link (the one on that
// pull request; else, reusing, the repository's review window; none: a new one), a link handed over and taken, and the
// worktrees' records (src/prs/window/prRecords.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { LinksUnderway, openWindows, repoKeyOf, sayClosed, sayClosedNow, sayOpen, sendRequest, takeRequest, taken, targetWindow, LINK_TIMINGS, type OpenWindow } from '../src/prs/window/windowRegistry'
import { forgetRecord, isDone, keepRecord, readRecord, recordOf, ReviewStore } from '../src/prs/window/prRecords'
import { intentOf } from '../src/prs/window/intent'

const store = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cn-review-'))
const win = (session: string, pr: number, at = 1000, repoKey = 'github.com/octo/shop'): OpenWindow => ({ session, worktree: `/wt/shop-pr-${pr}`, repoKey, pr, at })

test('which window takes a link: that pull request\'s; else (reuse) the repository\'s latest review window; new: only its own', () => {
  const ws = [win('a', 1, 1000), win('b', 2, 2000), win('c', 7, 3000, 'github.com/octo/other')]
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 1, mode: 'reuse' })?.session, 'a')
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 3, mode: 'reuse' })?.session, 'b', 'the review window switches to #3')
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 3, mode: 'new' }), undefined, 'a new window per pull request')
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/none', pr: 1, mode: 'reuse' }), undefined)
  assert.equal(repoKeyOf({ host: 'github.com', repo: 'Octo/Shop' }), 'github.com/octo/shop')
})

test('reuse: the repository\'s review window focused last takes the link, not the one that said it is open last', () => {
  const ws = [{ ...win('read', 1, 1000), focused: 900 }, { ...win('idle', 3, 5000), focused: 100 }, win('never', 4, 6000)]
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 2, mode: 'reuse' })?.session, 'read')
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 3, mode: 'reuse' })?.session, 'idle', 'its own pull request\'s window first')
  assert.equal(targetWindow([win('a', 1, 1000), win('b', 3, 2000)], { repoKey: 'github.com/octo/shop', pr: 2, mode: 'reuse' })?.session, 'b', 'none focused yet: the latest')
})

test('a closing window is forgotten before it is gone (no promise to wait for)', async () => {
  const s = store()
  try {
    await sayOpen(s, win('a', 1, 1000))
    sayClosedNow(s, 'a')
    assert.deepEqual(await openWindows(s, 1000), [])
    sayClosedNow(s, 'a')
  } finally { fs.rmSync(s, { recursive: true, force: true }) }
})

test('windows say they are open; one not heard from for a while, or closed, is not', async () => {
  const s = store()
  try {
    await sayOpen(s, win('a', 1, 1000))
    await sayOpen(s, win('b', 2, 5000))
    assert.deepEqual((await openWindows(s, 5000)).map((w) => w.session).sort(), ['a', 'b'])
    assert.deepEqual((await openWindows(s, 1000 + LINK_TIMINGS.windowTtlMs + 1)).map((w) => w.session), ['b'], 'a went quiet')
    await sayClosed(s, 'b')
    assert.deepEqual((await openWindows(s, 5000)).map((w) => w.session), ['a'])
  } finally { fs.rmSync(s, { recursive: true, force: true }) }
})

test('a handed link: taken once by its window (that is the answer); not taken in time, withdrawn', async () => {
  const s = store()
  try {
    await sendRequest(s, 'a', 'repo=octo/shop&pr=1', 1)
    const waiting = taken(s, 'a', 2000, 20)
    assert.deepEqual(await takeRequest(s, 'a'), { query: 'repo=octo/shop&pr=1', at: 1 })
    assert.equal(await waiting, true)
    assert.equal(await takeRequest(s, 'a'), undefined, 'once')
    await sendRequest(s, 'b', 'q', 1)
    assert.equal(await taken(s, 'b', 60, 20), false)
    assert.equal(await takeRequest(s, 'b'), undefined, 'withdrawn')
  } finally { fs.rmSync(s, { recursive: true, force: true }) }
})

test('records: kept per worktree, merged with what was known, forgotten', async () => {
  const s = store()
  try {
    await keepRecord(s, { worktree: '/wt/shop-pr-1', host: 'github.com', repo: 'octo/shop', pr: 1, seen: 'x' })
    await keepRecord(s, { worktree: '/wt/shop-pr-1', title: 'Refunds', state: 'merged' })
    assert.deepEqual(await readRecord(s, '/wt/shop-pr-1'), { worktree: path.resolve('/wt/shop-pr-1'), host: 'github.com', repo: 'octo/shop', pr: 1, seen: 'x', title: 'Refunds', state: 'merged' })
    assert.equal(await keepRecord(s, { worktree: '/wt/unknown', title: 'x' }), undefined, 'no record without its pull request')
    await keepRecord(s, { worktree: '/other/docs-pr-2', host: 'github.com', repo: 'octo/docs', pr: 2, seen: 'y' })
    assert.deepEqual((await new ReviewStore(s).all()).map((r) => r.pr).sort(), [1, 2], 'every record, whichever clone')
    await forgetRecord(s, '/wt/shop-pr-1')
    assert.equal(await readRecord(s, '/wt/shop-pr-1'), undefined)
  } finally { fs.rmSync(s, { recursive: true, force: true }) }
})

test('a record from a link or an intent, an intent from a record: the same fields each way; done is merged or closed', () => {
  const link = { repo: 'octo/shop', pr: 4, head: 'a'.repeat(40), host: 'github.com', branch: 'feat/x', author: 'ann' }
  const now = new Date('2026-01-01T00:00:00Z')
  const rec = recordOf(link, { worktree: '/wt/shop-pr-4', fork: false, now })
  assert.deepEqual(rec, { worktree: '/wt/shop-pr-4', host: 'github.com', repo: 'octo/shop', pr: 4, seen: now.toISOString(), branch: 'feat/x', author: 'ann', fork: false })
  const intent = intentOf(rec, { worktree: rec.worktree, head: link.head, now, fork: rec.fork })
  assert.deepEqual(intent, { repo: 'octo/shop', pr: 4, head: link.head, host: 'github.com', worktree: path.resolve('/wt/shop-pr-4'), createdAt: now.toISOString(), branch: 'feat/x', author: 'ann' })
  assert.deepEqual(recordOf(intent, { worktree: intent.worktree, fork: false, now }), { ...rec, worktree: path.resolve('/wt/shop-pr-4') })
  assert.deepEqual([isDone(undefined), isDone({ state: 'open' }), isDone({ state: 'merged' }), isDone({ state: 'closed' })], [false, false, true, true])
})

test('the store: GitHub\'s word kept in the record; a done pull request is not asked again', async () => {
  const s = store()
  const asked: number[] = []
  const st = new ReviewStore(s, async (ref) => { asked.push(ref.number); return { title: 'Refunds', state: 'merged' } })
  try {
    await st.keep({ worktree: '/wt/shop-pr-1', host: 'github.com', repo: 'octo/shop', pr: 1, seen: 'x' })
    assert.deepEqual((await st.refresh('/wt/shop-pr-1'))?.state, 'merged')
    assert.deepEqual((await st.refresh('/wt/shop-pr-1'))?.title, 'Refunds')
    assert.deepEqual(asked, [1], 'merged: not asked again')
  } finally { fs.rmSync(s, { recursive: true, force: true }) }
})

test('links underway in a window: only the last one may switch it (a switch reloads the window: the others would be lost)', async () => {
  const u = new LinksUnderway(), said: string[] = []
  let first!: () => void
  const a = u.track(async () => { await new Promise<void>((r) => { first = r }); said.push(`a ${u.others}`) })
  const b = u.track(async () => { await a; said.push(`b ${u.others}`) })
  first()
  await Promise.all([a, b])
  assert.deepEqual(said, ['a true', 'b false'])
  await assert.rejects(u.track(async () => { throw new Error('x') }))
  await u.track(async () => { assert.equal(u.others, false, 'a failed one is not underway any more') })
})
