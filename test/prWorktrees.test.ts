import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import type { PrLink } from '../src/core/prLink'
import { listPrWorktrees, prOfWorktree, removalSummary, removePrWorktrees } from '../src/prs/prWorktrees'
import { prepareWorktree, worktreePath } from '../src/prs/worktree'
import { prRepos, type PrRepos } from './helpers/prRepo'

const NO_ASK = { askDirty: async () => undefined, log: () => undefined }

async function open(r: PrRepos, pr: number): Promise<string> {
  const sha = r.pushPr(pr, { [`pr${pr}.js`]: `${pr}\n` })
  const l: PrLink = { repo: 'octo/hello', pr, head: sha, host: 'github.com' }
  return (await prepareWorktree(r.clone, 'origin', l, NO_ASK))!.path
}

test('the clone\'s pull request worktrees are listed by number with their changes; other worktrees are not', async () => {
  const r = prRepos()
  try {
    await open(r, 12)
    const three = await open(r, 3)
    r.inClone('worktree', 'add', '-q', '--detach', path.join(r.root, 'elsewhere'))
    fs.writeFileSync(path.join(three, 'mine.txt'), 'edit\n')
    const list = await listPrWorktrees(r.clone)
    assert.deepEqual(list.map((w) => [w.pr, w.dirty]), [[3, true], [12, false]])
    assert.equal(prOfWorktree(r.clone, path.join(r.root, 'elsewhere')), undefined)
    assert.equal(prOfWorktree(r.clone, worktreePath(r.clone, 7)), 7)
  } finally { r.cleanup() }
})

test('removing: clean ones go; one with changes only when confirmed', async () => {
  const r = prRepos()
  try {
    await open(r, 1)
    const two = await open(r, 2)
    fs.writeFileSync(path.join(two, 'mine.txt'), 'edit\n')
    const asked: number[][] = []
    const refused = await removePrWorktrees(r.clone, await listPrWorktrees(r.clone), async (d) => { asked.push(d.map((w) => w.pr)); return false })
    assert.deepEqual(asked, [[2]], 'asked once, about the one with changes')
    assert.deepEqual(refused, { removed: [1], kept: [2], failed: [] })
    assert.ok(fs.existsSync(path.join(two, 'mine.txt')), 'kept with its changes')
    assert.deepEqual((await listPrWorktrees(r.clone)).map((w) => w.pr), [2])

    const confirmed = await removePrWorktrees(r.clone, await listPrWorktrees(r.clone), async () => true)
    assert.deepEqual(confirmed, { removed: [2], kept: [], failed: [] })
    assert.deepEqual(await listPrWorktrees(r.clone), [])
    assert.ok(!fs.existsSync(two))
    assert.equal(r.inClone('branch', '--show-current'), 'main', 'the clone itself is left as it was')
  } finally { r.cleanup() }
})

test('the summary says what was removed and what was kept', () => {
  assert.equal(removalSummary([1], []), 'Removed 1 pull request worktree.')
  assert.equal(removalSummary([1, 4], [2, 9]), 'Removed 2 pull request worktrees. Kept #2, #9 (uncommitted changes).')
  assert.equal(removalSummary([], []), '')
})
