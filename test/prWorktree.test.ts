// The pull request's worktree (src/prs/open/prepareWorktree.ts) against temporary repositories: made beside the clone
// (named <repo>-pr-<n>) or, for a fork, in its own folder; updated without a question when it has no edits or is at the
// head already; with edits, the person's answer (update keeping them under our own ref, never the stash list, or
// cancel); offline, opened as it is.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import { execFileSync } from 'child_process'
import { failureMessage, PrFailure } from '../src/core/prFailure'
import { shortSha, type PrLink } from '../src/core/prLink'
import { localCommits, prepareWorktree, worktreePath, worktreesFolder, type DirtyAnswer, type DirtyInfo } from '../src/prs/open/prepareWorktree'
import { depsMissing } from '../src/prs/open/depsCheck'
import { systemFolder } from '../src/platform/folderCheck'
import { conflictQuestion, dirtyQuestion, fileList, keepButton, openedNotice } from '../src/prs/open/openTexts'
import { applyEdits, dropEdits, keptBranch, keptFiles, keptRef, KEPT_REFS, listKept, parseStamp, saveEdits, stamp } from '../src/prs/open/keptEdits'
import './helpers/realGit'
import { prRepos, type PrRepos } from './helpers/prRepo'

const link = (head: string, pr = 1, branch?: string): PrLink => ({ repo: 'octo/hello', pr, head, host: 'github.com', ...(branch ? { branch } : {}) })
const at = (r: PrRepos, pr = 1) => worktreePath(worktreesFolder(r.clone), { repo: 'octo/hello', pr })

/** Deps that answer the dirty question with `answer` and record what was asked and logged. */
function deps(answer?: DirtyAnswer, folders?: { same: string; fork: string }) {
  const asked: DirtyInfo[] = [], logged: string[] = []
  // (`folders`, `now`, `recordedHead` given by the test when it needs them.)
  return { asked, logged, askDirty: async (i: DirtyInfo) => { asked.push(i); return answer }, log: (s: string) => { logged.push(s) }, ...(folders ? { folders } : {}) }
}

/** The person's own clone as it must stay: branch, HEAD, status (index and working tree). */
const ownState = (r: PrRepos) => ({ branch: r.inClone('branch', '--show-current'), head: r.inClone('rev-parse', 'HEAD'), status: r.inClone('status', '--porcelain') })
const wtGit = (wt: string, ...args: string[]) => execFileSync('git', args, { cwd: wt, encoding: 'utf8' }).trim()

test('fresh: fetched and checked out, detached, in <clone>.worktrees/<repo>-pr-<n>; the own clone untouched', async () => {
  const r = prRepos()
  try {
    r.inClone('checkout', '-q', '-b', 'mine')
    fs.writeFileSync(path.join(r.clone, 'a.js'), 'edited\n')
    fs.writeFileSync(path.join(r.clone, 'new.js'), 'staged\n')
    r.inClone('add', 'new.js')
    const before = ownState(r)
    const sha = r.pushPr(1, { 'feature.js': 'pr one\n' })
    const d = deps()
    const wt = await prepareWorktree(r.clone, 'origin', link(sha), d)
    assert.deepEqual(wt, { path: at(r), head: sha, state: 'created', fork: false })
    assert.equal(path.basename(wt!.path), 'hello-pr-1', 'the repository and the pull request: windows can be told apart')
    assert.equal(wtGit(wt!.path, 'rev-parse', 'HEAD'), sha)
    assert.equal(wtGit(wt!.path, 'branch', '--show-current'), '', 'detached')
    assert.deepEqual(ownState(r), before, 'same branch, HEAD and git status')
    assert.deepEqual(d.asked, [])
  } finally { r.cleanup() }
})

test('two pull requests opened at once in one clone: each worktree is at its own pull request\'s commit', async () => {
  const r = prRepos()
  try {
    // Two windows (or VS Code's own background fetch) fetch in the same clone: git's FETCH_HEAD is one file for all.
    const heads = [1, 2, 3, 4, 5, 6].map((n) => r.pushPr(n, { [`f${n}.js`]: `pr ${n}\n` }))
    const made = await Promise.all(heads.map((sha, i) => prepareWorktree(r.clone, 'origin', link(sha, i + 1), deps())))
    assert.deepEqual(made.map((w) => w?.head), heads)
    assert.deepEqual(made.map((w) => wtGit(w!.path, 'rev-parse', 'HEAD')), heads)
    assert.equal(r.inClone('for-each-ref', 'refs/code-notes/'), '', 'no ref left behind')
  } finally { r.cleanup() }
})

test('a fork\'s pull request (its branch is not in this repository) goes to the forks\' folder; the clone\'s own to the usual one', async () => {
  const r = prRepos()
  const forks = path.join(r.root, 'forks')
  try {
    const folders = { same: worktreesFolder(r.clone), fork: forks }
    const fromFork = r.pushPr(1, { 'f.js': 'fork\n' })
    const wt = await prepareWorktree(r.clone, 'origin', link(fromFork, 1, 'patch-1'), deps(undefined, folders))
    assert.deepEqual([wt?.fork, path.dirname(wt!.path)], [true, forks])
    // A branch of this repository at the pull request's head: not a fork.
    r.upstream.git('checkout', '-q', '-b', 'feat/x')
    r.upstream.commit('x', { 'x.js': 'x\n' })
    const head = r.upstream.git('rev-parse', 'HEAD')
    r.upstream.git('update-ref', 'refs/pull/2/head', head)
    r.upstream.git('checkout', '-q', 'main')
    const own = await prepareWorktree(r.clone, 'origin', link(head, 2, 'feat/x'), deps(undefined, folders))
    assert.deepEqual([own?.fork, path.dirname(own!.path)], [false, worktreesFolder(r.clone)])
    // Opened again: found where it is, still a fork.
    assert.equal((await prepareWorktree(r.clone, 'origin', link(fromFork, 1, 'patch-1'), deps(undefined, folders)))?.fork, true)
  } finally { r.cleanup() }
})

test('update: moved to the new head without a question when clean; at the head already, opened as it is (no question, even with edits)', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(1, { 'feature.js': 'v1\n' })
    await prepareWorktree(r.clone, 'origin', link(first), deps())
    const second = r.pushPr(1, { 'feature.js': 'v2\n' })
    const d = deps()
    const wt = await prepareWorktree(r.clone, 'origin', link(first), d)
    assert.deepEqual(wt, { path: at(r), head: second, state: 'moved', fork: false })
    assert.ok(d.logged.some((l) => l.includes(shortSha(second))), 'the newer head is logged')
    fs.writeFileSync(path.join(wt!.path, 'scratch.txt'), 'mine\n')
    const again = deps('keep')
    assert.equal((await prepareWorktree(r.clone, 'origin', link(second), again))?.state, 'current')
    assert.deepEqual(again.asked, [], 'nothing to decide')
    assert.ok(fs.existsSync(path.join(wt!.path, 'scratch.txt')))
  } finally { r.cleanup() }
})

test('edits and new commits: the question names the files and the commits; cancel, or update keeping them', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(1, { 'feature.js': 'v1\n', 'other.js': 'o\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', link(first), deps()))!.path
    const second = r.pushPr(1, { 'feature.js': 'v2\n' })
    fs.writeFileSync(path.join(wt, 'other.js'), 'my edit\n')
    fs.writeFileSync(path.join(wt, 'scratch.txt'), 'mine\n')

    const cancelled = deps(undefined)
    assert.equal(await prepareWorktree(r.clone, 'origin', link(second), cancelled), undefined)
    assert.deepEqual(cancelled.asked, [{ files: ['other.js', 'scratch.txt'], newCommits: 1, rewritten: false, from: first, to: second }])
    assert.equal(wtGit(wt, 'rev-parse', 'HEAD'), first, 'cancel: left as it was')

    const kept = await prepareWorktree(r.clone, 'origin', link(second), deps('keep'))
    assert.deepEqual(kept, { path: wt, head: second, state: 'moved', fork: false })
    assert.equal(fs.readFileSync(path.join(wt, 'feature.js'), 'utf8'), 'v2\n', 'at the new head')
    assert.equal(fs.readFileSync(path.join(wt, 'other.js'), 'utf8'), 'my edit\n', 'the edits back')
    assert.equal(wtGit(wt, 'status', '--porcelain'), 'M other.js\n?? scratch.txt', 'an untracked file comes back untracked')
    assert.throws(() => wtGit(wt, 'rev-parse', '--verify', '-q', 'refs/stash'), 'never on the stash list')
    assert.equal(wtGit(wt, 'for-each-ref', KEPT_REFS), '', 'the kept ref is gone once they are back')
  } finally { r.cleanup() }
})

test('edits are kept under our own ref, never on the clone\'s stash list; the person\'s own stash stays on top', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(1, { 'feature.js': 'v1\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', link(first), deps()))!.path
    fs.writeFileSync(path.join(r.clone, 'a.js'), 'the clone\'s own edit\n')
    r.inClone('stash', 'push', '-q', '-m', 'theirs')
    fs.writeFileSync(path.join(wt, 'feature.js'), 'mine\n')
    fs.writeFileSync(path.join(wt, 'new.txt'), 'new\n')
    const ref = keptRef(1, new Date('2026-12-10T14:19:22Z'))
    assert.equal(ref, 'refs/code-notes/kept/pr-1-20261210-141922')
    const sha = await saveEdits(wt, ref, 'code-notes: pull request #1 edits')
    assert.equal(wtGit(wt, 'status', '--porcelain'), '', 'saved and cleaned')
    assert.deepEqual(r.inClone('stash', 'list', '--format=%gs').split('\n'), ['On main: theirs'], 'the stash list as it was')
    assert.equal(r.inClone('rev-parse', ref), sha)
    assert.equal(await applyEdits(wt, sha), true)
    await dropEdits(wt, ref)
    assert.equal(fs.readFileSync(path.join(wt, 'feature.js'), 'utf8'), 'mine\n')
    assert.equal(wtGit(wt, 'status', '--porcelain'), 'M feature.js\n?? new.txt')
    // Only an untracked file: kept too.
    wtGit(wt, 'checkout', '-q', '--', 'feature.js')
    const only = await saveEdits(wt, keptRef(1, new Date()), 'x')
    assert.equal(wtGit(wt, 'status', '--porcelain'), '')
    assert.equal(await applyEdits(wt, only), true)
    assert.equal(wtGit(wt, 'status', '--porcelain'), '?? new.txt')
  } finally { r.cleanup() }
})

test('update keeping edits that conflict with the new commits: the ref stays, and the notice names it', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(1, { 'feature.js': 'v1\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', link(first), deps()))!.path
    const second = r.pushPr(1, { 'feature.js': 'v2\n' })
    fs.writeFileSync(path.join(wt, 'feature.js'), 'mine\n')
    const kept = await prepareWorktree(r.clone, 'origin', link(second), { ...deps('keep'), now: () => new Date('2026-12-10T14:19:22Z') })
    assert.deepEqual(kept?.kept, { ref: 'refs/code-notes/kept/pr-1-20261210-141922', files: ['feature.js'] }, 'the files with markers named')
    assert.throws(() => wtGit(wt, 'rev-parse', '--verify', '-q', 'refs/stash'), 'never on the stash list')
    assert.equal(openedNotice(kept!), undefined, 'a question of its own (conflictQuestion), not a line that fades')
    assert.deepEqual(conflictQuestion(['src/feature.js']), {
      message: 'Your edits conflict with the new commits in feature.js.',
      detail: 'The files have conflict markers. Your edits as they were: Restore Kept Edits….',
      open: 'Open feature.js',
    })
    assert.equal(conflictQuestion(['a.js', 'b.js']).open, 'Open the Files')
    const listed = await listKept(r.clone)
    assert.deepEqual(listed.map((k) => [k.ref, k.pr, k.at?.toISOString()]), [['refs/code-notes/kept/pr-1-20261210-141922', 1, '2026-12-10T14:19:22.000Z']])
    assert.deepEqual(await keptFiles(r.clone, listed[0].sha), ['feature.js'])
  } finally { r.cleanup() }
})

test('commits of the person\'s own in a review worktree: asked about, then kept on a branch before it moves', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(2, { 'README.md': 'v1\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', link(first, 2), deps()))!.path
    wtGit(wt, 'config', 'user.email', 'bob@example.com')
    wtGit(wt, 'config', 'user.name', 'Bob')
    fs.writeFileSync(path.join(wt, 'README.md'), 'mine\n')
    wtGit(wt, 'commit', '-qam', 'Bob: local suggestion')
    const mine = wtGit(wt, 'rev-parse', 'HEAD')
    const second = r.pushPr(2, { 'other.md': 'x\n' })
    const now = () => new Date('2026-12-10T18:12:38Z')

    const cancelled = { ...deps(undefined), now, recordedHead: async () => first }
    assert.equal(await prepareWorktree(r.clone, 'origin', link(second, 2), cancelled), undefined)
    assert.deepEqual(cancelled.asked[0].commits, [{ sha: mine, subject: 'Bob: local suggestion' }])
    assert.equal(cancelled.asked[0].branch, 'pr-2-local-20261210-1812')
    assert.deepEqual(cancelled.asked[0].files, [])
    assert.equal(wtGit(wt, 'rev-parse', 'HEAD'), mine, 'cancel: left as it was')
    const q = dirtyQuestion('hello-pr-2', cancelled.asked[0])
    assert.equal(q.message, 'hello-pr-2 has 1 commit of yours ("Bob: local suggestion").')
    assert.match(q.detail, /Update moves the worktree to the new head and keeps your commit on branch pr-2-local-20261210-1812\.$/)
    assert.equal(keepButton(cancelled.asked[0]), 'Update, Keep My Commits')

    const kept = await prepareWorktree(r.clone, 'origin', link(second, 2), { ...deps('keep'), now, recordedHead: async () => first })
    assert.deepEqual([kept?.state, kept?.head, kept?.branch], ['moved', second, 'pr-2-local-20261210-1812'])
    assert.equal(r.inClone('rev-parse', 'pr-2-local-20261210-1812'), mine, 'the commit is on a branch, not only in the reflog')
    assert.equal(openedNotice(kept!), 'Your commits are on branch pr-2-local-20261210-1812.')

    // Not known where it was put (an older record): the worktree's last checkout says.
    assert.deepEqual(await localCommits(wt, mine, second, undefined), [{ sha: mine, subject: 'Bob: local suggestion' }])
    assert.deepEqual(await localCommits(wt, second, second, first), [], 'none at the head')
  } finally { r.cleanup() }
})

test('a worktree folder that can\'t be used is said, naming it, before anything waits on it: a system folder, no permission', async () => {
  const r = prRepos()
  try {
    const sha = r.pushPr(1, { 'a.js': 'x\n' })
    assert.equal(systemFolder('/proc/no-such'), process.platform === 'win32' ? undefined : 'a system folder')
    assert.equal(systemFolder('/home/me/reviews'), undefined)
    if (process.platform !== 'win32') {
      const sys = { same: '/proc/no-such-folder', fork: '/proc/no-such-folder' }
      await assert.rejects(prepareWorktree(r.clone, 'origin', link(sha), deps(undefined, sys)),
        (e) => e instanceof PrFailure && e.kind === 'worktreeFolderBad' && e.folder === sys.same && e.why === 'a system folder')
      const locked = path.join(r.root, 'locked')
      fs.mkdirSync(locked)
      fs.chmodSync(locked, 0o500)
      const inside = path.join(locked, 'reviews')
      try {
        if (process.getuid?.() !== 0) {
          await assert.rejects(prepareWorktree(r.clone, 'origin', link(sha), deps(undefined, { same: inside, fork: inside })),
            (e) => e instanceof PrFailure && e.kind === 'worktreeFolderBad' && e.why === 'permission denied')
          assert.equal(failureMessage('worktreeFolderBad', link(sha), inside, 'permission denied'), `Couldn't create the review folder ${inside} (permission denied).`)
        }
      } finally { fs.chmodSync(locked, 0o700) }
    }
  } finally { r.cleanup() }
})

test('offline: the worktree at the link\'s head opens as it is; behind it, opens with a note; none and no commit: the failure', async () => {
  const r = prRepos()
  try {
    const first = r.pushPr(1, { 'feature.js': 'v1\n' })
    await prepareWorktree(r.clone, 'origin', link(first), deps())
    const second = r.pushPr(1, { 'feature.js': 'v2\n' })
    r.inClone('remote', 'set-url', 'origin', 'http://127.0.0.1:9/hello.git')
    const same = await prepareWorktree(r.clone, 'origin', link(first), deps())
    assert.deepEqual([same?.state, same?.offline], ['current', undefined], 'at the link\'s head: nothing missed')
    const behind = await prepareWorktree(r.clone, 'origin', link(second), deps())
    assert.deepEqual([behind?.state, behind?.offline, behind?.head], ['asIs', true, first])
    assert.equal(openedNotice(behind!), `Offline: showing ${first.slice(0, 7)}; the pull request may have moved on.`)
    await assert.rejects(prepareWorktree(r.clone, 'origin', link('e'.repeat(40), 5), deps()), (e) => e instanceof PrFailure && e.kind === 'network')
  } finally { r.cleanup() }
})

test('no such pull request, a folder that is not its worktree: failures with their kind', async () => {
  const r = prRepos()
  try {
    await assert.rejects(prepareWorktree(r.clone, 'origin', link('a'.repeat(40), 9), deps()), (e) => e instanceof PrFailure && e.kind === 'prNotFound')
    await assert.rejects(prepareWorktree(r.clone, 'nope', link('a'.repeat(40), 9), deps()), (e) => e instanceof PrFailure && e.kind === 'notGitHub')
    const sha = r.pushPr(2, { 'b.js': 'x\n' })
    fs.mkdirSync(at(r, 2), { recursive: true })
    fs.writeFileSync(path.join(at(r, 2), 'keep.txt'), 'not ours\n')
    await assert.rejects(prepareWorktree(r.clone, 'origin', link(sha, 2), deps()), (e) => e instanceof PrFailure && e.kind === 'worktreeFolderTaken' && e.folder === at(r, 2))
    assert.ok(fs.existsSync(path.join(at(r, 2), 'keep.txt')), 'left alone')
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

test('the question\'s words: the files (3 named), the new commits or the force-push', () => {
  assert.equal(fileList(['src/a.js']), 'a.js')
  assert.equal(fileList(['a', 'b']), 'a and b')
  assert.equal(fileList(['a', 'b', 'c', 'd', 'e']), 'a, b, c and 2 more')
  const from = 'a'.repeat(40), to = 'b'.repeat(40)
  const q = dirtyQuestion('hello-pr-1', { files: ['test/refunds.test.js'], newCommits: 2, rewritten: false, from, to })
  assert.equal(q.message, 'hello-pr-1 has 1 edited file: refunds.test.js.')
  assert.equal(q.detail, 'The pull request has 2 new commits (aaaaaaa → bbbbbbb). Update moves the worktree to the new head and puts your edits back.')
  assert.equal(dirtyQuestion('x', { files: ['a', 'b'], rewritten: true, from, to }).detail,
    'The pull request was force-pushed (aaaaaaa → bbbbbbb). Update moves the worktree to the new head and puts your edits back.')
})

test('offline, a cold open is not called a fork: the clone saw the branch at that head; else unknown, asked again online', async () => {
  const r = prRepos()
  const forks = path.join(r.root, 'forks')
  try {
    const folders = { same: worktreesFolder(r.clone), fork: forks }
    r.upstream.git('checkout', '-q', '-b', 'docs/typos')
    r.upstream.commit('typos', { 'README.md': 'fixed\n' })
    const head = r.upstream.git('rev-parse', 'HEAD')
    r.upstream.git('update-ref', 'refs/pull/2/head', head)
    r.upstream.git('update-ref', 'refs/pull/3/head', head)
    r.upstream.git('checkout', '-q', 'main')
    r.inClone('fetch', '-q', 'origin', 'docs/typos:refs/remotes/origin/docs/typos')
    const url = r.inClone('remote', 'get-url', 'origin')
    r.inClone('remote', 'set-url', 'origin', 'http://127.0.0.1:9/hello.git')
    const seen = await prepareWorktree(r.clone, 'origin', link(head, 2, 'docs/typos'), deps(undefined, folders))
    assert.deepEqual([seen?.fork, path.dirname(seen!.path)], [false, worktreesFolder(r.clone)], 'the clone saw the branch at that head')
    const unknown = await prepareWorktree(r.clone, 'origin', link(head, 3, 'docs/other'), deps(undefined, folders))
    assert.deepEqual([unknown?.fork, path.dirname(unknown!.path)], [undefined, forks], 'unknown: no fork, but the safe folder')
    r.inClone('remote', 'set-url', 'origin', url)
    r.upstream.git('branch', 'docs/other', head)
    const online = await prepareWorktree(r.clone, 'origin', link(head, 3, 'docs/other'), deps(undefined, folders))
    assert.equal(online?.fork, false, 'online: asked again')
  } finally { r.cleanup() }
})

test('an existing worktree is found wherever it is: the folder setting changed since, or the link spells the repository in another case', async () => {
  const r = prRepos()
  try {
    const sha = r.pushPr(3, { 'feature.js': 'v1\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', link(sha, 3), deps()))!.path
    const moved = { same: path.join(r.root, 'reviews'), fork: path.join(r.root, 'reviews') }
    const again = await prepareWorktree(r.clone, 'origin', link(sha, 3), deps(undefined, moved))
    assert.deepEqual([again?.path, again?.state], [wt, 'current'], 'the setting applies to new worktrees only')
    const upper = await prepareWorktree(r.clone, 'origin', { ...link(sha, 3), repo: 'Octo/Hello' }, deps())
    assert.equal(upper?.path, wt, 'one worktree per pull request, whatever the case')
    assert.equal(wtGit(r.clone, 'worktree', 'list').split('\n').length, 2)
  } finally { r.cleanup() }
})

test('depsMissing: a manifest without its installed folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-deps-'))
  try {
    assert.equal(depsMissing(dir), false, 'no manifest: nothing to install')
    fs.writeFileSync(path.join(dir, 'package.json'), '{}')
    assert.equal(depsMissing(dir), true)
    fs.mkdirSync(path.join(dir, 'node_modules'))
    assert.equal(depsMissing(dir), false)
    fs.writeFileSync(path.join(dir, 'pyproject.toml'), '')
    assert.equal(depsMissing(dir), true, 'one of several missing')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('depsMissing: a monorepo\'s manifests up to 2 folders down (services/api/package.json); deeper, hidden or installed ones don\'t count', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-deps-'))
  const put = (rel: string) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), '{}') }
  try {
    put('a/b/c/package.json')
    put('.github/x/package.json')
    put('node_modules/dep/package.json')
    assert.equal(depsMissing(dir), false, 'too deep, hidden, or a dependency\'s own')
    put('services/api/package.json')
    assert.equal(depsMissing(dir), true)
    fs.mkdirSync(path.join(dir, 'services/api/node_modules'))
    assert.equal(depsMissing(dir), false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a link seconds after a push: GitHub\'s pull ref lags, the link\'s newer commit is fetched itself and opened (no fork)', async () => {
  const r = prRepos()
  const forks = path.join(r.root, 'forks')
  try {
    const folders = { same: worktreesFolder(r.clone), fork: forks }
    r.upstream.git('checkout', '-q', '-b', 'feat/lag')
    r.upstream.commit('one', { 'a.js': 'one\n' })
    const older = r.upstream.git('rev-parse', 'HEAD')
    r.upstream.git('update-ref', 'refs/pull/5/head', older)
    r.upstream.commit('two', { 'a.js': 'two\n' })
    const newer = r.upstream.git('rev-parse', 'HEAD')
    r.upstream.git('checkout', '-q', 'main')
    const d = { ...deps(undefined, folders) }
    const wt = await prepareWorktree(r.clone, 'origin', link(newer, 5, 'feat/lag'), d)
    assert.deepEqual([wt?.head, wt?.fork], [newer, false])
    assert.match(d.logged.join('\n'), /hasn't moved its pull ref yet: opening the link's newer commit/)
    // A link whose commit is no part of the pull request (an old or edited link): its current head, said so.
    const made = await prepareWorktree(r.clone, 'origin', link(`${'0'.repeat(39)}1`, 5, 'feat/lag'), d)
    assert.equal(made?.head, older)
    assert.match(d.logged.join('\n'), /isn't part of pull request #5: opening its current head/)
  } finally { r.cleanup() }
})

test('no branch in the link (Open Pull Request… without GitHub): unknown is not a fork; a branch at the head means the same repository', async () => {
  const r = prRepos()
  const forks = path.join(r.root, 'forks')
  try {
    const folders = { same: worktreesFolder(r.clone), fork: forks }
    r.upstream.git('checkout', '-q', '-b', 'feature/refunds')
    r.upstream.commit('refunds', { 'r.js': 'r\n' })
    const head = r.upstream.git('rev-parse', 'HEAD')
    r.upstream.git('update-ref', 'refs/pull/1/head', head)
    r.upstream.git('checkout', '-q', 'main')
    const same = await prepareWorktree(r.clone, 'origin', link(head, 1), deps(undefined, folders))
    assert.deepEqual([same?.fork, path.dirname(same!.path)], [false, worktreesFolder(r.clone)], 'beside the clone, no fork warning')
    const elsewhere = r.pushPr(2, { 'f.js': 'fork\n' })
    const unknown = await prepareWorktree(r.clone, 'origin', link(elsewhere, 2), deps(undefined, folders))
    assert.deepEqual([unknown?.fork, path.dirname(unknown!.path)], [undefined, forks], 'unknown: never called a fork, the safe folder')
    // GitHub's word wins over git's: a same-repository pull request whose branch git can't see.
    r.upstream.git('update-ref', 'refs/pull/3/head', elsewhere)
    const told = await prepareWorktree(r.clone, 'origin', link(elsewhere, 3, 'patch-1'), { ...deps(undefined, folders), github: { fork: false } })
    assert.equal(told?.fork, false)
  } finally { r.cleanup() }
})

test('kept names: one stamp, read back as written', () => {
  const at = new Date('2026-12-10T14:19:22Z')
  assert.equal(stamp(at), '20261210-141922')
  assert.equal(parseStamp(stamp(at))?.toISOString(), at.toISOString(), 'round trip')
  assert.equal(keptRef(3, at), 'refs/code-notes/kept/pr-3-20261210-141922')
  assert.equal(keptBranch(3, at), 'pr-3-local-20261210-1419', 'the branch: to the minute')
  assert.equal(parseStamp('20261210-1419'), undefined)
})
