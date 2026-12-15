import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRemotes, remoteFor, remoteIs, remoteRepo, shownUrl } from '../src/core/gitRemote'

test('a remote URL in each form names its host and repository', () => {
  for (const url of [
    'https://github.com/Owner/Repo.git', 'https://github.com/Owner/Repo', 'https://github.com/Owner/Repo/',
    'https://user:tok@github.com/Owner/Repo.git', 'http://github.com/Owner/Repo',
    'git@github.com:Owner/Repo.git', 'git@github.com:Owner/Repo', 'github.com:Owner/Repo.git',
    'ssh://git@github.com/Owner/Repo.git', 'ssh://git@GitHub.com:22/Owner/Repo', 'git://github.com/Owner/Repo.git',
  ]) assert.deepEqual(remoteRepo(url), { host: 'github.com', repo: 'Owner/Repo' }, url)
})

test('local paths and other shapes are no remote of a repository', () => {
  for (const url of ['/srv/git/repo.git', '../other', 'C:\\repos\\x', 'C:/repos/x', 'https://github.com/only-owner', 'https://github.com/a/b/c', ''])
    assert.equal(remoteRepo(url), undefined, url)
})

test('matching: host and owner/name in any case, the .git suffix and the port ignored', () => {
  assert.ok(remoteIs('git@github.com:octo/Hello.git', 'github.com', 'Octo/hello'))
  assert.ok(remoteIs('https://GITHUB.COM/octo/hello', 'github.com', 'octo/hello'))
  assert.ok(remoteIs('ssh://git@git.example.com:2222/octo/hello.git', 'git.example.com:2222', 'octo/hello'))
  assert.ok(!remoteIs('https://gitlab.com/octo/hello', 'github.com', 'octo/hello'), 'another host')
  assert.ok(!remoteIs('https://github.com/octo/hello-world', 'github.com', 'octo/hello'), 'another name')
  assert.ok(!remoteIs('https://github.com/fork/hello', 'github.com', 'octo/hello'), 'a fork is another repository')
})

test('git remote -v: each remote once; origin preferred when several are the repository', () => {
  const remotes = parseRemotes([
    'fork\tgit@github.com:me/hello.git (fetch)', 'fork\tgit@github.com:me/hello.git (push)',
    'upstream\thttps://github.com/octo/hello (fetch)', 'upstream\thttps://github.com/octo/hello (push)',
    'origin\tgit@github.com:octo/hello.git (fetch)', 'origin\tno_push (push)',
  ].join('\n'))
  assert.deepEqual(remotes.map((r) => r.name), ['fork', 'upstream', 'origin'])
  assert.equal(remoteFor(remotes, 'github.com', 'octo/hello')?.name, 'origin')
  assert.equal(remoteFor(remotes.filter((r) => r.name !== 'origin'), 'github.com', 'octo/hello')?.name, 'upstream')
  assert.equal(remoteFor(remotes, 'github.com', 'other/x'), undefined)
})

test('a URL shown or logged has no user or token', () => {
  assert.equal(shownUrl('https://user:tok@github.com/o/r.git'), 'https://github.com/o/r.git')
  assert.equal(shownUrl('git@github.com:o/r.git'), 'git@github.com:o/r.git')
})
