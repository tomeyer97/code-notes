// Links in text someone else wrote (a pull request's tour, a thread): a command the card may not run reads as text
// (src/core/plainCommandLinks.ts), and a file link leads only into the workspace's own folders (src/core/linkInFolder.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plainCommandLinks } from '../src/core/plainCommandLinks'
import { linkInFolders, staysInside } from '../src/core/linkInFolder'

test('a link to a command the card may not run reads as its text; allowed ones and other links stay', () => {
  const allowed = ['codeNotes.openAt', 'codeNotes.nextStep']
  assert.equal(plainCommandLinks('[click](command:workbench.action.terminal.new) `code`', allowed), 'click `code`')
  assert.equal(plainCommandLinks('[next](command:codeNotes.nextStep)', allowed), '[next](command:codeNotes.nextStep)')
  assert.equal(plainCommandLinks('[a](command:codeNotes.openAt?%5B%22x%22%5D "hover")', allowed), '[a](command:codeNotes.openAt?%5B%22x%22%5D "hover")')
  assert.equal(plainCommandLinks('[x](command:evil.run?%5B1%5D "hi")', allowed), 'x')
  assert.equal(plainCommandLinks('[site](https://example.com)', allowed), '[site](https://example.com)')
})

test('a file link opens only inside one of the workspace\'s folders', () => {
  const ws = ['file:///home/alice/pr-wt/shop-pr-3']
  assert.equal(linkInFolders(ws, 'file:///home/alice/pr-wt/shop-pr-3', 'src/server.js'), true)
  assert.equal(linkInFolders(ws, 'file:///home/alice/.config/Code/User', 'settings.json'), false, 'another folder')
  assert.equal(linkInFolders(ws, 'file:///home/alice/pr-wt/shop-pr-3', '../../.ssh/id_rsa'), false, 'climbs out')
  assert.equal(staysInside('/etc/passwd'), false)
  assert.equal(staysInside('C:\\\\Users\\\\x'), false)
  assert.equal(staysInside('a/../../b'), false)
  assert.equal(staysInside('a/..b/c.js'), true, 'a name that starts with dots is a name')
})
