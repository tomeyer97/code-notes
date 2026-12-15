import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brokenLinkMessage, failureMessage, failureOfGit, prLabel, type PrFailureKind } from '../src/core/prFailure'
import { brokenLinkReason, namesHost, prWebUrl, repoLabel } from '../src/core/prLink'

const L = { pr: 42, repo: 'octo/hello', host: 'github.com' }

test('git\'s error output is read as the failure it points at', () => {
  const cases: [string, PrFailureKind][] = [
    ["fatal: couldn't find remote ref pull/42/head", 'prNotFound'],
    ["fatal: unable to access 'https://github.com/octo/hello/': Could not resolve host: github.com", 'network'],
    ['ssh: connect to host github.com port 22: Network is unreachable\nfatal: Could not read from remote repository.', 'network'],
    ['fatal: unable to access: Connection timed out after 300000 milliseconds', 'network'],
    ['git timed out', 'network'],
    ["remote: Repository not found.\nfatal: repository 'https://github.com/octo/nope.git/' not found", 'repoNotFound'],
    ["fatal: 'upstream' does not appear to be a git repository", 'notGitHub'],
    ['fatal: something else entirely', 'git'],
  ]
  for (const [err, kind] of cases) assert.equal(failureOfGit(err), kind, err)
  assert.equal(failureOfGit('', true), 'gitMissing')
})

test('each failure is one message: what failed and what to do, no git output', () => {
  const kinds: PrFailureKind[] = ['gitMissing', 'network', 'prNotFound', 'repoNotFound', 'notGitHub', 'cloneTargetExists', 'worktreeFolderTaken', 'git']
  const messages = kinds.map((k) => failureMessage(k, L))
  for (const m of messages.filter((x) => !/not found in/.test(x))) {
    assert.ok(m.startsWith("Couldn't open pull request #42 of octo/hello: "), m)
    assert.ok(!/fatal:|remote:|\n/.test(m), m)
    assert.equal(m.split('. ').length >= 2, true, `what failed, then what to do: ${m}`)
  }
  assert.equal(new Set(messages).size, kinds.length, 'each its own words')
  assert.match(failureMessage('network', L), /github\.com could not be reached.*network/)
  assert.equal(failureMessage('prNotFound', L), 'Pull request #42 not found in octo/hello, or no access.', 'short: a toast cuts a long line off')
  assert.match(failureMessage('gitMissing', L), /git is not installed/)
  assert.match(failureMessage('notGitHub', L), /not octo\/hello on github\.com/)
  assert.match(failureMessage('worktreeFolderTaken', L, '/src/hello.worktrees/hello-pr-42'), /its worktree folder \(\/src\/hello\.worktrees\/hello-pr-42\) holds something else/, 'the real folder')
})

test('a broken link names the parameter', () => {
  assert.equal(brokenLinkMessage({ param: 'pr', reason: 'invalid' }), 'This pull request link can\'t be opened: its "pr" is invalid. Copy the link again from the pull request.')
})

test('a host other than github.com is named wherever the pull request is (a look-alike repository on a stranger\'s server)', () => {
  assert.equal(prLabel(L), `#${L.pr} of ${L.repo}`)
  const other = { ...L, host: 'example.com' }
  assert.equal(prLabel(other), `#${L.pr} of example.com/${L.repo}`)
  assert.ok(failureMessage('network', other).startsWith(`Couldn't open pull request #${L.pr} of example.com/${L.repo}`))
})

test('one rule names the host (any but github.com): the label, the repository, a broken link\'s reason', () => {
  const gh = { pr: 4, repo: 'o/n', host: 'github.com' }, other = { ...gh, host: 'git.example.com' }
  assert.deepEqual([namesHost(gh), namesHost(other)], [false, true])
  assert.deepEqual([repoLabel(gh), repoLabel(other)], ['o/n', 'git.example.com/o/n'])
  assert.equal(failureMessage('prNotFound', other), 'Pull request #4 not found in git.example.com/o/n, or no access.')
  assert.equal(prWebUrl(other), 'https://git.example.com/o/n/pull/4')
  assert.equal(brokenLinkReason({ param: 'head', reason: 'missing' }), 'its "head" is missing')
})
