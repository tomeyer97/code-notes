// The open page (docs/open/, served by GitHub Pages) that PR comments link to: its script is the build of
// web/open/page.ts with the extension's own link rules (src/core/prLink.ts) and nothing else, so the page and the
// extension can't disagree about a link; the page loads nothing from elsewhere and runs no inline script (its CSP);
// the files people must not change unreviewed have an owner. test/open-page/check.mjs runs the page in a browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILT, buildOpenPage } from '../../scripts/build/openPage.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')

test('docs/open/open.js is up to date (npm run build)', async () => {
  assert.equal(fs.readFileSync(BUILT, 'utf8'), (await buildOpenPage()).text)
})

test('the page\'s script is web/open/page.ts and the extension\'s link rules, nothing else', async () => {
  const { inputs } = await buildOpenPage()
  assert.deepEqual(inputs.sort(), ['src/core/prLink.ts', 'web/open/page.ts'])
})

test('the page: a strict CSP, no inline script or style, nothing loaded from elsewhere, the link\'s values never in a query', () => {
  const html = read('docs/open/index.html')
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1]
  assert.ok(csp, 'a CSP meta')
  const directives = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(' ')]))
  assert.equal(directives['default-src'], "'none'")
  assert.equal(directives['script-src'], "'self'")
  assert.equal(directives['style-src'], "'self'")
  assert.equal(directives['base-uri'], "'none'")
  assert.doesNotMatch(csp, /unsafe-|https?:|\*/)
  assert.deepEqual([...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]), ['<script src="open.js" defer>'])
  assert.doesNotMatch(html, /<style|\son[a-z]+=|style="/i, 'no inline style or handler')
  assert.deepEqual([...html.matchAll(/<link\b[^>]*href="([^"]+)"/g)].map((m) => m[1]), ['icon.png', 'open.css'])
  assert.doesNotMatch(read('docs/open/open.css'), /@import|url\(/, 'no fonts or images from elsewhere')
  const script = read('docs/open/open.js')
  assert.doesNotMatch(script, /location\.search|fetch\(|XMLHttpRequest|sendBeacon|innerHTML/)
  assert.match(script, /location\.hash/)
  for (const a of html.matchAll(/<a\b[^>]*href="([^"]+)"/g)) assert.match(a[1], /^https:\/\//, 'real links')
})

test('GitHub Pages serves docs/ as it is (.nojekyll): the page byte for byte, the Markdown never run through Liquid', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/.nojekyll')))
  assert.match(read('CONTRIBUTING.md'), /GitHub Pages/)
})

test('CODEOWNERS: the open page, the action and the PR tour CLI need the owner\'s review', () => {
  const owners = read('.github/CODEOWNERS').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.trim().split(/\s+/))
  const rules = Object.fromEntries(owners.map(([p, ...o]) => [p, o]))
  for (const p of ['/docs/open/', '/action/', '/cli/pr-tour*']) assert.deepEqual(rules[p], ['@tomeyer97'], p)
})
