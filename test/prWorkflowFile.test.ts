// Code Notes: Add PR Tours to This Repo's files and checks: the README's recipe pinned to the extension's version,
// written once (a file already there is never overwritten); the .gitattributes line that marks shared tours generated,
// added once; a GitHub remote or not; an existing workflow's pin, and updating it; what the command says.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { prTourWorkflow } from '../src/core/prTourRecipe'
import {
  actionPin, ALREADY_THERE, GENERATED_TOURS, hasGithubRemote, markToursGenerated, mergeIt, pinIsCurrent, setupMessage, updatePin,
  writePrTourWorkflow,
} from '../src/prs/workflowFile'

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
  assert.equal(await markToursGenerated(d), true)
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

test('the pin of an existing workflow: a tag, a branch, a commit with its version noted', () => {
  assert.deepEqual(actionPin(prTourWorkflow('1.2.3')), { ref: 'v1.2.3' })
  assert.deepEqual(actionPin('    - uses: tomeyer97/code-notes/action@prt/C-pr-comment\n'), { ref: 'prt/C-pr-comment' })
  const sha = 'a'.repeat(40)
  assert.deepEqual(actionPin(`      - uses: tomeyer97/code-notes/action@${sha} # v1.2.3\n`), { ref: sha, note: 'v1.2.3' })
  assert.equal(actionPin('steps:\n  - run: echo\n'), undefined)
  assert.equal(pinIsCurrent({ ref: 'v1.2.3' }, '1.2.3'), true)
  assert.equal(pinIsCurrent({ ref: sha, note: 'v1.2.3' }, '1.2.3'), true)
  assert.equal(pinIsCurrent({ ref: 'v1.2.2' }, '1.2.3'), false)
})

test('Update the pin: the pin moves to this version and checks: write is added; the rest is left as it was', () => {
  const old = prTourWorkflow('0.1.0').replace('  checks: write\n', '').replace('reopened]', 'reopened, ready_for_review]')
  const out = updatePin(old, '1.2.3')
  assert.match(out, /uses: tomeyer97\/code-notes\/action@v1\.2\.3\n/)
  assert.match(out, /^ {2}pull-requests: write\n {2}checks: write\n/m)
  assert.ok(out.includes('ready_for_review'))
  assert.equal(updatePin(out, '1.2.3'), out, 'nothing more the second time')
  assert.equal(updatePin(prTourWorkflow('0.1.0'), '1.2.3'), prTourWorkflow('1.2.3'))
})

test('what the command says: merge into the default branch (which files); a pin that differs; a file left as it was', () => {
  const w = prTourWorkflow('1.2.3')
  assert.deepEqual(setupMessage({ created: true, marked: true, workflow: w, version: '1.2.3' }), { text: mergeIt(['pr-tour.yml', '.gitattributes']), updatePin: false })
  assert.equal(mergeIt(['pr-tour.yml', '.gitattributes']), 'Merge pr-tour.yml and .gitattributes into the default branch: pull requests opened or pushed to after that get the tour link (not the one adding them).')
  assert.deepEqual(setupMessage({ created: true, marked: false, workflow: w, version: '1.2.3' }).text, mergeIt(['pr-tour.yml']))
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: w, version: '1.2.3' }), { text: ALREADY_THERE, updatePin: false })
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: prTourWorkflow('1.0.0'), version: '1.2.3' }),
    { text: 'pr-tour.yml uses the action at v1.0.0; this extension is 1.2.3.', updatePin: true })
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: '# mine\n', version: '1.2.3' }), { text: ALREADY_THERE, updatePin: false })
})
