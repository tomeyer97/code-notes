// GitHub's answers read once for the Action and the extension (src/core/githubJson.ts): a profile's name, a fork's
// pull request (any case; a deleted head repository counts), and the "behind" rule both count with
// (src/core/ownFiles.ts movesTour).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forkOf, profileName, type RepoJson } from '../src/core/githubJson'
import { movesTour } from '../src/core/ownFiles'

test('profileName: the profile\'s name, trimmed; none, blank or not a string: no name', () => {
  assert.equal(profileName({ name: ' Ada Lovelace ' }), 'Ada Lovelace')
  for (const json of [{ name: '  ' }, { name: null }, { name: 42 }, {}, null, undefined]) assert.equal(profileName(json), undefined)
})

test('forkOf: the head repository is another than the base (in any case), or deleted; undefined when the JSON doesn\'t say', () => {
  const pull = (head: RepoJson) => ({ base: { repo: { full_name: 'octo/hello' } }, head: { ref: 'feat', repo: head } })
  assert.equal(forkOf(pull({ full_name: 'octo/hello' })), false)
  assert.equal(forkOf(pull({ full_name: 'Octo/Hello' })), false, 'GitHub\'s names are case-insensitive')
  assert.equal(forkOf(pull({ full_name: 'someone/hello' })), true)
  assert.equal(forkOf(pull(null)), true, 'its repository deleted')
  assert.equal(forkOf({ head: { ref: 'feat', repo: { full_name: 'octo/hello' } } }), undefined, 'no base repository')
  assert.equal(forkOf({ head: { ref: 'feat', repo: { full_name: 'octo/hello' } } }, 'OCTO/hello'), false, 'the base given (the Action\'s repository)')
  assert.equal(forkOf({ base: { repo: { full_name: 'octo/hello' } }, head: { ref: 'feat' } }), undefined, 'the head repository not said')
})

test('movesTour: a commit counts as new unless it changes only Code Journeys\' own files (a merge, listing none, counts)', () => {
  assert.equal(movesTour(['src/a.js']), true)
  assert.equal(movesTour(['.code-notes/tours/feat.json', 'src/a.js']), true)
  assert.equal(movesTour(['.code-notes/tours/feat.json', 'understanding/feat.json']), false)
  assert.equal(movesTour([]), true)
})
