// The PR tour CLI's context (cli/pr-tour/env.ts): the journeys folder's default, the ref the badge is read from, a
// pull request object as the context. Reading a whole workflow environment: test/cli/pr-tour-comment.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { actionRef, contextFromPull, DEFAULT_JOURNEYS_FOLDER, type ContextBase } from '../cli/pr-tour/env'

const ROOT = path.join(__dirname, '../..')

test('the journeys folder defaults to codeNotes.journeys.folder\'s default', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(DEFAULT_JOURNEYS_FOLDER, Object.assign({}, ...pkg.contributes.configuration.map((c: { properties: object }) => c.properties))['codeNotes.journeys.folder'].default)
})

test('actionRef: the ref the action runs from (a tag, a branch or a commit); this release\'s tag otherwise', () => {
  const sha = 'f'.repeat(40)
  const cases: [NodeJS.ProcessEnv, string][] = [
    [{ PR_TOUR_ACTION_REF: 'v9.9.9' }, 'v9.9.9'],
    [{ PR_TOUR_ACTION_REF: 'feat/x' }, 'feat/x'],
    [{ PR_TOUR_ACTION_REF: sha }, sha],
    [{ PR_TOUR_ACTION_REF: '', GITHUB_ACTION_REF: 'refs/heads/main' }, 'main'],
    [{}, 'v1.2.3'],
    [{ PR_TOUR_ACTION_REF: '../../evil' }, 'v1.2.3'],
    [{ PR_TOUR_ACTION_REF: 'a b' }, 'v1.2.3'],
  ]
  for (const [env, ref] of cases) assert.equal(actionRef(env, '1.2.3'), ref, JSON.stringify(env))
})

test('contextFromPull: the pull request\'s number, commits, branches and author on the base; full commits only', () => {
  const base: ContextBase = {
    repo: 'o/shop', host: 'github.com', web: 'https://github.com', api: 'https://api.github.com', token: 't',
    journeysFolder: 'journeys', actionRef: 'v1.2.3', openPage: 'https://example.com/open/',
  }
  const head = 'a'.repeat(40)
  const pull = { number: 5, head: { sha: head, ref: 'feat/x' }, base: { sha: 'b'.repeat(40), ref: 'main' }, user: { login: 'ada' } }
  assert.deepEqual(contextFromPull(base, pull), {
    kind: 'pr',
    ctx: { ...base, pr: 5, head, headRef: 'feat/x', baseRef: 'main', baseSha: 'b'.repeat(40), author: 'ada' },
  })
  assert.deepEqual(contextFromPull(base, { ...pull, number: 0 }), { kind: 'error', why: 'the event has no pull request number' })
  const short = { ...pull, head: { sha: 'abc1234', ref: 'feat/x' } }
  assert.deepEqual(contextFromPull(base, short), { kind: 'error', why: 'the event has no head or base commit' })
})
