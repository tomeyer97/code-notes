// `pr-tour comment` against a fake GitHub API (helpers/prTour.mjs): one comment, created then updated in place, never
// a second one; the tour's status from the check file or the shared tour file; the journeys on the changed lines;
// and a refused call: exit 2 with one line, the comment untouched.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, fakePrApi, HEAD, OLD, prEnv, prTourCli, runComment } from './helpers/prTour.mjs'
import { JOURNEYS, PR_FILES, tour } from './helpers/prTourRepo.mjs'

const cli = await prTourCli()
const log = (r) => r.lines.join('\n')
const lines = (body) => body.split('\n')

test('the first run creates the comment; the next updates it in place, never a second one', async () => {
  const api = await fakePrApi({ comments: [{ id: 1, body: 'LGTM' }] })
  try {
    const r = await runComment(cli, prEnv(api.url))
    assert.equal(r.code, cli.EXIT.ok, log(r))
    assert.deepEqual(r.lines, ['PR tour comment created on #5.'])
    assert.equal(api.comments.length, 2)
    assert.ok(api.comments[1].body.includes(cli.MARKER))
    assert.equal(api.calls.find((c) => c.method === 'POST').headers.authorization, 'Bearer t')

    const again = await runComment(cli, prEnv(api.url))
    assert.deepEqual(again.lines, ['PR tour comment unchanged on #5.'])
    assert.equal(api.calls.filter((c) => c.method !== 'GET').length, 1, 'nothing written when nothing changed')
  } finally { api.close() }
})

test('a new head with a tour: the same comment is updated', async () => {
  const api = await fakePrApi({ comments: [{ id: 7, body: `old text\n\n${cli.MARKER}\n` }], trees: { [HEAD]: { '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(3, HEAD)) } } })
  try {
    const r = await runComment(cli, prEnv(api.url))
    assert.deepEqual(r.lines, ['PR tour comment updated on #5.'])
    assert.equal(api.comments.length, 1)
    assert.equal(lines(api.comments[0].body)[1], 'Tour by @ada · 3 steps · for a1b2c3d')
    assert.equal(api.calls.find((c) => c.method === 'PATCH').path, '/repos/o/shop/issues/comments/7')
  } finally { api.close() }
})

test('the marker is found on a later page of comments', async () => {
  const comments = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, body: i === 120 ? `x\n${cli.MARKER}` : 'chat' }))
  const api = await fakePrApi({ comments })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(api.comments.length, 130, 'no second comment')
    assert.ok(api.comments[120].body.startsWith('[![Tour this PR in VS Code]'))
  } finally { api.close() }
})

test('the badge links to the redirect page with repo, pr, head, branch, base, author and host', async () => {
  const api = await fakePrApi()
  try {
    await runComment(cli, prEnv(api.url, { GITHUB_SERVER_URL: 'https://git.example.com' }))
    const first = lines(api.comments[0].body)[0]
    const href = /\]\((https:\/\/vscode\.dev\/redirect\?url=[^)]+)\)$/.exec(first)[1]
    const link = new URL(new URL(href).searchParams.get('url'))
    assert.equal(`${link.protocol}//${link.host}${link.pathname}`, 'vscode://tomeyer97.code-notes/pr')
    assert.deepEqual(Object.fromEntries(link.searchParams), { repo: 'o/shop', pr: '5', head: HEAD, branch: 'feat/refunds', base: 'main', author: 'ada', host: 'git.example.com' })
    assert.match(first, new RegExp(`^\\[!\\[Tour this PR in VS Code\\]\\(https://raw\\.githubusercontent\\.com/tomeyer97/code-notes/v${cli.VERSION}/action/tour-badge\\.svg\\?sanitize=true\\)\\]`))
  } finally { api.close() }
})

test('the tour: the check file\'s journey first, written for the head', async () => {
  const check = { version: 1, branch: 'feat/refunds', head: HEAD, questions: [], journey: tour(5) }
  const api = await fakePrApi({ trees: { [HEAD]: { 'understanding/feat-refunds.json': JSON.stringify(check), '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(9, HEAD)) } } })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(lines(api.comments[0].body)[1], 'Tour by @ada · 5 steps · for a1b2c3d')
    assert.ok(!api.calls.some((c) => c.path.includes('/compare/')), 'no compare for the head itself')
  } finally { api.close() }
})

test('a tour written for an older head says how far behind; a dropped commit says "an older head"', async () => {
  const trees = { [HEAD]: { '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(1, OLD)) } }
  for (const [ahead, want] of [[{ [OLD]: 2 }, 'for c0ffee1 (2 commits behind)'], [{ [OLD]: 1 }, 'for c0ffee1 (1 commit behind)'], [{}, 'for c0ffee1 (an older head)']]) {
    const api = await fakePrApi({ trees, ahead })
    try {
      await runComment(cli, prEnv(api.url))
      assert.equal(lines(api.comments[0].body)[1], `Tour by @ada · 1 step · ${want}`)
    } finally { api.close() }
  }
})

test('no tour: the invitation; a check file without a journey or a broken tour file is no tour', async () => {
  const check = { version: 1, branch: 'feat/refunds', head: HEAD, questions: [] }
  const api = await fakePrApi({ trees: { [HEAD]: { 'understanding/feat-refunds.json': JSON.stringify(check), '.code-notes/tours/feat-refunds.json': '<<<<<<< ours' } } })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(lines(api.comments[0].body)[1], 'No tour yet. Click to write one in VS Code.')
  } finally { api.close() }
})

test('the journeys: the base branch\'s, on changed lines, ranked, at most 3, read at the base commit', async () => {
  const api = await fakePrApi({ trees: { [BASE]: JOURNEYS, [HEAD]: { 'journeys/new.json': JOURNEYS['journeys/far.json'] } }, prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(lines(api.comments[0].body)[2], 'Journeys that walk this code: Order and payment step 4 · Refunds step 2 · Stock \\*levels\\* step 1')
    const refs = api.calls.filter((c) => c.path.includes('/contents/journeys')).map((c) => new URLSearchParams(c.query).get('ref'))
    assert.deepEqual([...new Set(refs)], [BASE])
  } finally { api.close() }
})

test('journeys-folder: another folder is read; one outside the repository is refused', async () => {
  const docs = Object.fromEntries(Object.entries(JOURNEYS).map(([k, v]) => [k.replace('journeys/', 'docs/tours/'), v]))
  const api = await fakePrApi({ trees: { [BASE]: docs }, prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url, { PR_TOUR_JOURNEYS_FOLDER: 'docs/tours/' }))
    assert.match(lines(api.comments[0].body)[2], /^Journeys that walk this code: Order and payment step 4/)
    const bad = await runComment(cli, prEnv(api.url, { PR_TOUR_JOURNEYS_FOLDER: '../secrets' }))
    assert.equal(bad.code, cli.EXIT.failed)
    assert.deepEqual(bad.lines, ['✗ PR tour: journeys-folder "../secrets" is not a folder inside the repository'])
  } finally { api.close() }
})

test('an API error: exit 2 with one line naming the call; the comment is left as it was', async () => {
  for (const refuse of ['POST /repos/o/shop/issues/5/comments', 'GET /repos/o/shop/pulls/5/files', 'GET /repos/o/shop/contents/journeys']) {
    const api = await fakePrApi({ refuse })
    try {
      const r = await runComment(cli, prEnv(api.url))
      assert.equal(r.code, 2, refuse)
      assert.equal(r.lines.length, 1)
      assert.match(r.lines[0], /^✗ PR tour: GitHub refused a call, the comment is unchanged: (GET|POST) \/repos\/o\/shop\/\S+ 403 \{"message":"Resource not accessible by integration"\}$/)
      assert.ok(!api.calls.some((c) => c.method === 'POST' && c.path.endsWith('/comments') && !refuse.startsWith('POST')), 'nothing posted')
    } finally { api.close() }
  }
})

test('no answer from the API at all: exit 2, one line', async () => {
  const r = await runComment(cli, prEnv('http://127.0.0.1:9'))
  assert.equal(r.code, 2)
  assert.equal(r.lines.length, 1)
  assert.match(r.lines[0], /^✗ PR tour: GitHub refused a call, the comment is unchanged: GET /)
})

test('outside a pull request workflow: exit 2 with the reason', async () => {
  const env = prEnv('http://127.0.0.1:9')
  const cases = [
    [{ ...env, GITHUB_TOKEN: '' }, 'GITHUB_TOKEN is not set (the action passes its token input)'],
    [{ ...env, GITHUB_REPOSITORY: 'nope' }, 'GITHUB_REPOSITORY is not set to owner/name'],
    [{ ...env, GITHUB_EVENT_PATH: undefined }, 'GITHUB_EVENT_PATH is not set: run it in a GitHub workflow'],
  ]
  for (const [e, why] of cases) assert.deepEqual(await runComment(cli, e), { code: 2, lines: [`✗ PR tour: ${why}`] })
  assert.equal((await cli.main(['nonsense'], env, () => {})), 2)
  assert.equal((await cli.main(['help'], env, () => {})), 0)
})
