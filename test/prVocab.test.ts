// The pull requests feature's small words (src/prs/prVocab.ts) and a pull request's page on its host (src/core/prLink.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prWebUrl } from '../src/core/prLink'
import { prRowLabel } from '../src/prs/prVocab'

test('a row label: the number, with the name when there is one', () => {
  assert.equal(prRowLabel(2, 'Fix README typos'), '#2 · Fix README typos')
  assert.equal(prRowLabel(2, 'feat/x'), '#2 · feat/x')
  assert.equal(prRowLabel(2), '#2')
  assert.equal(prRowLabel(2, ''), '#2')
})

test('the pull request\'s page on its host', () => {
  assert.equal(prWebUrl({ host: 'github.com', repo: 'octo/shop', pr: 7 }), 'https://github.com/octo/shop/pull/7')
  assert.equal(prWebUrl({ host: 'git.example.com:8443', repo: 'team/app', pr: 12 }), 'https://git.example.com:8443/team/app/pull/12')
})
