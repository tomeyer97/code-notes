// The person's own tour of a pull request (src/prs/tour/personalTour.ts): saved outside the worktree, its folders made,
// and read back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { readPersonalTour, savePersonalTour } from '../src/prs/tour/personalTour'
import { REF, tourOn } from './helpers/prTours'

test('saved with its folders made, as JSON with its pr', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-personal-'))
  try {
    const file = path.join(dir, 'pr-tours', 'github.com', 'octo', 'hello', '7.json')
    await savePersonalTour(file, tourOn(['a.js', 'b.js']))
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).pr, REF)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('read back: the tour\'s JSON; a missing file, or one that is no object: undefined', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-personal-'))
  try {
    const file = path.join(dir, '7.json')
    assert.equal(await readPersonalTour(file), undefined)
    await savePersonalTour(file, tourOn(['a.js']))
    assert.deepEqual((await readPersonalTour(file))?.pr, REF)
    fs.writeFileSync(file, '"a string"')
    assert.equal(await readPersonalTour(file), undefined)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
