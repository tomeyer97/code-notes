// The pull request's page (src/prs/page/pageModel.ts) and what GitHub says of a pull request (src/prs/prInfo.ts): a
// tour is offered only when it is worth it (not for a small change: its diff instead; not for a closed or merged pull
// request: Remove this worktree instead), a tour this Code Journeys can't open is named with what to do, a fork's pull
// request is said.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NO_CLI, NO_DEPS, pageOf, smallLine, type PageInput } from '../src/prs/page/pageModel'
import { readPrInfo } from '../src/prs/prInfo'
import type { PassedOver } from '../src/prs/tour/tourLookup'

const BIG = [{ path: 'api/refunds.js', added: 120, removed: 4 }, { path: 'README.md', added: 2, removed: 0 }]
const base: PageInput = {
  n: 1, repo: 'octo/shop', host: 'github.com', branch: 'feature/refunds', base: 'main',
  info: { title: 'Refunds by staff', state: 'open' }, diff: { files: BIG.map((f) => f.path), numstat: BIG },
  steps: [6, 10], cli: true, fork: false, passedOver: [], rel: (f) => f.replace('/wt/', ''),
}

test('a change worth a tour: title, files (each with its path), Write (sized estimate) and Copy the prompt', () => {
  const p = pageOf(base)
  assert.equal(p.title, '#1 · Refunds by staff')
  assert.equal(p.sub, 'octo/shop · feature/refunds → main')
  assert.deepEqual(p.files?.groups.map((g) => g.paths), [['README.md'], ['api/refunds.js']])
  assert.deepEqual([p.write, p.estimate, p.copy, p.closed, p.notes], ['main', 'about 3 min', true, undefined, undefined])
})

test('a small change (docs only, or under 20 code lines): no tour offer, one line why (the diff opens instead)', () => {
  const docs = pageOf({ ...base, diff: { files: ['README.md'], numstat: [{ path: 'README.md', added: 2, removed: 2 }] } })
  assert.deepEqual([docs.write, docs.copy], ['none', false])
  assert.deepEqual(docs.notes, [{ text: 'Only docs changed: the diff is quicker than a tour.' }])
  assert.equal(smallLine([{ path: 'a.js', added: 3, removed: 1 }]), 'A small change (4 code lines): the diff is quicker than a tour.')
  const asked = pageOf({ ...base, diff: { files: ['a.js'], numstat: [{ path: 'a.js', added: 3, removed: 1 }] }, asked: true })
  assert.deepEqual([asked.write, asked.copy], ['main', true], '"Write my own" asks for it anyway')
})

test('closed or merged: said, no tour offer, Remove this worktree', () => {
  const merged = pageOf({ ...base, info: { title: 'x', state: 'merged', base: 'main' } })
  assert.deepEqual([merged.closed, merged.write, merged.copy, merged.remove], ['Merged into main', 'none', false, true])
  assert.equal(pageOf({ ...base, info: { state: 'closed' } }).closed, 'Closed without merging')
})

test('a tour this Code Journeys can\'t open: named with what to do; Write is only a link then', () => {
  const newer: PassedOver = { source: 'shared', file: '/wt/.code-notes/tours/x.json', why: 'format v3 is newer than this extension reads (v2)', kind: 'newer' }
  const broken: PassedOver = { source: 'shared', file: '/wt/.code-notes/tours/x.json', why: 'not valid JSON (line 12)', kind: 'broken', line: 12 }
  const p = pageOf({ ...base, passedOver: [newer] })
  assert.deepEqual(p.notes, [{ text: 'This PR\'s tour needs a newer Code Journeys.', action: { label: 'Update', id: 'update' } }])
  assert.equal(p.write, 'link')
  const b = pageOf({ ...base, passedOver: [broken] })
  assert.deepEqual(b.notes, [{ text: 'The tour in .code-notes/tours/x.json (line 12) can\'t be read.', action: { label: 'Open the file', id: 'openFile' }, warn: true }])
  assert.equal(pageOf({ ...base, passedOver: [{ ...broken, kind: 'other' }] }).write, 'main', 'another pull request\'s tour: not this one\'s, nothing to say')
})

test('a fork: said; without Claude Code: Copy the prompt only, one line why; another host is named', () => {
  assert.deepEqual(pageOf({ ...base, fork: true }).notes, [{ text: 'From a fork: its files may carry instructions aimed at your agent.', warn: true }])
  const noCli = pageOf({ ...base, cli: false })
  assert.deepEqual([noCli.write, noCli.copy, noCli.why], ['none', true, NO_CLI])
  assert.equal(pageOf({ ...base, host: 'git.example.com', info: undefined }).sub, 'git.example.com/octo/shop · feature/refunds → main')
  assert.equal(pageOf({ ...base, info: undefined }).title, 'Pull request #1')
})

test('GitHub\'s pull request: title, state (merged over closed), base', () => {
  assert.deepEqual(readPrInfo({ title: ' Refunds ', state: 'closed', merged_at: '2026-01-01', base: { ref: 'main' } }), { title: 'Refunds', state: 'merged', base: 'main' })
  assert.deepEqual(readPrInfo({ state: 'closed', merged_at: null }), { state: 'closed' })
  assert.deepEqual(readPrInfo(null), {})
})

test('no title and not signed in: one line to sign in; dependencies not installed: one line, not the PR\'s fault; from a tour: the way back', () => {
  const p = pageOf({ ...base, info: undefined, signIn: true, noDeps: true, back: '‹ Author\'s tour (4 steps)' })
  assert.equal(p.title, 'Pull request #1')
  assert.deepEqual(p.notes, [
    { text: 'Sign in to GitHub to see the title.', action: { label: 'Sign in', id: 'signin' } },
    { text: NO_DEPS },
  ])
  assert.equal(p.back, '‹ Author\'s tour (4 steps)')
  assert.equal(pageOf({ ...base, signIn: true }).notes, undefined, 'a title known: nothing to say')
})

test('with a tour of your own, Write rewrites it (asked first); your own tour that can\'t be read is named as yours, never by its path', () => {
  assert.equal(pageOf({ ...base, own: true }).rewrite, true)
  assert.equal(pageOf(base).rewrite, undefined)
  const broken = pageOf({ ...base, passedOver: [{ source: 'personal', file: '/home/me/.config/Code/User/globalStorage/x/pr-tours/github.com/octo/shop/1.json', why: 'not valid JSON (line 4)', kind: 'broken', line: 4 }], rel: (f) => `../../${f}` })
  assert.equal(broken.notes?.[0].text, 'Your tour (line 4) can\'t be read.')
})
