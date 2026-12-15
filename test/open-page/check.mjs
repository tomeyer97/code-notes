// The open page (docs/open/) in Chromium (Playwright), served over http as GitHub Pages serves it (CSP 'self' needs a
// real origin): a good fragment opens exactly the vscode:// link the extension's rules build from it (and only that),
// a bad one shows why and goes nowhere, for every case of test/prLinkCases.ts; a good one links back to the pull request
// and names a host other than github.com; the help shows when the page still has the focus 2 s later, "Opened … You can
// close this tab" only when it lost it and didn't get it back (VS Code took it), "Allow VS Code to open it" when it got
// it back (a prompt of the browser's own); a phone opens nothing and leads with the way back; Try again opens the link again; no console errors; nothing wider than the window at 375 and
// 1440 px, light and dark. `npm run build` first (the cases and the rules come from out/). Screenshots go to the
// folder given (optional).
// Usage: node test/open-page/check.mjs [screenshot-dir]   (CHROME=<a Chromium binary>, PLAYWRIGHT=… as test/harness)
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { launchChromium } from '../harness/page.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)
const { parsePrLink, prLabel, prLinkUri } = require(path.join(ROOT, 'out/src/core/prLink.js'))
const { PARITY_CASES } = require(path.join(ROOT, 'out/test/prLinkCases.js'))
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : ''
if (OUT) fs.mkdirSync(OUT, { recursive: true })

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }
/** docs/ under /code-notes/, as https://<owner>.github.io/code-notes/ serves it. */
function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const rel = p.replace(/^\/code-notes\//, '').replace(/\/$/, '/index.html')
    const file = path.join(ROOT, 'docs', rel)
    if (!p.startsWith('/code-notes/') || !file.startsWith(path.join(ROOT, 'docs')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file))
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

const problems = []
const fail = (what) => problems.push(what)

/**
 * A page at `width` in `scheme`, recording every navigation it starts to another scheme (vscode://). Chromium hands
 * those to the system, which has no VS Code here: the request fails and the page stays, as in a browser without it.
 * Such a navigation never lets page.goto see "load", so pages are opened with `open` (until the response commits).
 */
async function newPage(browser, width, scheme) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: scheme })
  const page = await ctx.newPage()
  const opened = []
  const errors = []
  page.on('request', (r) => { if (!r.url().startsWith('http:') && !r.url().startsWith('about:')) opened.push(r.url()) })
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`) })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  return { page, opened, errors, close: () => ctx.close() }
}

/**
 * `url` opened, its script run. First a click, as on the badge: Chromium lets a page start an external app without a
 * click of its own only after the user did something (one such launch per gesture, browser-wide).
 */
async function open(page, url) {
  await page.goto('about:blank')
  await page.mouse.click(5, 5)
  await page.goto(url, { waitUntil: 'commit' })
  await page.waitForFunction(() => document.readyState !== 'loading' && document.querySelector('h1')?.textContent !== 'Opening in VS Code…')
}

/** Anything wider than the window (the page scrolls sideways, or an element sticks out). */
const overflow = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth
  const out = [...document.querySelectorAll('body *')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > w + 0.5)
  return [...(document.documentElement.scrollWidth > w ? [`scrollWidth ${document.documentElement.scrollWidth} > ${w}`] : []), ...out.map((e) => `<${e.tagName.toLowerCase()}> sticks out`)]
})

const visible = (page, sel) => page.locator(sel).isVisible()

/** The pull request's page, and how the page names it, for a link. */
const prUrl = (l) => `https://${l.host}/${l.repo}/pull/${l.pr}`
const backText = (l) => `‹ Back to PR #${l.pr}${l.host === 'github.com' ? '' : ` on ${l.host}`}`
/** The version the help asks to update to: package.json's, as people say it. */
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version.split('.').slice(0, 2).join('.')

/** The links back to the pull request (top, and the line for a phone or no VS Code): there and right. */
async function checkBack(page, l, name) {
  const back = page.locator('#back')
  if (!(await back.isVisible()) || (await back.getAttribute('href')) !== prUrl(l) || (await back.textContent()) !== backText(l)) {
    fail(`${name}: back link "${await back.textContent()}" → ${await back.getAttribute('href')}`)
  }
  if (!(await visible(page, '#elsewhere')) || (await page.locator('#github').getAttribute('href')) !== prUrl(l)) fail(`${name}: no "Review the pull request on GitHub" for a phone`)
  const web = `Review the pull request on ${l.host === 'github.com' ? 'GitHub' : l.host}`
  if ((await page.locator('#github').textContent()) !== web) fail(`${name}: the link for a phone reads "${await page.locator('#github').textContent()}", not "${web}"`)
}

async function goodLink(browser, base, width, scheme) {
  const q = PARITY_CASES[1]
  const want = parsePrLink(q)
  const name = `${width}-${scheme}`
  const { page, opened, errors, close } = await newPage(browser, width, scheme)
  try {
    await open(page, `${base}#${q}`)
    await page.waitForTimeout(300)
    if (JSON.stringify(opened) !== JSON.stringify([prLinkUri(want.link)])) fail(`${name}: opened ${JSON.stringify(opened)}, not exactly the link`)
    const title = await page.locator('h1').textContent()
    if (title !== `Opening pull request ${prLabel(want.link)} in VS Code…`) fail(`${name}: heading "${title}"`)
    if (!title.includes(' of git.example.com/')) fail(`${name}: the host is not named: "${title}"`)
    await checkBack(page, want.link, name)
    if (await visible(page, '#help')) fail(`${name}: the help shows before VS Code had its 2 s`)
    if (!(await visible(page, '#wait')) || (await visible(page, '#done'))) fail(`${name}: while opening, no "If VS Code asks, allow it", or "You can close this tab" already`)
    if (OUT) await page.screenshot({ path: path.join(OUT, `opening-${name}.png`), fullPage: true })
    await page.waitForTimeout(2000)
    if (!(await page.evaluate(() => document.hasFocus()))) fail(`${name}: the page has no focus in this browser: the help check means nothing`)
    if (!(await visible(page, '#help'))) fail(`${name}: no help 2.5 s later with the focus still here`)
    if (await visible(page, '#done')) fail(`${name}: "You can close this tab" with the focus still here`)
    for (const text of ['Nothing happened?', `update it to ${VERSION} or later`, 'Marketplace', 'Open VSX', 'Try again', 'VS Code may be asking for permission: look at its window.']) {
      if (!(await page.locator('#help').getByText(text, { exact: false }).isVisible())) fail(`${name}: the help has no "${text}"`)
    }
    for (const o of await overflow(page)) fail(`${name}: ${o}`)
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    if (bg !== (scheme === 'dark' ? 'rgb(13, 17, 23)' : 'rgb(255, 255, 255)')) fail(`${name}: background ${bg}`)
    if (OUT) await page.screenshot({ path: path.join(OUT, `help-${name}.png`), fullPage: true })
    // Try again: a real button (focusable) that opens the same link again. Headless Chromium takes no more input once
    // a page has started an external app (its invisible "Open …?" prompt holds it), so the click is dispatched; being
    // no user gesture, Chromium refuses the launch with a console error, which is expected here and only here.
    if (!(await page.evaluate(() => { const b = document.getElementById('again'); return b?.tagName === 'BUTTON' && b.tabIndex === 0 && !b.disabled }))) fail(`${name}: Try again is not a focusable button`)
    const before = errors.length
    await page.locator('#again').dispatchEvent('click')
    await page.waitForTimeout(300)
    if (opened.length !== 2 || opened[1] !== opened[0]) fail(`${name}: Try again opened ${JSON.stringify(opened.slice(1))}`)
    errors.splice(before, errors.length - before, ...errors.slice(before).filter((e) => !e.includes('because a user gesture is required')))
    if (errors.length) fail(`${name}: console: ${errors.join(' | ')}`)
  } finally { await close() }
}

/**
 * VS Code took the focus (the window's blur, as when it opens): "Opened … in VS Code", "You can close this tab", no
 * help; "Didn't open?" brings the help. A github.com link: no host named.
 */
async function opened(browser, base) {
  const q = PARITY_CASES[0]
  const l = parsePrLink(q).link
  const { page, errors, close } = await newPage(browser, 375, 'light')
  try {
    await open(page, `${base}#${q}`)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.waitForTimeout(2300)
    const title = await page.locator('h1').textContent()
    if (title !== `Opened pull request ${prLabel(l)} in VS Code`) fail(`opened: heading "${title}"`)
    await checkBack(page, l, 'opened')
    if (!(await visible(page, '#done')) || !(await page.locator('#done').textContent()).includes('You can close this tab.')) fail('opened: no "You can close this tab."')
    if (await visible(page, '#help')) fail('opened: the help shows although VS Code took the focus')
    for (const o of await overflow(page)) fail(`opened at 375: ${o}`)
    if (OUT) await page.screenshot({ path: path.join(OUT, 'opened-375-light.png'), fullPage: true })
    await page.locator('#notopened').dispatchEvent('click')
    if (!(await visible(page, '#help')) || (await visible(page, '#done'))) fail('opened: "Didn\'t open?" doesn\'t bring the help')
    if (errors.length) fail(`opened: console: ${errors.join(' | ')}`)
  } finally { await close() }
}

/** The focus went and came back (the browser's own "Open this link?" prompt): no "You can close this tab"; "Allow VS
 *  Code to open it" instead, its question may be behind. */
async function cameBack(browser, base) {
  const q = PARITY_CASES[0]
  const { page, errors, close } = await newPage(browser, 375, 'light')
  try {
    await open(page, `${base}#${q}`)
    await page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')) })
    await page.waitForTimeout(2300)
    if (await visible(page, '#done')) fail('came back: "You can close this tab" although the focus came back')
    if (!(await visible(page, '#allow')) || !(await page.locator('#allow').textContent()).startsWith('Allow VS Code to open it')) fail('came back: no "Allow VS Code to open it"')
    if (await visible(page, '#help')) fail('came back: the help shows at once')
    if (OUT) await page.screenshot({ path: path.join(OUT, 'allow-375-light.png'), fullPage: true })
    if (errors.length) fail(`came back: console: ${errors.join(' | ')}`)
  } finally { await close() }
}

/** A phone: nothing opened (no VS Code there); the way back to the pull request leads; the repository's name breaks at
 *  its "/" only. */
async function phone(browser, base) {
  const q = PARITY_CASES[1]
  const l = parsePrLink(q).link
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148', isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  const opened = []
  page.on('request', (r) => { if (!r.url().startsWith('http:') && !r.url().startsWith('about:')) opened.push(r.url()) })
  try {
    await page.goto(`${base}#${q}`)
    await page.waitForTimeout(300)
    if (opened.length) fail(`phone: opened ${JSON.stringify(opened)}`)
    const first = await page.evaluate(() => [...document.querySelectorAll('main > *')].find((e) => e.getClientRects().length)?.id)
    if (first !== 'back') fail(`phone: the page leads with #${first}, not the way back`)
    if ((await page.locator('#back').textContent()) !== backText(l)) fail(`phone: back "${await page.locator('#back').textContent()}"`)
    for (const id of ['#help', '#wait', '#done']) if (await visible(page, id)) fail(`phone: ${id} shows`)
    const words = await page.evaluate(() => {
      const r = document.createRange()
      const h = document.querySelector('h1')
      const lines = new Map()
      const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT)
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        for (let i = 0; i < t.textContent.length; i++) {
          r.setStart(t, i); r.setEnd(t, i + 1)
          const top = Math.round(r.getBoundingClientRect().top)
          lines.set(top, (lines.get(top) ?? '') + t.textContent[i])
        }
      }
      return [...lines.values()]
    })
    for (let i = 0; i + 1 < words.length; i++) {
      if (/[A-Za-z0-9]$/.test(words[i]) && /^[A-Za-z0-9]/.test(words[i + 1])) fail(`phone: the heading breaks mid-word: "${words[i]}|${words[i + 1]}"`)
    }
    for (const o of await overflow(page)) fail(`phone at 320: ${o}`)
    if (OUT) await page.screenshot({ path: path.join(OUT, 'phone-320.png'), fullPage: true })
  } finally { await ctx.close() }
}

/** Every case: the extension's answer, and the page's (opened exactly that link, or shown why and opened nothing). */
async function parity(browser, base) {
  const { page, opened, errors, close } = await newPage(browser, 375, 'light')
  try {
    for (const q of PARITY_CASES) {
      opened.length = 0
      await open(page, `${base}#${q}`)
      await page.waitForTimeout(150)
      const want = parsePrLink(q)
      if (want.ok) {
        if (JSON.stringify(opened) !== JSON.stringify([prLinkUri(want.link)])) fail(`"${q}": opened ${JSON.stringify(opened)}, the extension wants ${prLinkUri(want.link)}`)
      } else {
        if (opened.length) fail(`"${q}": a bad link opened ${JSON.stringify(opened)}`)
        const why = await page.locator('#why').textContent()
        if (!(await visible(page, '#why')) || why !== `Its "${want.error.param}" is ${want.error.reason}. Use the link in the pull request again.`) fail(`"${q}": why "${why}"`)
        if ((await page.locator('h1').textContent()) !== 'This link can\'t be opened') fail(`"${q}": heading`)
        if ((await visible(page, '#back')) || (await visible(page, '#elsewhere'))) fail(`"${q}": a bad link links back`)
      }
    }
    // A bad link never shows the help (nothing was tried), and stays put.
    await open(page, `${base}#url=https%3A%2F%2Fevil.example.com`)
    await page.waitForTimeout(2300)
    if (await visible(page, '#help')) fail('a bad link shows the help')
    if (!page.url().startsWith(base) || opened.length) fail(`a bad link went somewhere: ${page.url()} ${JSON.stringify(opened)}`)
    for (const o of await overflow(page)) fail(`bad link at 375: ${o}`)
    if (OUT) await page.screenshot({ path: path.join(OUT, 'broken-375-light.png'), fullPage: true })
    // The query is never read: values there are not a link.
    opened.length = 0
    await open(page, `${base}?${PARITY_CASES[0]}`)
    await page.waitForTimeout(150)
    if (opened.length) fail('values in the query opened a link')
    if (errors.length) fail(`parity: console: ${errors.join(' | ')}`)
  } finally { await close() }
}

const server = await serve()
const base = `http://127.0.0.1:${server.address().port}/code-notes/open/`
const browser = await launchChromium()
try {
  for (const width of [375, 1440]) for (const scheme of ['light', 'dark']) await goodLink(browser, base, width, scheme)
  await opened(browser, base)
  await cameBack(browser, base)
  await phone(browser, base)
  await parity(browser, base)
} finally {
  await browser.close()
  server.close()
}
if (problems.length) {
  console.error(`open page: ${problems.length} problem(s)\n${problems.map((p) => `  - ${p}`).join('\n')}`)
  process.exit(1)
}
console.log(`open page: OK (${PARITY_CASES.length} links, 375 and 1440 px, light and dark)`)
