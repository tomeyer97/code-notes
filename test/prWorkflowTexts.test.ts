// What Code Journeys: Add PR Tours to This Repo says (src/prs/workflowTexts.ts): merge which files into the default
// branch, a pin that differs, an older setup, a file left as it was; after an update, merge it or move a commit pin.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prTourWorkflow } from '../src/core/prTourRecipe'
import { updatePin } from '../src/prs/workflowPin'
import { ALREADY_THERE, mergeIt, OLDER_SETUP, setupMessage, updatedMessage, updateSha } from '../src/prs/workflowTexts'
import { OLD_SETUP } from './helpers/prWorkflows'

test('an older setup at this very version is still offered the update', () => {
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: OLD_SETUP.replace('v0.1.0', 'v1.2.3'), version: '1.2.3' }), { text: OLDER_SETUP, updatePin: true })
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

test('after an update: merge the workflow (and .gitattributes when marked); a commit pin is the person\'s to move', () => {
  assert.equal(updatedMessage({ updated: updatePin(OLD_SETUP, '1.2.3'), marked: false, version: '1.2.3' }), mergeIt(['pr-tour.yml']))
  assert.equal(updatedMessage({ updated: updatePin(OLD_SETUP, '1.2.3'), marked: true, version: '1.2.3' }), mergeIt(['pr-tour.yml', '.gitattributes']))
  const sha = 'a'.repeat(40)
  const pinned = updatePin(OLD_SETUP.replace('action@v0.1.0', `action@${sha} # v0.1.0`), '1.2.3')
  assert.equal(updatedMessage({ updated: pinned, marked: true, version: '1.2.3' }), updateSha('1.2.3'))
  assert.equal(updateSha('1.2.3'), 'Update the action\'s sha in pr-tour.yml to v1.2.3\'s commit, then merge it.')
  assert.equal(updatedMessage({ updated: pinned.replace('# v0.1.0', '# v1.2.3'), marked: false, version: '1.2.3' }), mergeIt(['pr-tour.yml']))
})
