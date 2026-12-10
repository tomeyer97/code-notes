// The windows of pull request worktrees (src/prs/reviewWindows.ts): which window takes a link (the one on that pull
// request; else, reusing, the repository's review window; none: a new one), a link handed over and taken, records.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  forgetRecord, keepRecord, openWindows, readRecord, repoKeyOf, sayClosed, sayOpen, sendRequest, takeRequest, taken, targetWindow,
  WINDOW_TTL_MS, type ReviewWindow,
} from '../src/prs/reviewWindows'

const store = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cn-review-'))
const win = (session: string, pr: number, at = 1000, repoKey = 'github.com/octo/shop'): ReviewWindow => ({ session, worktree: `/wt/shop-pr-${pr}`, repoKey, pr, at })

test('which window takes a link: that pull request\'s; else (reuse) the repository\'s latest review window; new: only its own', () => {
  const ws = [win('a', 1, 1000), win('b', 2, 2000), win('c', 7, 3000, 'github.com/octo/other')]
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 1, mode: 'reuse' })?.session, 'a')
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 3, mode: 'reuse' })?.session, 'b', 'the review window switches to #3')
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/shop', pr: 3, mode: 'new' }), undefined, 'a new window per pull request')
  assert.equal(targetWindow(ws, { repoKey: 'github.com/octo/none', pr: 1, mode: 'reuse' }), undefined)
  assert.equal(repoKeyOf({ host: 'github.com', repo: 'Octo/Shop' }), 'github.com/octo/shop')
})

test('windows say they are open; one not heard from for a while, or closed, is not', async () => {
  const s = store()
  try {
    await sayOpen(s, win('a', 1, 1000))
    await sayOpen(s, win('b', 2, 5000))
    assert.deepEqual((await openWindows(s, 5000)).map((w) => w.session).sort(), ['a', 'b'])
    assert.deepEqual((await openWindows(s, 1000 + WINDOW_TTL_MS + 1)).map((w) => w.session), ['b'], 'a went quiet')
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
    await forgetRecord(s, '/wt/shop-pr-1')
    assert.equal(await readRecord(s, '/wt/shop-pr-1'), undefined)
  } finally { fs.rmSync(s, { recursive: true, force: true }) }
})
