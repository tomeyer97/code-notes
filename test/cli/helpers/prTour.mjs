// The PR tour CLI (cli/pr-tour/*.ts) for its tests: built from the sources each run (scripts/build/prTour.mjs, the
// build's own step), so a result never depends on cli/pr-tour.mjs having been rebuilt (pr-tour-bundle.test.mjs checks
// that). And a fake GitHub API for `comment`: the pull request's files, the contents at a commit, compare, comments.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildPrTour } from '../../../scripts/build/prTour.mjs'
import { fakeServer, raw } from './servers.mjs'

/** The CLI's exports (index.ts), built now. */
export async function prTourCli() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-tour-'))
  const file = path.join(dir, 'pr-tour.mjs')
  fs.writeFileSync(file, (await buildPrTour()).text)
  return import(pathToFileURL(file).href)
}

/** Commits of the fake pull request: its head, an older head, and the base branch's. */
export const HEAD = `a1b2c3d${'4'.repeat(33)}`
export const OLD = `c0ffee1${'5'.repeat(33)}`
export const BASE = 'b'.repeat(40)
export const REPO = 'o/shop'
export const PR = 5

/** The workflow's environment for pull request 5 of o/shop (feat/refunds by ada into main), against `api`. */
export function prEnv(api, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-event-'))
  const ev = path.join(dir, 'event.json')
  const pr = { number: PR, head: { sha: HEAD, ref: 'feat/refunds' }, base: { sha: BASE, ref: 'main' }, user: { login: 'ada' } }
  fs.writeFileSync(ev, JSON.stringify({ action: 'synchronize', pull_request: pr }))
  return { GITHUB_EVENT_PATH: ev, GITHUB_REPOSITORY: REPO, GITHUB_TOKEN: 't', GITHUB_API_URL: api, ...extra }
}

/** Pull request 5 as the pulls API lists it (head feat/refunds of o/shop itself). */
export const PULL = { number: PR, head: { sha: HEAD, ref: 'feat/refunds', repo: { full_name: REPO } }, base: { sha: BASE, ref: 'main' }, user: { login: 'ada' } }

/** The workflow's environment for a push of `branch` (a push that changed a shared tour), against `api`. */
export function pushEnv(api, branch = 'feat/refunds') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-event-'))
  const ev = path.join(dir, 'event.json')
  fs.writeFileSync(ev, JSON.stringify({ ref: `refs/heads/${branch}`, before: OLD, after: HEAD }))
  return { GITHUB_EVENT_PATH: ev, GITHUB_REPOSITORY: REPO, GITHUB_TOKEN: 't', GITHUB_API_URL: api }
}

/**
 * GitHub's API for pull request 5 of o/shop:
 * - `trees`: each commit's files ({ [sha]: { [path]: text } }), served by the contents API (a folder lists its files);
 * - `prFiles`: the pull request's files ({ filename, status, patch, previous_filename }), 100 a page;
 * - `ahead`: the compare API's answer for `<sha>...<HEAD>` ({ [sha]: n } for ahead_by alone, or the whole answer
 *   { ahead_by, files, commits }; missing: 404, a commit dropped);
 * - `commitFiles`: each commit's changed files ({ [sha]: [path] }), for GET /commits/<sha>;
 * - `committers`: the login of the last commit touching a path ({ [path]: login }), for GET /commits?path=…;
 * - `checkRuns`: the head's check runs already there; created and updated ones end up in the same array;
 * - `comments`: the issue comments already there; created and updated ones end up in the same array;
 * - `pulls`: the open pull requests the pulls API lists (for a push event), filtered by its `head=owner:branch`;
 * - `refuse`: "METHOD path-prefix" of calls answered 403.
 * Returns { url, close, calls, comments, checkRuns }.
 */
export async function fakePrApi({ trees = {}, prFiles = [], ahead = {}, comments = [], commitFiles = {}, committers = {}, checkRuns = [], pulls = [], refuse } = {}) {
  const list = [...comments]
  const runs = [...checkRuns]
  let id = Math.max(100, ...list.map((c) => c.id))
  const page = (items, q) => {
    const per = Number(q.get('per_page') ?? 30), n = Number(q.get('page') ?? 1)
    return items.slice((n - 1) * per, n * per)
  }
  const repo = `/repos/${REPO}`
  const api = await fakeServer((m, p, b, _h, q) => {
    if (refuse && `${m} ${p}`.startsWith(refuse)) return [403, { message: 'Resource not accessible by integration' }]
    const contents = p.startsWith(`${repo}/contents/`) && decodeURIComponent(p.slice(`${repo}/contents/`.length))
    if (m === 'GET' && contents) return file(trees[q.get('ref')] ?? {}, contents)
    if (m === 'GET' && p === `${repo}/pulls/${PR}/files`) return [200, page(prFiles, q)]
    if (m === 'GET' && p === `${repo}/pulls`) return [200, pulls.filter((x) => `${x.head.repo.full_name.split('/')[0]}:${x.head.ref}` === q.get('head'))]
    const cmp = new RegExp(`^${repo}/compare/([0-9a-f]+)\\.\\.\\.${HEAD}$`).exec(p)
    if (m === 'GET' && cmp) {
      const a = ahead[cmp[1]]
      return a === undefined ? undefined : [200, typeof a === 'number' ? { ahead_by: a } : a]
    }
    if (m === 'GET' && p === `${repo}/commits`) {
      const login = committers[q.get('path')]
      return [200, login === undefined ? [] : [{ sha: HEAD, author: login ? { login } : null }]]
    }
    const one = new RegExp(`^${repo}/commits/([0-9a-f]+)$`).exec(p)
    if (m === 'GET' && one) return commitFiles[one[1]] && [200, { sha: one[1], files: commitFiles[one[1]].map((filename) => ({ filename })) }]
    if (m === 'GET' && p === `${repo}/commits/${HEAD}/check-runs`) return [200, { total_count: runs.length, check_runs: runs.filter((r) => r.name === q.get('check_name')) }]
    if (m === 'POST' && p === `${repo}/check-runs`) {
      const r = { id: ++id, ...b }
      runs.push(r)
      return [201, r]
    }
    const run = new RegExp(`^${repo}/check-runs/(\\d+)$`).exec(p)
    const r = run && runs.find((x) => x.id === Number(run[1]))
    if (m === 'PATCH' && r) {
      Object.assign(r, b)
      return [200, r]
    }
    if (m === 'GET' && p === `${repo}/issues/${PR}/comments`) return [200, page(list, q)]
    if (m === 'POST' && p === `${repo}/issues/${PR}/comments`) {
      const c = { id: ++id, body: b.body }
      list.push(c)
      return [201, c]
    }
    const own = new RegExp(`^${repo}/issues/comments/(\\d+)$`).exec(p)
    const c = own && list.find((x) => x.id === Number(own[1]))
    if (m === 'PATCH' && c) {
      c.body = b.body
      return [200, c]
    }
  })
  return { ...api, comments: list, checkRuns: runs }
}

/** The contents API's answer for `p` in a commit's files: the file's raw text, a folder's listing, or 404. */
function file(tree, p) {
  if (tree[p] !== undefined) return [200, raw(tree[p])]
  const inside = Object.keys(tree).filter((f) => f.startsWith(`${p}/`))
  if (!inside.length) return undefined
  const names = [...new Set(inside.map((f) => f.slice(p.length + 1).split('/')[0]))]
  return [200, names.map((name) => ({ name, path: `${p}/${name}`, type: inside.includes(`${p}/${name}`) ? 'file' : 'dir' }))]
}

/** Runs `pr-tour comment` (the CLI's main) with `env`: its exit code and printed lines. */
export async function runComment(cli, env) {
  const lines = []
  const code = await cli.main(['comment'], env, (l) => lines.push(l))
  return { code, lines }
}
