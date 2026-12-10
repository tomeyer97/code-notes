// What the pull request's tour reads from git (src/prs/tour/tourGit.ts), against temporary repositories: the head, how
// far a tour is behind it, the repository's remote, the change from its base, whether the branch is in this repository.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { branchIsHere, commitsBehind, countedCommits, diffHunks, headOf, lsRemoteSha, prDiff, remoteOf } from '../src/prs/tour/tourGit'
import { checkedOut } from '../src/prs/open/cloneGit'
import { prRepos } from './helpers/prRepo'
import { REF, tourOn } from './helpers/prTours'
import { statusLine } from '../cli/pr-tour/body'
import { nameOf } from '../cli/pr-tour/tour'
import type { Github } from '../cli/pr-tour/api'
import { sharedByOf, tourCredit } from '../src/core/tourCredit'
import { replacedTour, shareQuestion } from '../src/prs/share/shareTexts'
import type { FoundTour } from '../src/core/prTourLookup'
import { newCommits, standing } from '../src/prs/tour/tourBar'
import * as fs from 'fs'
import * as path from 'path'

test('behind: the commits the worktree\'s head has that the tour\'s head hasn\'t; a commit of only Code Journeys\' own files (the shared tour) doesn\'t count; a rewritten head is said', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(3, { 'feature.js': 'one\n' })
    const second = r.pushPr(3, { 'feature.js': 'two\n' })
    const tourCommit = r.pushPr(3, { '.code-notes/tours/x.json': '{}\n' })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/3/head')
    r.inClone('checkout', '-q', '--detach', tourCommit)
    assert.equal(await headOf(r.clone), tourCommit)
    assert.deepEqual(await commitsBehind(r.clone, first, tourCommit), { count: 1, rewritten: false })
    assert.deepEqual(await commitsBehind(r.clone, second, tourCommit), { count: 0, rewritten: false }, 'only the tour\'s own commit')
    assert.deepEqual(await commitsBehind(r.clone, second, second), { count: 0, rewritten: false })
    assert.deepEqual(await commitsBehind(r.clone, 'c'.repeat(40), second), { count: 0, rewritten: true }, 'a head this clone has never seen')
    // A force-push: the pull request's new head doesn't contain the old one.
    const squashed = r.pushPr(9, { 'feature.js': 'squashed\n' })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/9/head')
    assert.deepEqual(await commitsBehind(r.clone, second, squashed), { count: 0, rewritten: true })
  } finally { r.cleanup() }
})

test('countedCommits: a commit of only own files is left out; a merge (no files listed) counts', () => {
  const log = '\0aaa\n\nsrc/a.js\n\0bbb\n\n.code-notes/tours/x.json\n.gitattributes\n\0ccc\n'
  assert.equal(countedCommits(log), 2)
})

test('the remote that is the repository on its host (origin first)', async () => {
  const r = prRepos()
  try {
    r.inClone('remote', 'add', 'gh', 'git@github.com:Octo/Hello.git')
    assert.equal(await remoteOf(r.clone, 'github.com', 'octo/hello'), 'gh')
    assert.equal(await remoteOf(r.clone, 'github.com', 'octo/other'), undefined)
  } finally { r.cleanup() }
})

test('the change: from where it left the base branch (fetched) to HEAD, its files and size', async () => {
  const r = prRepos()
  try {
    const head = r.pushPr(4, { 'src/refund.js': 'a\nb\nc\n', 'docs/refunds.md': 'x\n' })
    // main moves on after the pull request was opened: not part of its change.
    r.upstream.commit('later on main', { 'later.js': 'z\n' })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/4/head')
    r.inClone('checkout', '-q', '--detach', head)
    const d = await prDiff(r.clone, 'origin', 'main')
    assert.ok(d)
    assert.equal(d.base, 'main')
    assert.equal(d.from, r.inClone('rev-parse', `${head}~1`), 'the merge base')
    assert.deepEqual(d.files.sort(), ['docs/refunds.md', 'src/refund.js'])
    assert.deepEqual([d.added, d.removed, d.docsOnly], [4, 0, false])
    assert.deepEqual(d.numstat.find((f) => f.path === 'src/refund.js'), { path: 'src/refund.js', added: 3, removed: 0 }, 'each file\'s lines, for the size rule')
    const hunks = await diffHunks(r.clone, d.from, head)
    assert.deepEqual(hunks?.get('src/refund.js'), [{ oldStart: 0, oldCount: 0, newStart: 1, newCount: 3 }])
    const noBase = await prDiff(r.clone, 'origin')
    assert.equal(noBase?.base, 'main', 'the remote\'s default branch when the link names none')
    assert.equal(await prDiff(r.clone, 'origin', 'no-such-branch'), undefined)
  } finally { r.cleanup() }
})

test('the head branch is here when the remote has it at the pull request\'s head (a fork\'s is not)', async () => {
  const r = prRepos()
  try {
    r.upstream.git('checkout', '-q', '-b', 'feat/refunds')
    r.upstream.commit('refunds', { 'refund.js': 'r\n' })
    const sha = r.upstream.git('rev-parse', 'HEAD')
    r.upstream.git('checkout', '-q', 'main')
    assert.equal(await branchIsHere(r.clone, 'origin', 'feat/refunds', [sha]), true)
    assert.equal(await branchIsHere(r.clone, 'origin', 'feat/refunds', ['d'.repeat(40)]), false, 'a branch of that name at another commit')
    assert.equal(await branchIsHere(r.clone, 'origin', 'patch-1', [sha]), false, 'a fork\'s branch')
  } finally { r.cleanup() }
})

test('the change leaves out Code Journeys\' own files (a shared tour is not a changed file to tour)', async () => {
  const r = prRepos()
  try {
    const head = r.pushPr(5, { 'src/a.js': 'a\n', '.code-notes/tours/feat.json': '{}\n' })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/5/head')
    r.inClone('checkout', '-q', '--detach', head)
    const d = await prDiff(r.clone, 'origin', 'main')
    assert.deepEqual(d?.files, ['src/a.js'])
    assert.deepEqual((await diffHunks(r.clone, d!.from, head))?.has('.code-notes/tours/feat.json'), false)
  } finally { r.cleanup() }
})

test('standing: whose the tour is, without how it stands; "behind" only for commits that count (not the tour\'s own)', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(3, { 'feature.js': 'one\n' })
    const tourCommit = r.pushPr(3, { '.code-notes/tours/x.json': '{}\n' })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/3/head')
    r.inClone('checkout', '-q', '--detach', tourCommit)
    const found = (head: string) => ({ source: 'personal' as const, file: '/x.json', tour: { model: 'claude-x' }, pr: { ...REF, head } })
    const current = await standing(r.clone, found(first))
    assert.deepEqual([current.by, current.behindText], [`Written with Claude for ${first.slice(0, 7)}`, ''])
    const later = r.pushPr(3, { 'feature.js': 'two\n' })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/3/head')
    r.inClone('checkout', '-q', '--detach', later)
    const behind = await standing(r.clone, found(first))
    assert.deepEqual([behind.by, behind.behindText], [`Written with Claude for ${first.slice(0, 7)}`, '1 commit behind'])
  } finally { r.cleanup() }
})

test('credit: the panel, the PR comment and the share confirm name the same person for the same tour (never who committed the file)', async () => {
  const r = prRepos()
  try {
    const tour = { ...tourOn(['feature.js'], null), pr: { ...REF } }
    const sha = r.pushPr(3, { '.code-notes/tours/x.json': `${JSON.stringify(tour)}\n` })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/3/head')
    r.inClone('checkout', '-q', '--detach', sha)
    fs.writeFileSync(path.join(r.clone, '.code-notes/tours/x.json'), `${JSON.stringify(tour)}\n\n`)
    r.inClone('-c', 'user.name=Someone Else', 'commit', '-qam', 'newline')
    const found: FoundTour = { source: 'shared', file: path.join(r.clone, '.code-notes/tours/x.json'), tour, pr: { ...REF, head: sha } }
    // The Action reads the same file through GitHub's API; the author's profile names them.
    const gh = { find: async (p: string) => (p === '/users/bob' ? { name: 'Bob Martins' } : undefined) } as unknown as Github
    // Each side asks for the name its own way (the Action through its token, the extension through VS Code's sign-in).
    const nameOfGh = (login: string) => nameOf(gh, login)
    const credit = (t: { sharedBy?: string }) => tourCredit(t, 'bob', nameOfGh)
    const panel = (await standing(r.clone, found, await credit(found))).by
    const comment = statusLine({ steps: 1, by: await credit({ sharedBy: sharedByOf(tour) }) })
    assert.match(panel, /^Tour by Bob Martins · /)
    assert.match(comment, /^Tour by Bob Martins · /)
    assert.equal(panel.split(' · ')[0], comment.split(' · ')[0])
    // The share confirm used to pass the author's login alone: "Replaces bob's tour" under "Tour by Bob Martins".
    const confirm = shareQuestion(7, { added: 1, collapsed: false, branch: 'feat' }, undefined, replacedTour(await credit(found)))
    assert.match(confirm.detail, /^Replaces Bob Martins's tour on the pull request\./)
    const shared = { ...found, sharedBy: 'Ann Lee' }
    assert.match((await standing(r.clone, shared, await credit(shared))).by, /^Tour by Ann Lee/, 'who shared it wins over the author')
    assert.equal(statusLine({ steps: 1, by: await credit(shared) }), 'Tour by Ann Lee · 1 step')
    assert.match((await standing(r.clone, { ...found, copy: true }, await credit(found))).by, /^Refreshed from Bob Martins's tour/, 'a refreshed copy is the person\'s')
    assert.equal(replacedTour(undefined), 'the tour shared before')
    assert.equal(await nameOf({ find: async () => { throw new Error('no network') } } as unknown as Github, 'bob'), undefined)
  } finally { r.cleanup() }
})

test('lsRemoteSha: the commit of the first ref listed; none listed or no such remote: undefined', async () => {
  const r = prRepos()
  try {
    const sha = r.pushPr(7, { 'a.js': 'a\n' })
    assert.equal(await lsRemoteSha(r.clone, ['origin', 'refs/pull/7/head']), sha)
    assert.equal(await lsRemoteSha(r.clone, ['origin', 'refs/pull/8/head']), undefined)
    assert.equal(await lsRemoteSha(r.clone, ['no-such-remote', 'refs/pull/7/head']), undefined)
  } finally { r.cleanup() }
})

test('checkedOut: the branch the folder has, and at which commit when asked', async () => {
  const r = prRepos()
  try {
    r.inClone('checkout', '-q', '-b', 'feat/x')
    const head = r.inClone('rev-parse', 'HEAD')
    assert.equal(await checkedOut(r.clone, 'feat/x'), true)
    assert.equal(await checkedOut(r.clone, 'feat/x', head), true)
    assert.equal(await checkedOut(r.clone, 'feat/x', 'd'.repeat(40)), false, 'another commit')
    assert.equal(await checkedOut(r.clone, 'main'), false)
    r.inClone('checkout', '-q', '--detach')
    assert.equal(await checkedOut(r.clone, 'feat/x'), false, 'detached')
  } finally { r.cleanup() }
})

test('newCommits: from the commit the tour was written for to the head, only when the head moved on', () => {
  const a = 'a'.repeat(40), b = 'b'.repeat(40)
  assert.deepEqual(newCommits(a, b), { from: a, to: b })
  assert.equal(newCommits(a, a), undefined)
  assert.equal(newCommits(a, undefined), undefined)
  assert.equal(newCommits(undefined, b), undefined)
})

test('standing: a check file\'s tour is behind from the check\'s head too (writtenFor), as the PR comment counts it', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(3, { 'feature.js': 'one\n' })
    const later = r.pushPr(3, { 'feature.js': 'two\n' })
    r.inClone('fetch', '-q', 'origin', 'refs/pull/3/head')
    r.inClone('checkout', '-q', '--detach', later)
    const check = { source: 'check' as const, file: '/understanding/x.json', tour: {}, commit: first }
    assert.equal((await standing(r.clone, check)).behindText, '1 commit behind')
  } finally { r.cleanup() }
})
