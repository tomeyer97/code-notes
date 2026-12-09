import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { PrFailure } from '../src/core/prFailure'
import type { PrLink } from '../src/core/prLink'
import { prepareWorktree, worktreePath, type DirtyAnswer } from '../src/prs/worktree'
import { prRepos, type PrRepos } from './helpers/prRepo'

const link = (head: string, pr = 1): PrLink => ({ repo: 'octo/hello', pr, head, host: 'github.com' })

/** Deps that answer the dirty question with `answer` and record what was asked and logged. */
function deps(answer?: DirtyAnswer) {
  const asked: string[] = [], logged: string[] = []
  return { asked, logged, askDirty: async () => { asked.push('dirty'); return answer }, log: (s: string) => { logged.push(s) } }
}

/** The person's own clone as it must stay: branch, HEAD, status (index and working tree). */
const ownState = (r: PrRepos) => ({ branch: r.inClone('branch', '--show-current'), head: r.inClone('rev-parse', 'HEAD'), status: r.inClone('status', '--porcelain') })
const wtGit = (wt: string, ...args: string[]) => execFileSync('git', args, { cwd: wt, encoding: 'utf8' }).trim()

test('fresh: the pull request is fetched and checked out, detached, in <clone>.worktrees/pr-<n>; the own clone untouched', async () => {
  const r = prRepos()
  try {
    // The person is mid-work in their clone: a local edit and a staged file.
    r.inClone('checkout', '-q', '-b', 'mine')
    fs.writeFileSync(path.join(r.clone, 'a.js'), 'edited\n')
    fs.writeFileSync(path.join(r.clone, 'new.js'), 'staged\n')
    r.inClone('add', 'new.js')
    const before = ownState(r)
    const sha = r.pushPr(1, { 'feature.js': 'pr one\n' })
    const d = deps()
    const wt = await prepareWorktree(r.clone, 'origin', link(sha), d)
    assert.deepEqual(wt, { path: worktreePath(r.clone, 1), head: sha, state: 'created' })
    assert.equal(wt!.path, `${r.clone}.worktrees${path.sep}pr-1`)
    assert.equal(wtGit(wt!.path, 'rev-parse', 'HEAD'), sha)
    assert.equal(wtGit(wt!.path, 'branch', '--show-current'), '', 'detached')
    assert.equal(fs.readFileSync(path.join(wt!.path, 'feature.js'), 'utf8'), 'pr one\n')
    assert.deepEqual(ownState(r), before, 'same branch, HEAD and git status')
    assert.deepEqual(d.asked, [])
  } finally { r.cleanup() }
})

test('update: an existing worktree is fetched again and moved to the new head; a newer head than the link\'s is used and logged', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(1, { 'feature.js': 'v1\n' })
    await prepareWorktree(r.clone, 'origin', link(first), deps())
    const before = ownState(r)
    const second = r.pushPr(1, { 'feature.js': 'v2\n' })
    const d = deps()
    const wt = await prepareWorktree(r.clone, 'origin', link(first), d) // the link still names the first commit
    assert.deepEqual(wt, { path: worktreePath(r.clone, 1), head: second, state: 'moved' })
    assert.equal(fs.readFileSync(path.join(wt!.path, 'feature.js'), 'utf8'), 'v2\n')
    assert.ok(d.logged.some((l) => l.includes(first.slice(0, 12)) && l.includes(second.slice(0, 12))), 'the newer head is logged')
    assert.deepEqual(ownState(r), before)
  } finally { r.cleanup() }
})

test('a worktree with edits: the person is asked; never discarded without that answer', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(1, { 'feature.js': 'v1\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', link(first), deps()))!.path
    const second = r.pushPr(1, { 'feature.js': 'v2\n' })
    fs.writeFileSync(path.join(wt, 'a.js'), 'my edit\n')
    fs.writeFileSync(path.join(wt, 'scratch.txt'), 'mine\n')

    const cancelled = deps(undefined)
    assert.equal(await prepareWorktree(r.clone, 'origin', link(second), cancelled), undefined, 'closed the question: nothing opens')
    assert.deepEqual(cancelled.asked, ['dirty'])
    assert.equal(fs.readFileSync(path.join(wt, 'a.js'), 'utf8'), 'my edit\n')

    const asIs = await prepareWorktree(r.clone, 'origin', link(second), deps('asIs'))
    assert.deepEqual(asIs, { path: wt, head: first, state: 'asIs' })
    assert.equal(fs.readFileSync(path.join(wt, 'a.js'), 'utf8'), 'my edit\n', 'as is: the edits stay')

    const discarded = await prepareWorktree(r.clone, 'origin', link(second), deps('discard'))
    assert.deepEqual(discarded, { path: wt, head: second, state: 'moved' })
    assert.equal(wtGit(wt, 'status', '--porcelain'), '', 'discarded: clean at the new head')
    assert.ok(!fs.existsSync(path.join(wt, 'scratch.txt')))
  } finally { r.cleanup() }
})

test('no such pull request, a folder that is not its worktree: failures with their kind', async () => {
  const r = prRepos()
  try {
    await assert.rejects(prepareWorktree(r.clone, 'origin', link('a'.repeat(40), 9), deps()), (e) => e instanceof PrFailure && e.kind === 'prNotFound')
    await assert.rejects(prepareWorktree(r.clone, 'nope', link('a'.repeat(40), 9), deps()), (e) => e instanceof PrFailure && e.kind === 'notGitHub')
    const sha = r.pushPr(2, { 'b.js': 'x\n' })
    fs.mkdirSync(worktreePath(r.clone, 2), { recursive: true })
    fs.writeFileSync(path.join(worktreePath(r.clone, 2), 'keep.txt'), 'not ours\n')
    await assert.rejects(prepareWorktree(r.clone, 'origin', link(sha, 2), deps()), (e) => e instanceof PrFailure && e.kind === 'worktreeFolderTaken')
    assert.ok(fs.existsSync(path.join(worktreePath(r.clone, 2), 'keep.txt')), 'left alone')
  } finally { r.cleanup() }
})

test('a worktree whose folder was deleted is made again', async () => {
  const r = prRepos()
  try {
    const sha = r.pushPr(1, { 'feature.js': 'v1\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', link(sha), deps()))!.path
    fs.rmSync(wt, { recursive: true, force: true })
    assert.equal((await prepareWorktree(r.clone, 'origin', link(sha), deps()))?.state, 'created')
  } finally { r.cleanup() }
})
