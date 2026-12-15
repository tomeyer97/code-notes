import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routeDecision, routeOf } from '../src/core/linkRoute'

/** A fake workspace: the repositories (paths) this window has open. */
const workspace = (...open: string[]) => async (repo: string) => open.includes(repo)

test('/pr is handled by whichever window gets it: repository open elsewhere, or nowhere', async () => {
  const q = 'repo=o/r&pr=1&head=abc'
  assert.equal(await routeDecision('/pr', q, workspace('/work/other')), 'handle', 'another folder open here')
  assert.equal(await routeDecision('/pr', q, workspace()), 'handle', 'no folder open at all')
  assert.equal(await routeDecision('/pr', 'repo=/work/r&pr=1', workspace()), 'handle', 'even a repo= that reads as a path')
})

test('/explain about a repository open in another window is left to that window', async () => {
  assert.equal(await routeDecision('/explain', 'q=x&repo=/work/r', workspace('/work/other')), 'leave')
  assert.equal(await routeDecision('/explain', 'q=x&repo=/work/r', workspace('/work/r')), 'handle')
  assert.equal(await routeDecision('/explain', 'q=x', workspace()), 'handle', 'no repository named: this window')
  assert.equal(await routeDecision('/link', 'file=a&start=1', workspace()), 'handle')
})

test('a trailing slash is the same route', () => {
  assert.equal(routeOf('/pr/'), '/pr')
  assert.equal(routeOf('/explain'), '/explain')
})
