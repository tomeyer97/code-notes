// What opening a pull request says (src/prs/open/openTexts.ts): the progress title and the questions on the way, with
// their buttons. (The question about edits and the line after it opened: prWorktree.test.ts.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkedOutHere, hostQuestion, notOpened, openingTitle, ownCheckoutQuestion, switchQuestion } from '../src/prs/open/openTexts'

test('the progress title names the pull request (its host when not github.com)', () => {
  assert.equal(openingTitle({ host: 'github.com', repo: 'octo/shop', pr: 7 }), 'Opening pull request #7 of octo/shop…')
  assert.match(openingTitle({ host: 'git.example.com', repo: 'team/app', pr: 3 }), /^Opening pull request #3 of git\.example\.com\/team\/app…$/)
})

test('a host other than github.com: asked once, with what would be fetched from where', () => {
  const q = hostQuestion({ host: 'git.example.com', repo: 'team/app' })
  assert.equal(q.message, 'Open pull requests from git.example.com?')
  assert.match(q.detail, /^This link is to git\.example\.com\/team\/app, not github\.com\./)
  assert.equal(q.yes, 'Open from git.example.com')
})

test('the own checkout, unsaved files, not opened', () => {
  assert.equal(ownCheckoutQuestion('feat/x', 7).message, 'Your clone has feat/x checked out.')
  assert.match(ownCheckoutQuestion('feat/x', 7).detail, /^Open pull request #7 there, on your branch/)
  assert.equal(checkedOutHere('feat/x'), 'feat/x is checked out in this window.')
  assert.deepEqual(switchQuestion(7, ['/w/src/a.js']), { message: 'Switch this window to pull request #7?', detail: 'a.js has unsaved changes.' })
  assert.equal(switchQuestion(7, ['/w/a.js', '/w/b.js']).detail, 'a.js and b.js have unsaved changes.')
  assert.equal(notOpened(7), 'Pull request #7 was not opened.')
})
