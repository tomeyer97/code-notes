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
  actionPin, ALREADY_THERE, GENERATED_TOURS, hasGithubRemote, isShaPin, markToursGenerated, mergeIt, OLDER_SETUP, pinIsCurrent, setupMessage, updatePin, updateSha, workflowIsCurrent,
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

// The workflow an earlier version wrote: on every push (synchronize), without checks: write.
const OLD_SETUP = `# Code Notes PR tours (an older setup)
name: PR tour
on:
  pull_request_target:
    types: [opened, synchronize, reopened]
permissions:
  pull-requests: write
  contents: read
jobs:
  comment:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: tomeyer97/code-notes/action@v0.1.0
        with:
          journeys-folder: docs/journeys
`

test('Update: an older workflow gets this version\'s triggers, permissions and pin; its own job and inputs stay', () => {
  const out = updatePin(OLD_SETUP, '1.2.3')
  const recipe = prTourWorkflow('1.2.3')
  assert.ok(out.includes(recipe.slice(recipe.indexOf('on:\n'), recipe.indexOf('jobs:\n'))), 'the recipe\'s on: and permissions:')
  assert.doesNotMatch(out, /synchronize/, 'no longer on every push')
  assert.match(out, /uses: tomeyer97\/code-notes\/action@v1\.2\.3\n {8}with:\n {10}journeys-folder: docs\/journeys\n/)
  assert.ok(out.startsWith('# Code Notes PR tours (an older setup)\nname: PR tour\n'))
  assert.ok(workflowIsCurrent(out, '1.2.3'))
  assert.equal(updatePin(out, '1.2.3'), out, 'nothing more the second time')
  assert.equal(updatePin(prTourWorkflow('0.1.0'), '1.2.3'), recipe)
  // No permissions block at all: the recipe's goes after on:.
  const bare = updatePin(OLD_SETUP.replace(/^permissions:\n(?: {2}.+\n)+/m, ''), '1.2.3')
  assert.ok(workflowIsCurrent(bare, '1.2.3'), bare)
})

test('Update with a commit pin: the sha is kept (its new commit can\'t be known offline) and the message asks for it', () => {
  const sha = 'a'.repeat(40)
  const pinned = OLD_SETUP.replace('action@v0.1.0', `action@${sha} # v0.1.0`)
  const out = updatePin(pinned, '1.2.3')
  assert.ok(out.includes(`action@${sha} # v0.1.0\n`))
  assert.doesNotMatch(out, /synchronize/)
  assert.equal(isShaPin(actionPin(out)), true)
  assert.equal(updateSha('1.2.3'), 'Update the action\'s sha in pr-tour.yml to v1.2.3\'s commit, then merge it.')
})

test('an older setup at this very version is still offered the update; the current recipe is not', () => {
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: OLD_SETUP.replace('v0.1.0', 'v1.2.3'), version: '1.2.3' }), { text: OLDER_SETUP, updatePin: true })
  assert.equal(workflowIsCurrent(prTourWorkflow('1.2.3'), '1.2.3'), true)
  assert.equal(workflowIsCurrent(OLD_SETUP, '1.2.3'), false)
})

test('what the command says: merge into the default branch (which files); a pin that differs; a file left as it was', () => {
  const w = prTourWorkflow('1.2.3')
  assert.deepEqual(setupMessage({ created: true, marked: true, workflow: w, version: '1.2.3' }), { text: mergeIt(['pr-tour.yml', '.gitattributes']), updatePin: false })
  assert.equal(mergeIt(['pr-tour.yml', '.gitattributes']), 'Merge pr-tour.yml and .gitattributes into the default branch: pull requests opened or reopened after that get the tour link (not the one adding them).')
  assert.deepEqual(setupMessage({ created: true, marked: false, workflow: w, version: '1.2.3' }).text, mergeIt(['pr-tour.yml']))
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: w, version: '1.2.3' }), { text: ALREADY_THERE, updatePin: false })
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: prTourWorkflow('1.0.0'), version: '1.2.3' }),
    { text: 'pr-tour.yml uses the action at v1.0.0; this extension is 1.2.3.', updatePin: true })
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: '# mine\n', version: '1.2.3' }), { text: ALREADY_THERE, updatePin: false })
})
