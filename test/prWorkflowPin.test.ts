// An existing PR tours workflow's pin, triggers and permissions (src/prs/workflow/workflowPin.ts): read, compared with
// this version's recipe, and brought up to date with everything else kept.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prTourWorkflow } from '../src/core/prTourRecipe'
import { actionPin, isShaPin, outdatedParts, pinIsCurrent, updatePin, workflowIsCurrent } from '../src/prs/workflow/workflowPin'
import { OLD_SETUP, OLD_WIDE } from './helpers/prWorkflows'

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

test('Update: an older workflow gets this version\'s triggers, permissions and pin; its own job and inputs stay', () => {
  const out = updatePin(OLD_SETUP, '1.2.3')
  const recipe = prTourWorkflow('1.2.3')
  assert.ok(out.includes(recipe.slice(recipe.indexOf('on:\n'), recipe.indexOf('jobs:\n'))), 'the recipe\'s on: and permissions:')
  assert.doesNotMatch(out, /synchronize/, 'no longer on every push')
  assert.match(out, /uses: tomeyer97\/code-notes\/action@v1\.2\.3\n {8}with:\n {10}journeys-folder: docs\/journeys\n/)
  assert.ok(out.startsWith('# Code Journeys PR tours (an older setup)\nname: PR tour\n'))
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
})

test('a commit pin is a full sha; a tag or a branch is not', () => {
  assert.equal(isShaPin({ ref: 'a'.repeat(40) }), true)
  assert.equal(isShaPin({ ref: 'v1.2.3' }), false)
  assert.equal(isShaPin({ ref: 'a'.repeat(12) }), false)
  assert.equal(isShaPin(undefined), false)
})

test('the workflow at this version whose triggers are an older setup\'s is not current', () => {
  assert.equal(workflowIsCurrent(prTourWorkflow('1.2.3'), '1.2.3'), true)
  assert.equal(workflowIsCurrent(OLD_SETUP, '1.2.3'), false)
  assert.equal(workflowIsCurrent(OLD_SETUP.replace('v0.1.0', 'v1.2.3'), '1.2.3'), false)
})

test('a workflow that still grants checks: write (for the check run an older version posted) is current: harmless', () => {
  const w = prTourWorkflow('1.2.3').replace('  pull-requests: write\n', '  pull-requests: write\n  checks: write\n')
  assert.ok(w.includes('checks: write'))
  assert.equal(workflowIsCurrent(w, '1.2.3'), true)
})

test('outdatedParts: the pin, triggers and permissions that differ; Update changes only those', () => {
  assert.deepEqual(outdatedParts(OLD_SETUP, '1.2.3'), ['pin', 'triggers'])
  assert.deepEqual(outdatedParts(OLD_WIDE, '1.2.3'), ['pin', 'triggers', 'permissions'])
  assert.match(updatePin(OLD_WIDE, '1.2.3'), /^permissions:\n {2}pull-requests: write\n {2}contents: read\n/m)
  assert.deepEqual(outdatedParts(prTourWorkflow('1.0.0'), '1.2.3'), ['pin'])
  assert.deepEqual(outdatedParts(prTourWorkflow('1.2.3'), '1.2.3'), [])
  assert.deepEqual(outdatedParts('# mine\n', '1.2.3'), [], 'not a workflow of the action')
  // A pin-only update keeps the old grant of checks: write (harmless) as it was.
  const withChecks = prTourWorkflow('1.0.0').replace('  pull-requests: write\n', '  pull-requests: write\n  checks: write\n')
  assert.equal(updatePin(withChecks, '1.2.3'), prTourWorkflow('1.2.3').replace('  pull-requests: write\n', '  pull-requests: write\n  checks: write\n'))
})

test('the editor touches only its lines: quoted keys, a pin line with a note, comments and blank lines kept as they are', () => {
  const text = [
    '# mine', '"on":', '  push:', '', 'jobs:', '  c:', '    steps:', '      - uses: tomeyer97/code-notes/action@v0.1.0   ', '',
  ].join('\n')
  const out = updatePin(text, '1.2.3')
  const recipe = prTourWorkflow('1.2.3')
  assert.ok(out.startsWith(`# mine\n${recipe.slice(recipe.indexOf('on:\n'), recipe.indexOf('jobs:\n'))}\njobs:\n`), out)
  assert.ok(out.endsWith('      - uses: tomeyer97/code-notes/action@v1.2.3\n'), out)
  assert.equal(actionPin('- uses: other/action@v1\n- uses: tomeyer97/code-notes/action/x@v2\n'), undefined, 'only this action\'s step')
})
