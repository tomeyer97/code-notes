import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { inspectClone } from '../src/prs/open/cloneGit'
import { cloneKey, cloneParent, findClone, locateRefusal, type CloneSources } from '../src/prs/open/clones'
import type { CloneInfo } from '../src/prs/open/cloneGit'
import type { PrLink } from '../src/core/prLink'
import { prepareWorktree } from '../src/prs/open/prepareWorktree'
import { prRepos } from './helpers/prRepo'

const L: PrLink = { repo: 'octo/hello', pr: 1, head: 'a'.repeat(40), host: 'github.com' }
const HELLO = (name = 'origin') => ({ name, url: 'git@github.com:Octo/Hello.git' })
const OTHER = { name: 'origin', url: 'https://github.com/octo/other' }

/** Fake sources: folders and what git says about them, a remembered map, an answer; what happened is recorded. */
function sources(o: { open?: string[]; clones?: Record<string, CloneInfo>; remembered?: Record<string, string>; answer?: string; reviewed?: string[] }) {
  const remembered = { ...(o.remembered ?? {}) }
  const calls: string[] = []
  const src: CloneSources = {
    openFolders: () => o.open ?? [],
    inspect: async (d) => o.clones?.[d],
    remembered: (k) => remembered[k],
    remember: async (k, d) => { calls.push(`remember ${d}`); remembered[k] = d },
    ask: async () => { calls.push('ask'); return o.answer },
    ...(o.reviewed ? { reviewed: async () => o.reviewed ?? [] } : {}),
  }
  return { src, calls, remembered }
}

test('an open folder with the repository as a remote comes first (its clone, its remote)', async () => {
  const s = sources({
    open: ['/w/other', '/w/hello/src'],
    clones: { '/w/other': { root: '/w/other', remotes: [OTHER] }, '/w/hello/src': { root: '/w/hello', remotes: [HELLO('upstream')] }, '/r/hello': { root: '/r/hello', remotes: [HELLO()] } },
    remembered: { 'github.com/octo/hello': '/r/hello' },
  })
  assert.deepEqual(await findClone(L, s.src), { dir: '/w/hello', remote: 'upstream', from: 'open', repo: 'Octo/Hello' }, 'with the remote\'s spelling of the name')
  assert.deepEqual(s.calls, ['remember /w/hello'], 'never asked; remembered for next time')
})

test('then the remembered clone, if it is still a clone with that remote', async () => {
  const ok = sources({ open: ['/w/other'], clones: { '/w/other': { root: '/w/other', remotes: [OTHER] }, '/r/hello': { root: '/r/hello', remotes: [HELLO()] } }, remembered: { 'github.com/octo/hello': '/r/hello' } })
  assert.deepEqual(await findClone(L, ok.src), { dir: '/r/hello', remote: 'origin', from: 'remembered', repo: 'Octo/Hello' })
  assert.deepEqual(ok.calls, [], 'nothing asked, nothing to remember again')

  const gone = sources({ remembered: { 'github.com/octo/hello': '/r/deleted' }, answer: '/n/hello', clones: { '/n/hello': { root: '/n/hello', remotes: [HELLO()] } } })
  assert.deepEqual(await findClone(L, gone.src), { dir: '/n/hello', remote: 'origin', from: 'asked', repo: 'Octo/Hello' })
  assert.deepEqual(gone.calls, ['ask', 'remember /n/hello'])
  assert.equal(gone.remembered['github.com/octo/hello'], '/n/hello', 'the answer is remembered')

  const repointed = sources({ remembered: { 'github.com/octo/hello': '/r/hello' }, clones: { '/r/hello': { root: '/r/hello', remotes: [OTHER] } } })
  assert.equal(await findClone(L, repointed.src), undefined, 'its remote changed: asked, and the person cancelled')
  assert.deepEqual(repointed.calls, ['ask'])
})

test('a review worktree the pull request has already comes first: its clone, whichever clone is open (nothing remembered)', async () => {
  const s = sources({
    reviewed: ['/gone/shop-pr-1', '/wt/hello-pr-1'],
    open: ['/w/second'],
    clones: { '/wt/hello-pr-1': { root: '/w/first', remotes: [HELLO()] }, '/w/second': { root: '/w/second', remotes: [HELLO()] } },
  })
  assert.deepEqual(await findClone(L, s.src), { dir: '/w/first', remote: 'origin', from: 'review', repo: 'Octo/Hello' })
  assert.deepEqual(s.calls, [], 'the open clone stays the one remembered')
  const none = sources({ reviewed: ['/x/not-a-clone'], open: ['/w/second'], clones: { '/w/second': { root: '/w/second', remotes: [HELLO()] } } })
  assert.equal((await findClone(L, none.src))?.from, 'open', 'a folder that is no worktree any more: on to the open folders')
})

test('nothing known: the person is asked; cancelling opens nothing', async () => {
  const s = sources({ open: [] })
  assert.equal(await findClone(L, s.src), undefined)
  assert.deepEqual(s.calls, ['ask'])
})

test('a located folder without the repository as a remote is refused, saying why', () => {
  assert.equal(locateRefusal('/x', undefined, L), "/x isn't a git clone.")
  assert.equal(locateRefusal('/x', { root: '/x', remotes: [] }, L), "/x isn't a clone of octo/hello.", 'names the folder, says it once')
  assert.match(locateRefusal('/x', { root: '/x', remotes: [{ name: 'origin', url: 'https://u:secret@gitlab.com/octo/hello' }] }, L)!, /Its remotes: origin \(https:\/\/gitlab\.com\/octo\/hello\)/)
  assert.ok(!locateRefusal('/x', { root: '/x', remotes: [{ name: 'origin', url: 'https://u:secret@gitlab.com/octo/hello' }] }, L)!.includes('secret'))
  assert.equal(locateRefusal('/x', { root: '/x', remotes: [HELLO()] }, L), undefined)
  assert.equal(locateRefusal('/x', { root: '/x', remotes: [] }, { ...L, host: 'git.example.com' }), "/x isn't a clone of git.example.com/octo/hello.", 'another host is named')
  assert.equal(cloneParent(['/src/a', '/src/b', '/tmp/c']), '/src', 'where most clones are')
  assert.equal(cloneParent([], '/home/me/code'), '/home/me/code', 'else git.defaultCloneDirectory')
  assert.equal(cloneParent([]), undefined)
  assert.equal(cloneKey({ host: 'github.com', repo: 'Octo/Hello' }), 'github.com/octo/hello')
})

test('git: a clone, a folder in it and its pull request worktree all name the clone and its remotes', async () => {
  const r = prRepos()
  try {
    r.inClone('remote', 'add', 'gh', 'git@github.com:octo/hello.git')
    const sha = r.pushPr(1, { 'f.js': 'x\n' })
    const wt = (await prepareWorktree(r.clone, 'origin', { ...L, head: sha }, { askDirty: async () => undefined, log: () => undefined }))!.path
    for (const dir of [r.clone, path.join(r.clone, '.git', '..'), wt]) {
      const info = await inspectClone(dir)
      assert.equal(info?.root, fs.realpathSync(r.clone), dir)
      assert.deepEqual(info?.remotes.map((x) => x.name).sort(), ['gh', 'origin'])
    }
    assert.equal(await inspectClone(r.root), undefined, 'not a clone')
    assert.equal(await inspectClone(path.join(r.root, 'missing')), undefined)
  } finally { r.cleanup() }
})
