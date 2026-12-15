// Code Journeys: Add PR Tours to This Repo's files: the README's recipe pinned to the extension's version, written once (a
// file already there is never overwritten); the .gitattributes line that marks shared tours generated, added once; a
// GitHub remote or not. The pin of a workflow already there: test/prWorkflowPin.test.ts; what the command says:
// test/prWorkflowTexts.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { prTourWorkflow } from '../src/core/prTourRecipe'
import { GENERATED_TOURS } from '../src/core/prTour'
import { hasGithubRemote, markToursGenerated, toursUnmarked, writePrTourWorkflow } from '../src/prs/workflow/workflowFile'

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

test('.gitattributes: the generated-tours line is added (the file made when missing), never twice', async () => {
  assert.equal(GENERATED_TOURS, '.code-notes/tours/** linguist-generated=true')
  const d = tmp()
  const file = path.join(d, '.gitattributes')
  assert.equal(await toursUnmarked(d), true)
  assert.equal(fs.existsSync(file), false, 'asking writes nothing')
  assert.equal(await markToursGenerated(d), true)
  assert.equal(await toursUnmarked(d), false)
  assert.equal(fs.readFileSync(file, 'utf8'), `${GENERATED_TOURS}\n`)
  assert.equal(await markToursGenerated(d), false)
  assert.equal(fs.readFileSync(file, 'utf8'), `${GENERATED_TOURS}\n`)

  fs.writeFileSync(file, '*.png binary')
  assert.equal(await markToursGenerated(d), true)
  assert.equal(fs.readFileSync(file, 'utf8'), `*.png binary\n${GENERATED_TOURS}\n`, 'appended on its own line')
  fs.writeFileSync(file, '.code-notes/tours/**   linguist-generated=true\r\n')
  assert.equal(await markToursGenerated(d), false, 'the same line, spaced or with CRLF, counts')
})

test('a GitHub remote: github.com or a GitHub Enterprise host; none, a local path or another forge is not one', () => {
  const r = (url: string) => [{ name: 'origin', url }]
  assert.equal(hasGithubRemote(r('git@github.com:o/r.git')), true)
  assert.equal(hasGithubRemote(r('https://github.example.com/o/r')), true)
  assert.equal(hasGithubRemote([{ name: 'up', url: 'https://gitlab.com/o/r' }, { name: 'gh', url: 'https://github.com/o/r' }]), true)
  assert.equal(hasGithubRemote([]), false)
  assert.equal(hasGithubRemote(r('https://gitlab.com/o/r.git')), false)
  assert.equal(hasGithubRemote(r('/srv/git/r.git')), false)
  assert.equal(hasGithubRemote(r('https://notgithubby.com/o/r')), false)
})
