// The person's own tour of a pull request saved in the notes folder (src/prs/personalTour.ts): its folder ignores
// itself, so the worktree never shows it as a change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { personalTourPath } from '../src/core/prTour'
import { savePersonalTour } from '../src/prs/personalTour'
import { gitRepo } from './helpers/gitRepo'
import { REF, tourOn } from './helpers/prTours'

test('saved where the lookup finds it; git status stays clean', async () => {
  const repo = gitRepo()
  try {
    const file = path.join(repo.dir, personalTourPath('.code-notes', REF))
    await savePersonalTour(file, tourOn(['a.js', 'b.js']))
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).pr, REF)
    assert.equal(fs.readFileSync(path.join(repo.dir, '.code-notes/pr-tours/.gitignore'), 'utf8'), '*\n')
    assert.equal(repo.git('status', '--porcelain'), '')
  } finally { fs.rmSync(repo.dir, { recursive: true, force: true }) }
})
