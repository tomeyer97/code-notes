// `pr-tour comment` against a fake GitHub API (helpers/prTour.mjs): one comment, created then updated in place, never
// a second one, and nothing else (no check run); the tour's status from the check file or the shared tour file (whose
// it is, how far behind in words, or why it can't be used); the journeys on the changed lines, as links; a small change's
// one line; and a refused call: exit 2 with one line, the comment untouched.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, fakePrApi, HEAD, OLD, prEnv, prTourCli, PULL, pushEnv, runComment } from './helpers/prTour.mjs'
import { JOURNEYS, PR_FILES, sharedTour, SMALL_FILES, tour } from './helpers/prTourRepo.mjs'

const cli = await prTourCli()
const log = (r) => r.lines.join('\n')
const lines = (body) => body.split('\n')
/** Line `n` (0-based) of the first comment on the fake API. */
const commentLine = (api, n) => lines(api.comments[0].body)[n]

/** `run(api)` against a fake GitHub API made with `opts` (helpers/prTour.mjs), closed afterwards whatever happens. */
async function withApi(opts, run) {
  const api = await fakePrApi(opts)
  try {
    return await run(api)
  } finally { api.close() }
}

/** The shared tour file of feat/refunds at the head: `text`. */
const tourAtHead = (text) => ({ [HEAD]: { '.code-notes/tours/feat-refunds.json': text } })

test('the first run creates the comment; the next updates it in place, never a second one', async () => {
  await withApi({ comments: [{ id: 1, body: 'LGTM' }] }, async (api) => {
    const r = await runComment(cli, prEnv(api.url))
    assert.equal(r.code, cli.EXIT.ok, log(r))
    assert.deepEqual(r.lines, ['PR tour comment created on #5.'])
    assert.equal(api.comments.length, 2)
    assert.ok(api.comments[1].body.includes(cli.MARKER))
    assert.equal(api.calls.find((c) => c.method === 'POST').headers.authorization, 'Bearer t')

    const again = await runComment(cli, prEnv(api.url))
    assert.deepEqual(again.lines, ['PR tour comment unchanged on #5.'])
    assert.equal(api.calls.filter((c) => c.method !== 'GET').length, 1, 'nothing written when nothing changed (the comment: once)')
    assert.ok(!api.calls.some((c) => c.path.includes('check-runs')), 'no check run: the comment is the one entry')
  })
})

test('a new head with a tour: the same comment is updated', async () => {
  await withApi({
    comments: [{ id: 7, body: `old text\n\n${cli.MARKER}\n` }], prFiles: PR_FILES,
    trees: tourAtHead(JSON.stringify(sharedTour(3, HEAD, { sharedBy: 'Bob Martins' }))),
  }, async (api) => {
    const r = await runComment(cli, prEnv(api.url))
    assert.deepEqual(r.lines, ['PR tour comment updated on #5.'])
    assert.equal(api.comments.length, 1)
    assert.equal(commentLine(api, 1), 'Tour by Bob Martins · 3 steps', 'the name it was shared under; current: no commit named')
    assert.equal(api.calls.find((c) => c.method === 'PATCH').path, '/repos/o/shop/issues/comments/7')
  })
})

test('the marker is found on a later page of comments', async () => {
  const comments = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, body: i === 120 ? `x\n${cli.MARKER}` : 'chat' }))
  await withApi({ comments, prFiles: PR_FILES }, async (api) => {
    await runComment(cli, prEnv(api.url))
    assert.equal(api.comments.length, 130, 'no second comment')
    assert.ok(api.comments[120].body.startsWith('[![Tour this PR in VS Code]'))
  })
})

const PAGE = 'https://tomeyer97.github.io/code-notes/open/'

test('the badge links to the open page, with repo, pr, head, branch, base, author and host in its fragment (never its query)', async () => {
  await withApi({ prFiles: PR_FILES }, async (api) => {
    await runComment(cli, prEnv(api.url, { GITHUB_SERVER_URL: 'https://git.example.com' }))
    const first = commentLine(api, 0)
    const href = new URL(/\]\((https:[^)]+)\)$/.exec(first)[1])
    assert.equal(`${href.origin}${href.pathname}`, PAGE)
    assert.equal(href.search, '', 'nothing in the query: a fragment never reaches a server')
    assert.deepEqual(Object.fromEntries(new URLSearchParams(href.hash.slice(1))), { repo: 'o/shop', pr: '5', head: HEAD, branch: 'feat/refunds', base: 'main', author: 'ada', host: 'git.example.com' })
    assert.match(first, new RegExp(`^\\[!\\[Tour this PR in VS Code\\]\\(https://raw\\.githubusercontent\\.com/tomeyer97/code-notes/v${cli.VERSION}/action/tour-badge\\.svg\\?sanitize=true\\)\\]`))
  })
})

test('open-page: a company\'s own https copy of the page is linked instead; anything but https is refused', async () => {
  await withApi({ prFiles: PR_FILES }, async (api) => {
    await runComment(cli, prEnv(api.url, { PR_TOUR_OPEN_PAGE: 'https://tours.example.com/open/' }))
    assert.match(commentLine(api, 0), /\]\(https:\/\/tours\.example\.com\/open\/#repo=o%2Fshop&pr=5&head=[0-9a-f]{40}&/)
    await runComment(cli, prEnv(api.url, { PR_TOUR_OPEN_PAGE: '' }))
    assert.ok(commentLine(api, 0).includes(`](${PAGE}#repo=`), 'empty: Code Journeys\' own page')
    for (const bad of ['http://tours.example.com/open/', 'javascript:alert(1)', 'https://user:pw@tours.example.com/', 'https://tours.example.com/open/#x', 'tours.example.com/open/']) {
      const r = await runComment(cli, prEnv(api.url, { PR_TOUR_OPEN_PAGE: bad }))
      assert.equal(r.code, cli.EXIT.failed, bad)
      assert.deepEqual(r.lines, [`✗ PR tour: open-page "${bad}" is not an https URL (without a #fragment)`])
    }
  })
})

// Which refs are used, and the badge's address: test/prTourEnv.test.ts and test/prTourBody.test.ts.
test('the badge comes from the ref the action runs from (PR_TOUR_ACTION_REF)', async () => {
  await withApi({ prFiles: PR_FILES }, async (api) => {
    await runComment(cli, prEnv(api.url, { PR_TOUR_ACTION_REF: 'feat/x' }))
    assert.ok(api.comments[0].body.includes('/tomeyer97/code-notes/feat/x/action/tour-badge.svg'))
  })
})

test('a small change: one line "Open in VS Code", no tour offered, no journeys; a shared tour is still named', async () => {
  await withApi({ prFiles: SMALL_FILES, trees: { [BASE]: JOURNEYS } }, async (api) => {
    await runComment(cli, prEnv(api.url))
    const body = api.comments[0].body
    assert.match(lines(body)[0], /^\[Open in VS Code\]\(https:\/\/tomeyer97\.github\.io\/code-notes\/open\/#repo=[^)]+\)$/)
    assert.equal(lines(body)[1], '')
    assert.doesNotMatch(body, /tour yet|Journeys/)
  })
  await withApi({ prFiles: SMALL_FILES, trees: tourAtHead(JSON.stringify(sharedTour(2, HEAD))) }, async (shared) => {
    await runComment(cli, prEnv(shared.url))
    assert.match(commentLine(shared, 0), /^\[Open in VS Code\]\([^)]+\) · Tour by ada · 2 steps$/)
  })
})

test('the tour: the check file\'s journey first, written for the head', async () => {
  const check = { version: 1, branch: 'feat/refunds', head: HEAD, questions: [], journey: tour(5) }
  const trees = {
    [HEAD]: { 'understanding/feat-refunds.json': JSON.stringify(check), '.code-notes/tours/feat-refunds.json': JSON.stringify(sharedTour(9, HEAD)) },
  }
  await withApi({ prFiles: PR_FILES, trees }, async (api) => {
    await runComment(cli, prEnv(api.url))
    assert.equal(commentLine(api, 1), 'Tour by ada · 5 steps', 'no sharer named: the pull request\'s author')
  })
})

test('a tour for an older commit says how far behind in words: code commits only, a force-push, or "earlier"; never a bare hash', async () => {
  const sha = (c) => c.repeat(40)
  const at = async (ahead, commitFiles = {}) => withApi({ trees: tourAtHead(JSON.stringify(sharedTour(1, OLD))), ahead: ahead === undefined ? {} : { [OLD]: ahead }, commitFiles, prFiles: PR_FILES }, async (api) => {
    await runComment(cli, prEnv(api.url))
    assert.doesNotMatch(api.comments[0].body, /c0ffee1/, 'no bare hash')
    return commentLine(api, 1)
  })
  assert.equal(await at(2), 'Tour by ada · 1 step · 2 commits behind')
  const commits = [{ sha: sha('d') }, { sha: sha('e') }]
  assert.equal(await at({ status: 'ahead', ahead_by: 2, commits }, { [sha('d')]: ['api/orders.js'], [sha('e')]: ['.code-notes/tours/feat-refunds.json'] }), 'Tour by ada · 1 step · 1 commit behind', 'the commit that shared the tour doesn\'t count')
  assert.equal(await at({ status: 'ahead', ahead_by: 1, files: [{ filename: '.code-notes/tours/feat-refunds.json' }] }), 'Tour by ada · 1 step', 'only own files moved: current')
  assert.equal(await at({ status: 'diverged', ahead_by: 3, behind_by: 2 }), 'Tour by ada · 1 step · written before a force-push')
  assert.equal(await at(undefined), 'Tour by ada · 1 step · written for an earlier commit', 'GitHub can\'t compare (404)')
})

test('a tour file that can\'t be read, or is in a newer format, is named: it is not "no tour"; another pull request\'s is', async () => {
  const file = '.code-notes/tours/feat-refunds.json'
  const cases = [
    ['{\n  "steps": [],\n}', `The tour in \`${file}\` (line 3) can't be read: fix or delete it`],
    [JSON.stringify({ title: 'no steps' }), `The tour in \`${file}\` can't be read: fix or delete it`],
    [JSON.stringify({ ...sharedTour(3, HEAD), version: 3 }), `The tour in \`${file}\` is format v3: it needs a newer Code Journeys`],
    // Checked as the extension checks it (src/core/prTourLookup.ts): a shared tour says which pull request it is of.
    [JSON.stringify(tour(3, HEAD)), `The tour in \`${file}\` can't be read: fix or delete it`],
    // Another pull request's tour of a branch name used again: no tour of this one.
    [JSON.stringify(sharedTour(3, HEAD, { number: 4 })), 'Opens this PR in VS Code · no tour yet'],
  ]
  for (const [text, want] of cases) {
    await withApi({ trees: { [HEAD]: { [file]: text } }, prFiles: PR_FILES }, async (api) => {
      await runComment(cli, prEnv(api.url))
      assert.equal(commentLine(api, 1), want)
    })
  }
})

test('no tour: what the click does, never that it writes one; a check file without a journey is no tour', async () => {
  const check = { version: 1, branch: 'feat/refunds', head: HEAD, questions: [] }
  await withApi({ prFiles: PR_FILES, trees: { [HEAD]: { 'understanding/feat-refunds.json': JSON.stringify(check) } } }, async (api) => {
    await runComment(cli, prEnv(api.url))
    assert.equal(commentLine(api, 1), 'Opens this PR in VS Code · no tour yet')
    assert.doesNotMatch(api.comments[0].body, /[Cc]lick to write/)
  })
})

test('the journeys: the base branch\'s, on a clear share of the changed lines, ranked, read at the base commit, each a link', async () => {
  await withApi({ trees: { [BASE]: JOURNEYS, [HEAD]: { 'journeys/new.json': JOURNEYS['journeys/far.json'] } }, prFiles: PR_FILES }, async (api) => {
    await runComment(cli, prEnv(api.url))
    const blob = `https://github.com/o/shop/blob/${BASE}`
    assert.equal(commentLine(api, 2), `Journeys that walk this code: [Order and payment](${blob}/api/orders.js#L14-L17) step 4 · [Refunds](${blob}/api/orders.js#L14-L17) step 2`, 'Stock covers 1 of 20 changed lines: not named')
    const refs = api.calls.filter((c) => c.path.includes('/contents/journeys')).map((c) => new URLSearchParams(c.query).get('ref'))
    assert.deepEqual([...new Set(refs)], [BASE])
  })
})

test('a push that changed the tour: the branch\'s open pull request gets its comment; no pull request, nothing to do', async () => {
  const fork = { ...PULL, number: 9, head: { ...PULL.head, repo: { full_name: 'someone/shop' } } }
  await withApi({ prFiles: PR_FILES, pulls: [fork, PULL], trees: tourAtHead(JSON.stringify(sharedTour(3, HEAD))) }, async (api) => {
    const r = await runComment(cli, pushEnv(api.url))
    assert.equal(r.code, cli.EXIT.ok, log(r))
    assert.deepEqual(r.lines, ['PR tour comment created on #5.'])
    assert.equal(commentLine(api, 1), 'Tour by ada · 3 steps')
    const none = await runComment(cli, pushEnv(api.url, 'other'))
    assert.deepEqual(none, { code: cli.EXIT.ok, lines: ['PR tour: no open pull request from other; nothing to update.'] })
  })
})

test('journeys-folder: another folder is read; one outside the repository is refused', async () => {
  const docs = Object.fromEntries(Object.entries(JOURNEYS).map(([k, v]) => [k.replace('journeys/', 'docs/tours/'), v]))
  await withApi({ trees: { [BASE]: docs }, prFiles: PR_FILES }, async (api) => {
    await runComment(cli, prEnv(api.url, { PR_TOUR_JOURNEYS_FOLDER: 'docs/tours/' }))
    assert.match(commentLine(api, 2), /^Journeys that walk this code: \[Order and payment\]\(\S+\) step 4/)
    const bad = await runComment(cli, prEnv(api.url, { PR_TOUR_JOURNEYS_FOLDER: '../secrets' }))
    assert.equal(bad.code, cli.EXIT.failed)
    assert.deepEqual(bad.lines, ['✗ PR tour: journeys-folder "../secrets" is not a folder inside the repository'])
  })
})

test('an API error: exit 2 with one line naming the call; the comment is left as it was', async () => {
  for (const refuse of ['POST /repos/o/shop/issues/5/comments', 'GET /repos/o/shop/pulls/5/files', 'GET /repos/o/shop/contents/journeys']) {
    await withApi({ refuse, prFiles: PR_FILES }, async (api) => {
      const r = await runComment(cli, prEnv(api.url))
      assert.equal(r.code, 2, refuse)
      assert.equal(r.lines.length, 1)
      assert.match(r.lines[0], /^✗ PR tour: GitHub refused a call, the comment is unchanged: (GET|POST) \/repos\/o\/shop\/\S+ 403 \{"message":"Resource not accessible by integration"\}$/)
      assert.ok(!api.calls.some((c) => c.method === 'POST' && c.path.endsWith('/comments') && !refuse.startsWith('POST')), 'nothing posted')
    })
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

test('a small change reads no journeys: it names none', async () => {
  await withApi({ prFiles: SMALL_FILES, trees: { [BASE]: JOURNEYS } }, async (api) => {
    await runComment(cli, prEnv(api.url))
    assert.ok(!api.calls.some((c) => c.path.includes('/contents/journeys')), 'no call for the base\'s journeys')
  })
})

test('a workflow older than this version (it ran on a plain push): one quiet line in the comment and a warning on the run', async () => {
  await withApi({}, async (api) => {
    const r = await runComment(cli, prEnv(api.url, { EVENT_ACTION: 'synchronize' }))
    assert.equal(r.code, cli.EXIT.ok, log(r))
    assert.match(log(r), /^::warning title=PR tour::Workflow out of date \(runs on every push\)/m)
    assert.ok(api.comments[0].body.includes('<sub>Workflow out of date (runs on every push): in VS Code, run Add PR Tours to This Repo, then Update.</sub>'))
    const now = await runComment(cli, prEnv(api.url))
    assert.ok(!api.comments[0].body.includes('out of date'), 'opened, reopened, ready for review: this version\'s triggers, nothing said')
    assert.ok(!log(now).includes('::warning'))
  })
})
