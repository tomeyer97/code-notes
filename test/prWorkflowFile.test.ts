// Code Notes: Add PR Tours to This Repo's file: the README's recipe pinned to the extension's version, written once;
// a file already there is never overwritten.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { prTourWorkflow } from '../src/core/prTourRecipe'
import { writePrTourWorkflow } from '../src/prs/workflowFile'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pr-workflow-'))

test('writes .github/workflows/pr-tour.yml: the recipe of this version', async () => {
  const d = tmp()
  const r = await writePrTourWorkflow(d, '1.2.3')
  assert.deepEqual(r, { file: path.join(d, '.github', 'workflows', 'pr-tour.yml'), created: true })
  assert.equal(fs.readFileSync(r.file, 'utf8'), prTourWorkflow('1.2.3'))
  assert.match(prTourWorkflow('1.2.3'), /uses: tomeyer97\/code-notes\/action@v1\.2\.3\n$/)
})

test('a file already there is left as it is', async () => {
  const d = tmp()
  const file = path.join(d, '.github', 'workflows', 'pr-tour.yml')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '# mine\n')
  assert.deepEqual(await writePrTourWorkflow(d, '1.2.3'), { file, created: false })
  assert.equal(fs.readFileSync(file, 'utf8'), '# mine\n')
})

test('a folder that can\'t be written: the error, not "already there"', async () => {
  const d = tmp()
  fs.writeFileSync(path.join(d, '.github'), 'a file where the folder goes')
  await assert.rejects(writePrTourWorkflow(d, '1.2.3'))
})
