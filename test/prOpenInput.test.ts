// What "Open Pull Request…" is given (src/prs/open/openPrInput.ts) and what GitHub's API tells it (src/prs/prInfo.ts):
// a number of the open folder's repository, or a pull request's link; the head, branch and author for its link.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPrInput } from '../src/prs/open/openPrInput'
import { readPrInfo, recordedInfo } from '../src/prs/prInfo'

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
