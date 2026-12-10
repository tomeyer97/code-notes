// The person's own tour of a pull request (src/prs/personalTour.ts): saved outside the worktree, its folders made.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { savePersonalTour } from '../src/prs/personalTour'
import { REF, tourOn } from './helpers/prTours'

test('saved with its folders made, as JSON with its pr', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-personal-'))
  try {
    const file = path.join(dir, 'pr-tours', 'github.com', 'octo', 'hello', '7.json')
    await savePersonalTour(file, tourOn(['a.js', 'b.js']))
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).pr, REF)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
