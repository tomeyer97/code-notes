// A pull request of examples/shop for the PR tour tests: the base branch's journeys (the example's "Order and
// payment", and three made from it), the pull request's patches, and its shared tours. Plain data for fakePrApi.
import fs from 'node:fs'
import path from 'node:path'
import { root } from './repos.mjs'

const placeOrder = JSON.parse(fs.readFileSync(path.join(root, 'examples/shop/journeys/place-order.json'), 'utf8'))

/** A journey like the example's, with only the steps at `places` ([file, start, end] each). */
function journey(id, title, places) {
  const steps = places.map(([file, start, end], i) => ({ ...placeOrder.steps[0], id: `s${i + 1}`, title: `${title} ${i + 1}`, file, range: { start, end }, anchor: undefined }))
  return JSON.stringify({ ...placeOrder, id, title, question: title, steps })
}

/** The base branch's journeys folder: Order and payment (4 steps in api/orders.js), Refunds, Stock, and one elsewhere. */
export const JOURNEYS = {
  'journeys/place-order.json': JSON.stringify(placeOrder),
  'journeys/refunds.json': journey('refunds', 'Refunds', [['web/src/checkout/OrderStatus.ts', 40, 45], ['api/orders.js', 14, 17], ['api/orders.js', 36, 36]]),
  'journeys/stock.json': journey('stock', 'Stock *levels*', [['api/store.js', 19, 24], ['api/store.js', 30, 32]]),
  'journeys/far.json': journey('far', 'Far away', [['api/orders.js', 80, 90]]),
  'journeys/broken.json': '{ not json',
  'journeys/README.md': '# not a journey',
}

/**
 * The pull request's files: api/orders.js changes lines 15 and 36 (2 lines each), api/store.js adds one after line 19;
 * a new file of 15 lines (enough code for a tour: not a small change; it counts in the whole the journeys are measured
 * against, so Stock's one line is under the bar); a binary one.
 */
export const PR_FILES = [
  { filename: 'api/orders.js', status: 'modified', additions: 2, deletions: 2, patch: '@@ -13,5 +13,5 @@ x\n a\n b\n-c\n+C\n d\n e\n@@ -34,5 +34,5 @@ y\n a\n b\n-c\n+C\n d\n e' },
  { filename: 'api/stock.js', previous_filename: 'api/store.js', status: 'renamed', additions: 1, deletions: 0, patch: '@@ -18,4 +18,5 @@\n a\n b\n+new\n c\n d' },
  { filename: 'api/refunds.js', status: 'added', additions: 15, deletions: 0, patch: '@@ -0,0 +1,3 @@\n+a\n+b\n+c' },
  { filename: 'web/logo.png', status: 'modified' },
]

/** A small change: two lines of the README. */
export const SMALL_FILES = [{ filename: 'README.md', status: 'modified', additions: 2, deletions: 2, patch: '@@ -1,2 +1,2 @@\n-a\n-b\n+A\n+B' }]

/** A tour of `steps` steps, written for `commit` (none: it doesn't say). */
export function tour(steps, commit) {
  return { version: 2, title: 'Refunds, end to end', ...(commit ? { commit } : {}), nodes: [{ id: 'a', label: 'API' }], steps: Array.from({ length: steps }, (_, i) => ({ title: `Step ${i + 1}`, node: 'a', file: 'api/orders.js', range: { start: 1, end: 2 } })) }
}

/** A shared tour of pull request 5 of o/shop (its `pr`), `steps` steps written for `head`; `pr` adds to its pr field. */
export function sharedTour(steps, head, pr = {}) {
  return { ...tour(steps), pr: { host: 'github.com', repo: 'o/shop', number: 5, head, ...pr } }
}
