import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PARITY_CASES } from './prLinkCases'
import { OPEN_PAGE, parsePrFragment, parsePrLink, prLinkQuery, prLinkUri, prOpenUrl, validOpenPage, type PrLink } from '../src/core/prLink'

const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const FULL: PrLink = { repo: 'octo-org/my.repo', pr: 42, head: SHA, branch: 'feat/x-1', base: 'main', author: 'someone', host: 'github.com' }

test('a link round-trips: built, parsed back the same (the default host left out of the link)', () => {
  assert.deepEqual(parsePrLink(prLinkQuery(FULL)), { ok: true, link: FULL })
  assert.ok(!prLinkQuery(FULL).includes('host='))
  const enterprise = { ...FULL, host: 'git.example.com' }
  assert.deepEqual(parsePrLink(prLinkQuery(enterprise)), { ok: true, link: enterprise })
  assert.equal(prLinkUri(FULL), `vscode://tomeyer97.code-journeys/pr?${prLinkQuery(FULL)}`)
})

test('only repo, pr and head are needed; github.com is the host then', () => {
  assert.deepEqual(parsePrLink(`repo=o/r&pr=7&head=${SHA}`), { ok: true, link: { repo: 'o/r', pr: 7, head: SHA, host: 'github.com' } })
  assert.deepEqual(parsePrLink(`repo=o/r&pr=7&head=${SHA}&branch=&author=`), { ok: true, link: { repo: 'o/r', pr: 7, head: SHA, host: 'github.com' } }, 'empty optional values are none')
})

test('the open page link carries the whole link in its fragment; the page reads it back the same', () => {
  const url = prOpenUrl(FULL)
  assert.equal(url, `https://tomeyer97.github.io/code-notes/open/#${prLinkQuery(FULL)}`)
  const u = new URL(url)
  assert.equal(u.search, '', 'no query: the values never reach the page\'s server')
  assert.deepEqual(parsePrFragment(u.hash), { ok: true, link: FULL })
  assert.equal(prOpenUrl(FULL, 'https://tours.example.com/open/'), `https://tours.example.com/open/#${prLinkQuery(FULL)}`)
})

test('an old comment\'s link still opens: vscode.dev/redirect answered vscode://…/pr?<params>&url=<the whole link again>', () => {
  const old = `https://vscode.dev/redirect?url=${encodeURIComponent(prLinkUri(FULL))}`
  const forwarded = new URL(old).searchParams.get('url')!
  assert.equal(forwarded, prLinkUri(FULL))
  const echoed = `${prLinkQuery(FULL)}&url=${encodeURIComponent(forwarded)}`
  assert.deepEqual(parsePrLink(echoed), { ok: true, link: FULL })
})

test('the open page\'s fragment is read by the very rules of the link: the same answer for every case', () => {
  for (const q of PARITY_CASES) {
    assert.deepEqual(parsePrFragment(`#${q}`), parsePrLink(q), q)
    assert.deepEqual(parsePrFragment(q), parsePrLink(q), `${q} (no #)`)
  }
})

test('open-page: https only, no user name or password, no fragment of its own', () => {
  assert.equal(validOpenPage(OPEN_PAGE), OPEN_PAGE)
  assert.equal(validOpenPage('https://tours.example.com/open/'), 'https://tours.example.com/open/')
  assert.equal(validOpenPage('https://tours.example.com:8443/x/open.html?v=1'), 'https://tours.example.com:8443/x/open.html?v=1')
  for (const bad of ['http://tours.example.com/open/', 'javascript:alert(1)//', 'vscode://tomeyer97.code-journeys/pr', 'data:text/html,x',
    'https://user:pw@tours.example.com/', 'https://tours.example.com/open/#', 'https://tours.example.com/#x', 'tours.example.com', '', 'https://']) {
    assert.equal(validOpenPage(bad), undefined, bad)
  }
})

test('unknown parameters are ignored', () => {
  assert.deepEqual(parsePrLink(`repo=o/r&pr=1&head=${SHA}&utm_source=mail&x=../../etc`).ok, true)
})

test('a bad or missing value is a typed error naming the parameter, never a throw', () => {
  const bad = (q: string) => { const r = parsePrLink(q); return r.ok ? 'ok' : `${r.error.param} ${r.error.reason}` }
  const rest = `pr=1&head=${SHA}`
  assert.equal(bad(rest), 'repo missing')
  for (const repo of ['o', 'o/r/x', '-o/r', 'o/..', 'o/.git', 'o/.GIT', 'o/r;rm', 'o/r name', '../r', 'o/']) assert.equal(bad(`repo=${encodeURIComponent(repo)}&${rest}`), 'repo invalid', repo)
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

test('one commit check and one short form for every PR tours module', async () => {
  const { isCommitSha, shortSha } = await import('../src/core/prLink')
  assert.equal(isCommitSha('a'.repeat(40)), true)
  assert.equal(isCommitSha('a'.repeat(64)), true)
  assert.equal(isCommitSha('A'.repeat(40)), false)
  assert.equal(isCommitSha('a'.repeat(12)), false)
  assert.equal(shortSha('0123456789abcdef'), '0123456')
})
