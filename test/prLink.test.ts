import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePrLink, prLinkQuery, prLinkUri, prRedirectUrl, type PrLink } from '../src/core/prLink'

const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const FULL: PrLink = { repo: 'octo-org/my.repo', pr: 42, head: SHA, branch: 'feat/x-1', base: 'main', author: 'someone', host: 'github.com' }

test('a link round-trips: built, parsed back the same (the default host left out of the link)', () => {
  assert.deepEqual(parsePrLink(prLinkQuery(FULL)), { ok: true, link: FULL })
  assert.ok(!prLinkQuery(FULL).includes('host='))
  const enterprise = { ...FULL, host: 'git.example.com' }
  assert.deepEqual(parsePrLink(prLinkQuery(enterprise)), { ok: true, link: enterprise })
  assert.equal(prLinkUri(FULL), `vscode://tomeyer97.code-notes/pr?${prLinkQuery(FULL)}`)
})

test('only repo, pr and head are needed; github.com is the host then', () => {
  assert.deepEqual(parsePrLink(`repo=o/r&pr=7&head=${SHA}`), { ok: true, link: { repo: 'o/r', pr: 7, head: SHA, host: 'github.com' } })
  assert.deepEqual(parsePrLink(`repo=o/r&pr=7&head=${SHA}&branch=&author=`), { ok: true, link: { repo: 'o/r', pr: 7, head: SHA, host: 'github.com' } }, 'empty optional values are none')
})

test('the redirect URL carries the whole link; the page echoes it back as url=, which is ignored', () => {
  const redirect = prRedirectUrl(FULL)
  assert.ok(redirect.startsWith('https://vscode.dev/redirect?url='))
  const forwarded = new URL(redirect).searchParams.get('url')!
  assert.equal(forwarded, prLinkUri(FULL))
  // What the page answers: Location: vscode://…/pr?<params>&url=<the whole link again>
  const echoed = `${prLinkQuery(FULL)}&url=${encodeURIComponent(forwarded)}`
  assert.deepEqual(parsePrLink(echoed), { ok: true, link: FULL })
})

test('unknown parameters are ignored', () => {
  assert.deepEqual(parsePrLink(`repo=o/r&pr=1&head=${SHA}&utm_source=mail&x=../../etc`).ok, true)
})

test('a bad or missing value is a typed error naming the parameter, never a throw', () => {
  const bad = (q: string) => { const r = parsePrLink(q); return r.ok ? 'ok' : `${r.error.param} ${r.error.reason}` }
  const rest = `pr=1&head=${SHA}`
  assert.equal(bad(rest), 'repo missing')
  for (const repo of ['o', 'o/r/x', '-o/r', 'o/..', 'o/r;rm', 'o/r name', '../r', 'o/']) assert.equal(bad(`repo=${encodeURIComponent(repo)}&${rest}`), 'repo invalid', repo)
  for (const pr of ['0', '-1', '1.5', '01', 'abc', '12345678901']) assert.equal(bad(`repo=o/r&pr=${pr}&head=${SHA}`), 'pr invalid', pr)
  assert.equal(bad(`repo=o/r&pr=&head=${SHA}`), 'pr missing')
  for (const head of ['abc', SHA.toUpperCase(), `${SHA}0`, '--upload-pack=x', 'HEAD']) assert.equal(bad(`repo=o/r&pr=1&head=${encodeURIComponent(head)}`), 'head invalid', head)
  assert.equal(bad('repo=o/r&pr=1'), 'head missing')
  for (const branch of ['-x', 'a..b', 'a b', 'a~1', 'x.lock', '.hidden', 'a//b']) assert.equal(bad(`repo=o/r&${rest}&branch=${encodeURIComponent(branch)}`), 'branch invalid', branch)
  assert.equal(bad(`repo=o/r&${rest}&author=a%20b`), 'author invalid')
  assert.equal(bad(`repo=o/r&${rest}&host=evil.com/x`), 'host invalid')
  assert.doesNotThrow(() => parsePrLink('%%%&&&==='))
})

test('a bot is an author; a 64-character sha is a head; the host is lower case', () => {
  const r = parsePrLink(`repo=o/r&pr=1&head=${'a'.repeat(64)}&author=github-actions%5Bbot%5D&host=GitHub.com`)
  assert.ok(r.ok)
  assert.equal(r.link.author, 'github-actions[bot]')
  assert.equal(r.link.host, 'github.com')
})
