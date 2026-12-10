import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { INTENT_TTL_MS, intentFile, takeIntent, writeIntent } from '../src/prs/window/intent'
import type { PrLink } from '../src/core/prLink'

const LINK: PrLink = { repo: 'octo/hello', pr: 42, head: 'a'.repeat(40), branch: 'feat/x', base: 'main', author: 'someone', host: 'github.com' }
const T0 = new Date('2026-01-01T10:00:00Z')
const later = (ms: number) => new Date(T0.getTime() + ms)

function storage(): string { return fs.mkdtempSync(path.join(os.tmpdir(), 'cn-intent-')) }

test('the intent is written for the worktree, read once by its window, then gone', async () => {
  const dir = storage()
  try {
    const wt = path.join(dir, 'hello.worktrees', 'pr-42')
    await writeIntent(dir, wt, LINK, 'b'.repeat(40), T0)
    assert.ok(fs.existsSync(intentFile(dir, wt)))
    assert.equal(await takeIntent(dir, path.join(dir, 'other'), later(1000)), undefined, 'another folder has none')
    const got = await takeIntent(dir, wt, later(60_000))
    assert.deepEqual(got, {
      repo: 'octo/hello', pr: 42, head: 'b'.repeat(40), host: 'github.com', worktree: path.resolve(wt), createdAt: T0.toISOString(),
      branch: 'feat/x', base: 'main', author: 'someone',
    })
    assert.equal(await takeIntent(dir, wt, later(61_000)), undefined, 'taken once')
    assert.ok(!fs.existsSync(intentFile(dir, wt)), 'deleted')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('an intent older than ten minutes is stale: ignored and deleted', async () => {
  const dir = storage()
  try {
    const wt = path.join(dir, 'pr-1')
    await writeIntent(dir, wt, LINK, LINK.head, T0)
    assert.equal(await takeIntent(dir, wt, later(INTENT_TTL_MS + 1)), undefined)
    assert.ok(!fs.existsSync(intentFile(dir, wt)))
    await writeIntent(dir, wt, LINK, LINK.head, T0)
    assert.ok(await takeIntent(dir, wt, later(INTENT_TTL_MS)), 'ten minutes exactly is still fresh')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('a second link for the same worktree replaces the first; a broken file is no intent', async () => {
  const dir = storage()
  try {
    const wt = path.join(dir, 'pr-1')
    await writeIntent(dir, wt, LINK, 'a'.repeat(40), T0)
    await writeIntent(dir, wt, LINK, 'c'.repeat(40), later(5000))
    assert.equal((await takeIntent(dir, wt, later(6000)))?.head, 'c'.repeat(40))
    fs.writeFileSync(intentFile(dir, wt), '{not json')
    assert.equal(await takeIntent(dir, wt, later(7000)), undefined)
    assert.ok(!fs.existsSync(intentFile(dir, wt)))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
