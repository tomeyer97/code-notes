// `pr-tour comment` against a fake GitHub API (helpers/prTour.mjs): one comment, created then updated in place, never
// a second one; the "PR tour" check run beside it; the tour's status from the check file or the shared tour file (who
// committed it, how far behind, or why it can't be used); the journeys on the changed lines, as links; a small change's
// one line; and a refused call: exit 2 with one line, the comment untouched.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, fakePrApi, HEAD, OLD, prEnv, prTourCli, runComment } from './helpers/prTour.mjs'
import { JOURNEYS, PR_FILES, SMALL_FILES, tour } from './helpers/prTourRepo.mjs'

const cli = await prTourCli()
const log = (r) => r.lines.join('\n')
const lines = (body) => body.split('\n')

test('the first run creates the comment; the next updates it in place, never a second one', async () => {
  const api = await fakePrApi({ comments: [{ id: 1, body: 'LGTM' }] })
  try {
    const r = await runComment(cli, prEnv(api.url))
    assert.equal(r.code, cli.EXIT.ok, log(r))
    assert.deepEqual(r.lines, ['PR tour comment created on #5.', 'PR tour check run created.'])
    assert.equal(api.comments.length, 2)
    assert.ok(api.comments[1].body.includes(cli.MARKER))
    assert.equal(api.calls.find((c) => c.method === 'POST').headers.authorization, 'Bearer t')

    const again = await runComment(cli, prEnv(api.url))
    assert.deepEqual(again.lines, ['PR tour comment unchanged on #5.', 'PR tour check run unchanged.'])
    assert.equal(api.calls.filter((c) => c.method !== 'GET').length, 2, 'nothing written when nothing changed (the comment, the check run: once)')
  } finally { api.close() }
})

test('a new head with a tour: the same comment is updated', async () => {
  const api = await fakePrApi({
    comments: [{ id: 7, body: `old text\n\n${cli.MARKER}\n` }], prFiles: PR_FILES,
    trees: { [HEAD]: { '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(3, HEAD)) } }, committers: { '.code-notes/tours/feat-refunds.json': 'bob' },
  })
  try {
    const r = await runComment(cli, prEnv(api.url))
    assert.deepEqual(r.lines, ['PR tour comment updated on #5.', 'PR tour check run created.'])
    assert.equal(api.comments.length, 1)
    assert.equal(lines(api.comments[0].body)[1], 'Tour by `bob` · 3 steps · for a1b2c3d', 'whoever committed the tour, never an @-mention')
    assert.equal(api.calls.find((c) => c.method === 'PATCH').path, '/repos/o/shop/issues/comments/7')
  } finally { api.close() }
})

test('the marker is found on a later page of comments', async () => {
  const comments = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, body: i === 120 ? `x\n${cli.MARKER}` : 'chat' }))
  const api = await fakePrApi({ comments, prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(api.comments.length, 130, 'no second comment')
    assert.ok(api.comments[120].body.startsWith('[![Tour this PR in VS Code]'))
  } finally { api.close() }
})

const PAGE = 'https://tomeyer97.github.io/code-notes/open/'

test('the badge links to the open page, with repo, pr, head, branch, base, author and host in its fragment (never its query)', async () => {
  const api = await fakePrApi({ prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url, { GITHUB_SERVER_URL: 'https://git.example.com' }))
    const first = lines(api.comments[0].body)[0]
    const href = new URL(/\]\((https:[^)]+)\)$/.exec(first)[1])
    assert.equal(`${href.origin}${href.pathname}`, PAGE)
    assert.equal(href.search, '', 'nothing in the query: a fragment never reaches a server')
    assert.deepEqual(Object.fromEntries(new URLSearchParams(href.hash.slice(1))), { repo: 'o/shop', pr: '5', head: HEAD, branch: 'feat/refunds', base: 'main', author: 'ada', host: 'git.example.com' })
    assert.match(first, new RegExp(`^\\[!\\[Tour this PR in VS Code\\]\\(https://raw\\.githubusercontent\\.com/tomeyer97/code-notes/v${cli.VERSION}/action/tour-badge\\.svg\\?sanitize=true\\)\\]`))
  } finally { api.close() }
})

test('open-page: a company\'s own https copy of the page is linked instead; anything but https is refused', async () => {
  const api = await fakePrApi({ prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url, { PR_TOUR_OPEN_PAGE: 'https://tours.example.com/open/' }))
    assert.match(lines(api.comments[0].body)[0], /\]\(https:\/\/tours\.example\.com\/open\/#repo=o%2Fshop&pr=5&head=[0-9a-f]{40}&/)
    assert.match(api.checkRuns[0].details_url, /^https:\/\/tours\.example\.com\/open\/#repo=/)
    await runComment(cli, prEnv(api.url, { PR_TOUR_OPEN_PAGE: '' }))
    assert.ok(lines(api.comments[0].body)[0].includes(`](${PAGE}#repo=`), 'empty: Code Notes\' own page')
    for (const bad of ['http://tours.example.com/open/', 'javascript:alert(1)', 'https://user:pw@tours.example.com/', 'https://tours.example.com/open/#x', 'tours.example.com/open/']) {
      const r = await runComment(cli, prEnv(api.url, { PR_TOUR_OPEN_PAGE: bad }))
      assert.equal(r.code, cli.EXIT.failed, bad)
      assert.deepEqual(r.lines, [`✗ PR tour: open-page "${bad}" is not an https URL (without a #fragment)`])
    }
  } finally { api.close() }
})

test('the badge comes from the ref the action runs from: a tag, a branch or a commit; this release\'s tag otherwise', async () => {
  const sha = 'f'.repeat(40)
  const cases = [
    [{ PR_TOUR_ACTION_REF: 'v9.9.9' }, 'v9.9.9'], [{ PR_TOUR_ACTION_REF: 'feat/x' }, 'feat/x'], [{ PR_TOUR_ACTION_REF: sha }, sha],
    [{ PR_TOUR_ACTION_REF: '', GITHUB_ACTION_REF: 'refs/heads/main' }, 'main'], [{}, `v${cli.VERSION}`],
    [{ PR_TOUR_ACTION_REF: '../../evil' }, `v${cli.VERSION}`], [{ PR_TOUR_ACTION_REF: 'a b' }, `v${cli.VERSION}`],
  ]
  for (const [env, ref] of cases) {
    assert.equal(cli.actionRef(env, cli.VERSION), ref, JSON.stringify(env))
    assert.equal(cli.badgeUrl(ref), `https://raw.githubusercontent.com/tomeyer97/code-notes/${ref}/action/tour-badge.svg?sanitize=true`)
  }
  const api = await fakePrApi({ prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url, { PR_TOUR_ACTION_REF: 'feat/x' }))
    assert.ok(api.comments[0].body.includes('/tomeyer97/code-notes/feat/x/action/tour-badge.svg'))
  } finally { api.close() }
})

test('the check run: the head\'s "PR tour", the link as its details and in its summary, never failing; updated in place', async () => {
  const api = await fakePrApi({ prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(api.checkRuns.length, 1)
    const run = api.checkRuns[0]
    assert.equal(run.name, 'PR tour')
    assert.equal(run.head_sha, HEAD)
    assert.equal(run.status, 'completed')
    assert.equal(run.conclusion, 'neutral')
    assert.ok(run.details_url.startsWith(`${PAGE}#repo=o%2Fshop&pr=5&head=${HEAD}`), run.details_url)
    assert.deepEqual(run.output, { title: 'No tour yet', summary: `[Tour this PR in VS Code](${run.details_url})\n\nOpens this PR in VS Code · no tour yet` })
  } finally { api.close() }
  const withTour = await fakePrApi({ prFiles: PR_FILES, checkRuns: [{ id: 3, name: 'PR tour', conclusion: 'neutral', output: {} }], trees: { [HEAD]: { '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(4, HEAD)) } } })
  try {
    const r = await runComment(cli, prEnv(withTour.url))
    assert.equal(r.lines[1], 'PR tour check run updated.')
    assert.equal(withTour.checkRuns.length, 1)
    assert.equal(withTour.checkRuns[0].conclusion, 'success')
    assert.equal(withTour.checkRuns[0].output.title, 'Tour ready · 4 steps')
    assert.equal(withTour.calls.find((c) => c.method === 'PATCH').path, '/repos/o/shop/check-runs/3')
  } finally { withTour.close() }
})

test('a refused check run (no checks: write): a warning, the comment is posted and the job passes', async () => {
  const api = await fakePrApi({ prFiles: PR_FILES, refuse: 'POST /repos/o/shop/check-runs' })
  try {
    const r = await runComment(cli, prEnv(api.url))
    assert.equal(r.code, cli.EXIT.ok)
    assert.deepEqual(r.lines, ['PR tour comment created on #5.', '::warning::PR tour: no check run (the workflow needs `checks: write` in its permissions); the comment is up to date.'])
    assert.equal(api.comments.length, 1)
  } finally { api.close() }
})

test('a small change: one line "Open in VS Code", no tour offered, no journeys; a shared tour is still named', async () => {
  const api = await fakePrApi({ prFiles: SMALL_FILES, trees: { [BASE]: JOURNEYS } })
  try {
    await runComment(cli, prEnv(api.url))
    const body = api.comments[0].body
    assert.match(lines(body)[0], /^\[Open in VS Code\]\(https:\/\/tomeyer97\.github\.io\/code-notes\/open\/#repo=[^)]+\)$/)
    assert.equal(lines(body)[1], '')
    assert.doesNotMatch(body, /tour yet|Journeys/)
    assert.equal(api.checkRuns[0].output.title, 'Small change')
    assert.equal(api.checkRuns[0].output.summary, `[Open in VS Code](${api.checkRuns[0].details_url})`)
  } finally { api.close() }
  const shared = await fakePrApi({ prFiles: SMALL_FILES, trees: { [HEAD]: { '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(2, HEAD)) } } })
  try {
    await runComment(cli, prEnv(shared.url))
    assert.match(lines(shared.comments[0].body)[0], /^\[Open in VS Code\]\([^)]+\) · Tour · 2 steps · for a1b2c3d$/)
  } finally { shared.close() }
})

test('the tour: the check file\'s journey first, written for the head', async () => {
  const check = { version: 1, branch: 'feat/refunds', head: HEAD, questions: [], journey: tour(5) }
  const api = await fakePrApi({ prFiles: PR_FILES, trees: { [HEAD]: { 'understanding/feat-refunds.json': JSON.stringify(check), '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(9, HEAD)) } }, committers: { 'understanding/feat-refunds.json': 'ada' } })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(lines(api.comments[0].body)[1], 'Tour by `ada` · 5 steps · for a1b2c3d')
    assert.ok(!api.calls.some((c) => c.path.includes('/compare/')), 'no compare for the head itself')
  } finally { api.close() }
})

test('a tour written for an older head says how far behind; a dropped commit says "an older head"', async () => {
  const trees = { [HEAD]: { '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(1, OLD)) } }
  for (const [ahead, want] of [[{ [OLD]: 2 }, 'for c0ffee1 (2 commits behind)'], [{ [OLD]: 1 }, 'for c0ffee1 (1 commit behind)'], [{}, 'for c0ffee1 (an older head)']]) {
    const api = await fakePrApi({ trees, ahead, prFiles: PR_FILES })
    try {
      await runComment(cli, prEnv(api.url))
      assert.equal(lines(api.comments[0].body)[1], `Tour · 1 step · ${want}`)
    } finally { api.close() }
  }
})

test('behind: commits that change only Code Notes\' own files (the tour\'s own commit) don\'t count', async () => {
  const trees = { [HEAD]: { '.code-notes/tours/feat-refunds.json': JSON.stringify(tour(1, OLD)) } }
  const own = { ahead_by: 1, files: [{ filename: '.code-notes/tours/feat-refunds.json' }], commits: [{ sha: HEAD }] }
  const code = 'c'.repeat(40), tourCommit = 'd'.repeat(40)
  const mixed = { ahead_by: 2, files: [{ filename: 'api/orders.js' }, { filename: '.code-notes/tours/feat-refunds.json' }], commits: [{ sha: code }, { sha: tourCommit }] }
  const commitFiles = { [code]: ['api/orders.js'], [tourCommit]: ['.code-notes/tours/feat-refunds.json', 'understanding/feat-refunds.json'] }
  for (const [ahead, want] of [[own, 'for c0ffee1'], [mixed, 'for c0ffee1 (1 commit behind)']]) {
    const api = await fakePrApi({ trees, ahead: { [OLD]: ahead }, commitFiles, prFiles: PR_FILES })
    try {
      await runComment(cli, prEnv(api.url))
      assert.equal(lines(api.comments[0].body)[1], `Tour · 1 step · ${want}`)
    } finally { api.close() }
  }
})

test('a tour file that can\'t be read, or is in a newer format, is named: it is not "no tour"', async () => {
  const file = '.code-notes/tours/feat-refunds.json'
  const cases = [
    ['{\n  "steps": [],\n}', `The tour in \`${file}\` (line 3) can't be read: fix or delete it`, 'Tour can\'t be read'],
    [JSON.stringify({ title: 'no steps' }), `The tour in \`${file}\` can't be read: fix or delete it`, 'Tour can\'t be read'],
    [JSON.stringify({ ...tour(3, HEAD), version: 3 }), `The tour in \`${file}\` is format v3: it needs a newer Code Notes`, 'Tour needs a newer Code Notes'],
  ]
  for (const [text, want, title] of cases) {
    const api = await fakePrApi({ trees: { [HEAD]: { [file]: text } }, prFiles: PR_FILES })
    try {
      await runComment(cli, prEnv(api.url))
      assert.equal(lines(api.comments[0].body)[1], want)
      assert.equal(api.checkRuns[0].output.title, title)
      assert.equal(api.checkRuns[0].conclusion, 'neutral')
    } finally { api.close() }
  }
})

test('no tour: what the click does, never that it writes one; a check file without a journey is no tour', async () => {
  const check = { version: 1, branch: 'feat/refunds', head: HEAD, questions: [] }
  const api = await fakePrApi({ prFiles: PR_FILES, trees: { [HEAD]: { 'understanding/feat-refunds.json': JSON.stringify(check) } } })
  try {
    await runComment(cli, prEnv(api.url))
    assert.equal(lines(api.comments[0].body)[1], 'Opens this PR in VS Code · no tour yet')
    assert.doesNotMatch(api.comments[0].body, /[Cc]lick to write/)
  } finally { api.close() }
})

test('the journeys: the base branch\'s, on changed lines, ranked, at most 3, read at the base commit, each a link', async () => {
  const api = await fakePrApi({ trees: { [BASE]: JOURNEYS, [HEAD]: { 'journeys/new.json': JOURNEYS['journeys/far.json'] } }, prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url))
    const blob = `https://github.com/o/shop/blob/${BASE}`
    assert.equal(lines(api.comments[0].body)[2], `Journeys that walk this code: [Order and payment](${blob}/api/orders.js#L14-L17) step 4 · [Refunds](${blob}/api/orders.js#L14-L17) step 2 · [Stock \\*levels\\*](${blob}/api/store.js#L19-L24) step 1`)
    const refs = api.calls.filter((c) => c.path.includes('/contents/journeys')).map((c) => new URLSearchParams(c.query).get('ref'))
    assert.deepEqual([...new Set(refs)], [BASE])
  } finally { api.close() }
})

test('journeys-folder: another folder is read; one outside the repository is refused', async () => {
  const docs = Object.fromEntries(Object.entries(JOURNEYS).map(([k, v]) => [k.replace('journeys/', 'docs/tours/'), v]))
  const api = await fakePrApi({ trees: { [BASE]: docs }, prFiles: PR_FILES })
  try {
    await runComment(cli, prEnv(api.url, { PR_TOUR_JOURNEYS_FOLDER: 'docs/tours/' }))
    assert.match(lines(api.comments[0].body)[2], /^Journeys that walk this code: \[Order and payment\]\(\S+\) step 4/)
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
