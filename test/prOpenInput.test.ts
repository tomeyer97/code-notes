// What "Open Pull Request…" is given (src/prs/open/openPrInput.ts) and what GitHub's API tells it (src/prs/prInfo.ts):
// a number of the open folder's repository, or a pull request's link; the head, branch and author for its link.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPrInput } from '../src/prs/open/openPrInput'
import { linkWithGitHub, readPrInfo, recordedInfo } from '../src/prs/prInfo'

const HERE = { host: 'github.com', repo: 'octo/shop' }

test('a number of the open folder\'s repository, or a link (anything after the number ignored)', () => {
  assert.deepEqual(readPrInput('42', HERE), { ...HERE, pr: 42 })
  assert.deepEqual(readPrInput(' #7 ', HERE), { ...HERE, pr: 7 })
  assert.deepEqual(readPrInput('https://github.com/Octo/Other/pull/3/files', HERE), { host: 'github.com', repo: 'Octo/Other', pr: 3 })
  assert.deepEqual(readPrInput('https://git.example.com/a/b/pull/9#discussion'), { host: 'git.example.com', repo: 'a/b', pr: 9 })
  assert.match(readPrInput('42') as string, /Open a clone of the repository first/)
  assert.match(readPrInput('#0', HERE) as string, /A number \(42 or #42\)/)
  assert.equal(readPrInput('https://github.com/octo/shop/issues/3', HERE), 'That\'s a link to octo/shop, not to a pull request.')
})

test('a link typed without https://, or with www.: the same pull request', () => {
  assert.deepEqual(readPrInput('github.com/octo/shop/pull/2'), { host: 'github.com', repo: 'octo/shop', pr: 2 })
  assert.deepEqual(readPrInput('www.github.com/Octo/Shop/pull/3/commits/0045f29a'), { host: 'github.com', repo: 'Octo/Shop', pr: 3 })
  assert.deepEqual(readPrInput('https://www.github.com/octo/shop/pull/4'), { host: 'github.com', repo: 'octo/shop', pr: 4 })
  assert.match(readPrInput('octo/shop/pull/2', HERE) as string, /A number/, 'no host: not a link')
})

test('GitHub\'s pull request: the head commit, branch and author too; the record keeps only title, state and base', () => {
  const sha = 'a'.repeat(40)
  const info = readPrInfo({ title: ' Refunds ', state: 'open', base: { ref: 'main' }, head: { ref: 'feat/x', sha }, user: { login: 'ann' } })
  assert.deepEqual(info, { title: 'Refunds', state: 'open', base: 'main', head: sha, branch: 'feat/x', author: 'ann' })
  assert.deepEqual(recordedInfo(info), { title: 'Refunds', state: 'open', base: 'main' })
  assert.equal(readPrInfo({ head: { sha: 'nope' } }).head, undefined)
})

test('GitHub\'s data wins over the link\'s (hints only): head, branches, author; and it tells a fork', () => {
  const sha = 'a'.repeat(40), newer = 'b'.repeat(40)
  const l = { repo: 'octo/hello', pr: 1, head: sha, branch: 'feature/x', base: 'main', author: 'ann', host: 'github.com' }
  const info = readPrInfo({ head: { ref: 'dependabot/npm/dev', sha: newer, repo: { full_name: 'octo/hello' } }, base: { ref: 'main', repo: { full_name: 'Octo/Hello' } }, user: { login: 'dependabot[bot]' } })
  assert.equal(info.fork, false)
  const r = linkWithGitHub(l, info)
  assert.deepEqual([r.link.head, r.link.branch, r.link.base, r.link.author], [newer, 'dependabot/npm/dev', 'main', 'dependabot[bot]'])
  assert.deepEqual(r.changed, [`head ${sha} → ${newer}`, 'branch feature/x → dependabot/npm/dev', 'author ann → dependabot[bot]'])
  assert.deepEqual(linkWithGitHub(l, undefined), { link: l, changed: [] }, 'offline: the link as it is')
  assert.equal(readPrInfo({ head: { repo: { full_name: 'bob/hello' } }, base: { repo: { full_name: 'octo/hello' } } }).fork, true)
  assert.equal(readPrInfo({ head: { repo: null }, base: { repo: { full_name: 'octo/hello' } } }).fork, true, 'a deleted fork')
  assert.equal(readPrInfo({ head: { sha } }).fork, undefined)
  assert.equal(linkWithGitHub(l, { branch: '-evil' }).link.branch, 'feature/x', 'a value the link rules refuse is not taken')
})
