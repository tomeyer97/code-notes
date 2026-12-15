import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import type { PrLink } from '../src/core/prLink'
import { atRiskLine, editedPaths, keptLine, listPrWorktrees, prOfWorktree, removalSummary, removePrWorktrees } from '../src/prs/cleanup/listWorktrees'
import { ageText, cleanupRow, STALE_DAYS } from '../src/prs/cleanup/cleanupRows'
import { prepareWorktree, worktreePath, worktreesFolder } from '../src/prs/open/prepareWorktree'
import { prRepos, type PrRepos } from './helpers/prRepo'
import { isPrWorktreeFolder, oldWorktreeName, prOfWorktreeName, repoName, worktreeName } from '../src/platform/prWorktreeFolder'
import { gitignoreText, ignoreNotesInWorktree } from '../src/notes/notesGitignore'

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
    assert.deepEqual(list.map((w) => [w.pr, w.dirty, w.edited]), [[3, true, ['mine.txt']], [12, false, []]])
    assert.equal(prOfWorktree(r.clone, path.join(r.root, 'elsewhere')), undefined)
    assert.equal(prOfWorktree(r.clone, worktreePath(worktreesFolder(r.clone), { repo: 'octo/hello', pr: 7 })), 7)
    assert.equal(prOfWorktree(r.clone, path.join(worktreesFolder(r.clone), 'pr-8')), 8, 'the older name')
  } finally { r.cleanup() }
})

test('removing: when some would lose edits or notes, one question; cancelling it removes nothing at all', async () => {
  const r = prRepos()
  try {
    await open(r, 1)
    const two = await open(r, 2)
    fs.writeFileSync(path.join(two, 'mine.txt'), 'edit\n')
    // A note of the person's, git-ignored: git calls the worktree clean, removing it would still lose the note.
    fs.mkdirSync(path.join(two, '.code-notes'))
    fs.writeFileSync(path.join(two, '.code-notes', '.gitignore'), '*\n')
    fs.writeFileSync(path.join(two, '.code-notes', 'n1.json'), '{}\n')
    const listed = await listPrWorktrees(r.clone)
    assert.equal(listed.find((w) => w.pr === 2)?.notes, 1)
    const asked: number[][] = []
    const refused = await removePrWorktrees(r.clone, listed, async (d) => { asked.push(d.map((w) => w.pr)); return false })
    assert.deepEqual(asked, [[2]], 'asked once, about the one with something to lose')
    assert.deepEqual(refused, { removed: [], failed: [] }, 'Cancel cancels everything')
    assert.deepEqual((await listPrWorktrees(r.clone)).map((w) => w.pr), [1, 2])
    assert.equal(atRiskLine(listed.filter((w) => w.pr === 2)), '#2 has 1 edited file (mine.txt) and 1 note of yours')

    const confirmed = await removePrWorktrees(r.clone, (await listPrWorktrees(r.clone)).filter((w) => w.pr === 2), async () => true)
    assert.deepEqual(confirmed, { removed: [2], failed: [] })
    await removePrWorktrees(r.clone, await listPrWorktrees(r.clone), async () => true)
    assert.deepEqual(await listPrWorktrees(r.clone), [])
    assert.ok(!fs.existsSync(two))
    assert.equal(r.inClone('branch', '--show-current'), 'main', 'the clone itself is left as it was')
  } finally { r.cleanup() }
})

test('the summary says what was removed and what was kept (open in a window); edits kept from an update stay, said', () => {
  assert.equal(removalSummary([1], []), 'Removed 1 review worktree.')
  assert.equal(removalSummary([1, 4], [2, 9]), 'Removed 2 review worktrees. Kept #2, #9 (open in a window).')
  assert.equal(removalSummary([], []), '')
  const kept = keptLine([{ pr: 1, kept: 1 }, { pr: 3 }, { pr: 4, kept: 2 }])
  assert.equal(kept, 'Edits of #1 and #4 kept from an update stay: Restore Kept Edits….')
  assert.equal(removalSummary([1], [], kept), `Removed 1 review worktree. ${kept}`)
  assert.equal(keptLine([{ pr: 3 }]), '')
})

test('commits of the person\'s own on no branch are work: listed, and asked about before the worktree is removed', async () => {
  const r = prRepos()
  try {
    const wt = await open(r, 6)
    const inWt = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Bob', '-c', 'user.email=bob@example.com', ...args], { cwd: wt, encoding: 'utf8' }).trim()
    assert.equal((await listPrWorktrees(r.clone))[0].commits, undefined, 'as the pull request has it: none')
    fs.writeFileSync(path.join(wt, 'fix.js'), 'fix\n')
    inWt('add', 'fix.js')
    inWt('commit', '-q', '-m', 'a fix of mine')
    const [w] = await listPrWorktrees(r.clone)
    assert.deepEqual([w.dirty, w.commits], [false, 1], 'git calls it clean; the commit is on the detached HEAD only')
    assert.equal(atRiskLine([w]), '#6 has 1 commit of yours on no branch')
    const asked: number[][] = []
    await removePrWorktrees(r.clone, [w], async (d) => { asked.push(d.map((x) => x.pr)); return false })
    assert.deepEqual(asked, [[6]])
    assert.ok(fs.existsSync(wt), 'not removed without a yes')
    inWt('branch', 'mine')
    assert.equal((await listPrWorktrees(r.clone))[0].commits, undefined, 'on a branch: removing the worktree loses nothing')
  } finally { r.cleanup() }
})

test('no git hook runs on a pull request\'s code: not when its worktree is made, not when it moves', { skip: process.platform === 'win32' }, async () => {
  const r = prRepos()
  try {
    // As a clone with core.hooksPath has it (.githooks, .husky): a post-checkout hook that leaves a mark.
    const hooks = path.join(r.root, 'hooks'), mark = path.join(r.root, 'hook-ran')
    fs.mkdirSync(hooks)
    fs.writeFileSync(path.join(hooks, 'post-checkout'), `#!/bin/sh\ntouch '${mark}'\n`, { mode: 0o755 })
    r.inClone('config', 'core.hooksPath', hooks)
    r.inClone('checkout', '-q', '--detach', 'HEAD')
    assert.ok(fs.existsSync(mark), 'the hook does run for the person\'s own checkout')
    fs.rmSync(mark)
    const wt = await open(r, 9)
    assert.ok(!fs.existsSync(mark), 'worktree add')
    const next = r.pushPr(9, { 'pr9.js': 'again\n' })
    const moved = await prepareWorktree(r.clone, 'origin', { repo: 'octo/hello', pr: 9, head: next, host: 'github.com' }, NO_ASK)
    assert.deepEqual([moved?.path, moved?.state], [wt, 'moved'])
    assert.ok(!fs.existsSync(mark), 'checkout of the new head')
  } finally { r.cleanup() }
})

test('the picker\'s rows: title, state, age; done ones picked; one open in a window never picked, and said', () => {
  const DAY = 86_400_000, now = 100 * DAY
  const w = { path: '/x/hello-pr-3', pr: 3, dirty: false, edited: [], notes: 0 }
  const rec = { worktree: '/x/hello-pr-3', host: 'github.com', repo: 'octo/hello', pr: 3, title: 'Refunds', state: 'merged' as const, seen: '' }
  const merged = cleanupRow(w, rec, { seen: now - 2 * DAY, now, open: false, repo: 'hello' })
  assert.deepEqual(merged, { label: '#3 · Refunds', description: 'merged · 2 days · hello', picked: true, open: false })
  assert.equal(cleanupRow(w, { ...rec, state: 'open' }, { seen: now - 30 * DAY, now, open: false }).picked, false, 'open on GitHub: not picked')
  assert.equal(cleanupRow(w, { ...rec, state: undefined }, { seen: now - (STALE_DAYS + 1) * DAY, now, open: false }).picked, true, 'state unknown: picked by age')
  assert.equal(cleanupRow(w, undefined, { seen: now - (STALE_DAYS + 1) * DAY, now, open: false }).picked, false, 'never opened by the extension (the person\'s own worktree, named alike): never picked')
  assert.deepEqual(cleanupRow(w, { ...rec, title: undefined, state: undefined, branch: 'feature/refunds' }, { seen: now, now, open: false }).label, '#3 · feature/refunds', 'no title: the branch')
  const open = cleanupRow({ ...w, notes: 2 }, rec, { seen: now, now, open: true })
  assert.deepEqual([open.picked, open.detail], [false, '$(warning) 2 notes of yours · open in a window: kept'])
  const here = cleanupRow({ ...w, edited: ['a.js', 'b.js'], dirty: true }, rec, { seen: now, now, open: true, here: true })
  assert.deepEqual([here.picked, here.detail], [false, '$(warning) 2 edited files (a.js and b.js) · this window: close it first'], 'this window\'s own is listed, never picked')
  assert.equal(ageText(0), 'today')
})

test('a pull request worktree is told by its folder (name, and .git a file): nothing is written into one on open', async () => {
  const r = prRepos()
  try {
    const wt = await open(r, 4)
    assert.equal(isPrWorktreeFolder(wt), true)
    assert.equal(isPrWorktreeFolder(r.clone), false, 'the clone itself (.git is a folder)')
    fs.mkdirSync(path.join(r.root, 'my-pr-9'))
    assert.equal(isPrWorktreeFolder(path.join(r.root, 'my-pr-9')), false, 'a folder of that name that is no worktree')
    assert.equal(r.inClone('-C', wt, 'status', '--porcelain'), '', 'clean as it was made')
  } finally { r.cleanup() }
})

test('the worktree folder\'s name is made and read in one place: "<repo>-pr-<n>", or the older "pr-<n>"', () => {
  assert.equal(repoName({ repo: 'octo/shop' }), 'shop')
  assert.equal(worktreeName({ repo: 'octo/shop', pr: 12 }), 'shop-pr-12')
  assert.equal(prOfWorktreeName(worktreeName({ repo: 'octo/my-pr-tools', pr: 12 })), 12)
  assert.equal(prOfWorktreeName(oldWorktreeName(8)), 8)
  assert.equal(prOfWorktreeName('shop'), undefined)
  assert.equal(prOfWorktreeName('shop-pr-0'), undefined)
})

test('a note or a tour being written in a pull request worktree is not an edit, and counts once (as a note)', async () => {
  const r = prRepos()
  try {
    const wt = await open(r, 4)
    // The branch has its own notes folder (a shared tour), so the extension's README and .gitignore are not there.
    ignoreNotesInWorktree(wt, '.code-notes')
    fs.writeFileSync(path.join(wt, '.code-notes', 'n1.json'), '{}\n')
    fs.mkdirSync(path.join(wt, '.code-notes', '.writing', 'x'), { recursive: true })
    fs.writeFileSync(path.join(wt, '.code-notes', '.writing', 'x', 'tour.json'), '{}\n')
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: wt, encoding: 'utf8' }).trim(), '', 'git sees nothing of ours')
    const [w] = await listPrWorktrees(r.clone)
    assert.deepEqual([w.dirty, w.edited, w.notes], [false, [], 1])
    // A .gitignore the branch has is left as it is; then a note is still not an edit.
    fs.writeFileSync(path.join(wt, '.code-notes', '.gitignore'), '.trash/\n')
    ignoreNotesInWorktree(wt, '.code-notes')
    assert.equal(fs.readFileSync(path.join(wt, '.code-notes', '.gitignore'), 'utf8'), '.trash/\n')
    const [again] = await listPrWorktrees(r.clone)
    assert.deepEqual(again.edited, [])
    assert.deepEqual(editedPaths('? .code-notes/n1.json\0? src/new.js\0', '.code-notes'), ['src/new.js'])
  } finally { r.cleanup() }
})

test('the notes folder\'s .gitignore, one rule: everything when kept out of git or in a pull request\'s worktree, else the trash', () => {
  assert.equal(gitignoreText({ ignoreInGit: true, prWorktree: false }), '*\n')
  assert.equal(gitignoreText({ ignoreInGit: false, prWorktree: false }), '.trash/\n')
  assert.equal(gitignoreText({ ignoreInGit: false, prWorktree: true }), '*\n')
})
