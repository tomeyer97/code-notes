// Golden tests (test/README.md) of the PR tour comment, byte for byte, as `pr-tour comment` posts it to a fake GitHub
// API: no tour, a tour of the head, a tour some commits behind, one whose commit is gone, one that can't be read, the
// journeys line, and a small change's one line; and the check run's title and summary beside each.
// The version in the badge's URL is replaced by <version> (it changes with every release, the text does not).
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { BASE, fakePrApi, HEAD, OLD, prEnv, prTourCli, runComment } from './helpers/prTour.mjs'
import { JOURNEYS, PR_FILES, SMALL_FILES, tour } from './helpers/prTourRepo.mjs'

const require = createRequire(import.meta.url)
const { expectGolden } = require('../../out/test/golden.js')
const cli = await prTourCli()

/** The comment posted for a pull request with `heads` (its head's files) and `api` options, then its check run. */
async function commentFor(heads = {}, opts = {}) {
  const api = await fakePrApi({ trees: { [BASE]: JOURNEYS, [HEAD]: heads }, prFiles: PR_FILES, ...opts })
  try {
    await runComment(cli, prEnv(api.url))
    const run = api.checkRuns.at(-1)
    const check = `--- check run "${run.name}" (${run.conclusion}): ${run.output.title}\n${run.output.summary}\n`
    return `${api.comments.at(-1).body}${check}`.replaceAll(`/v${cli.VERSION}/`, '/v<version>/')
  } finally { api.close() }
}

const tourFile = (t) => ({ '.code-notes/tours/feat-refunds.json': JSON.stringify(t) })

test('golden: the PR tour comment', async () => {
  const noJourneys = PR_FILES.map((f) => ({ ...f, filename: `other/${f.filename}`, previous_filename: undefined }))
  expectGolden('pr-tour', 'no-tour-no-journeys', await commentFor({}, { prFiles: noJourneys }))
  expectGolden('pr-tour', 'no-tour-with-journeys', await commentFor())
  const check = { version: 1, branch: 'feat/refunds', head: HEAD, questions: [], journey: tour(6) }
  expectGolden('pr-tour', 'check-file-tour', await commentFor({ 'understanding/feat-refunds.json': JSON.stringify(check) }))
  expectGolden('pr-tour', 'tour-behind', await commentFor(tourFile(tour(4, OLD)), { ahead: { [OLD]: 3 }, committers: { '.code-notes/tours/feat-refunds.json': 'bob' } }))
  expectGolden('pr-tour', 'tour-older-head', await commentFor(tourFile(tour(4, OLD))))
  expectGolden('pr-tour', 'tour-unreadable', await commentFor({ '.code-notes/tours/feat-refunds.json': '{\n  "steps": [],\n}' }))
  expectGolden('pr-tour', 'small-no-tour', await commentFor({}, { prFiles: SMALL_FILES }))
  expectGolden('pr-tour', 'small-with-tour', await commentFor(tourFile(tour(2, HEAD)), { prFiles: SMALL_FILES }))
})
