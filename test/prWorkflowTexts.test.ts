// What Code Journeys: Add PR Tours to This Repo says (src/prs/workflow/workflowTexts.ts): merge which files into the
// default branch, a file left as it was; an out-of-date workflow: which of its pin, triggers and permissions Update
// changes; after an update, what changed and to merge it or move a commit pin.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prTourWorkflow } from '../src/core/prTourRecipe'
import { outdatedParts, updatePin } from '../src/prs/workflow/workflowPin'
import { ALREADY_THERE, MARK_QUESTION, mergeIt, setupMessage, updatedMessage, updateSha } from '../src/prs/workflow/workflowTexts'
import { OLD_SETUP, OLD_WIDE } from './helpers/prWorkflows'

test('an out-of-date workflow: the message names every part Update changes (pin, triggers, permissions)', () => {
  const at = (workflow: string) => setupMessage({ created: false, marked: false, workflow, version: '1.2.3' })
  assert.deepEqual(at(OLD_WIDE), {
    text: 'pr-tour.yml is out of date. Update changes its pin (v0.1.0 → v1.2.3), triggers and permissions.',
    outdated: ['pin', 'triggers', 'permissions'],
  })
  assert.deepEqual(at(prTourWorkflow('1.0.0')), { text: 'pr-tour.yml is out of date. Update changes its pin (v1.0.0 → v1.2.3).', outdated: ['pin'] })
  assert.equal(at(OLD_SETUP.replace('v0.1.0', 'v1.2.3')).text, 'pr-tour.yml is out of date. Update changes its triggers.', 'an older setup at this very version')
  const sha = 'a'.repeat(40)
  assert.equal(at(prTourWorkflow('1.0.0').replace('action@v1.0.0', `action@${sha} # v1.0.0`)).text, 'pr-tour.yml is out of date. Update changes its pin (a commit: you move it).')
})

test('what the command says: merge into the default branch (which files); a file left as it was', () => {
  const w = prTourWorkflow('1.2.3')
  assert.deepEqual(setupMessage({ created: true, marked: true, workflow: w, version: '1.2.3' }), { text: mergeIt(['pr-tour.yml', '.gitattributes']), outdated: [] })
  assert.equal(mergeIt(['pr-tour.yml', '.gitattributes']), 'Merge pr-tour.yml and .gitattributes into the default branch: pull requests opened or reopened after that get the tour link (not the one adding them).')
  assert.deepEqual(setupMessage({ created: true, marked: false, workflow: w, version: '1.2.3' }).text, mergeIt(['pr-tour.yml']))
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: w, version: '1.2.3' }), { text: ALREADY_THERE, outdated: [] })
  assert.deepEqual(setupMessage({ created: false, marked: false, unmarked: true, workflow: w, version: '1.2.3' }),
    { text: MARK_QUESTION, outdated: [], ask: 'mark' }, 'a workflow that was there: the .gitattributes line is asked about first')
  assert.equal(MARK_QUESTION, 'pr-tour.yml is there already. Add a .gitattributes line (shared tours collapsed on GitHub)?')
  assert.equal(setupMessage({ created: false, marked: false, unmarked: true, workflow: prTourWorkflow('1.0.0'), version: '1.2.3' }).text,
    'pr-tour.yml is out of date. Update changes its pin (v1.0.0 → v1.2.3), and adds a .gitattributes line (shared tours collapsed on GitHub).', 'Update names the line it adds')
  assert.deepEqual(setupMessage({ created: false, marked: false, workflow: '# mine\n', version: '1.2.3' }), { text: ALREADY_THERE, outdated: [] })
})

test('after an update: what changed, then merge the workflow (and .gitattributes when marked); a commit pin is the person\'s to move', () => {
  const changed = outdatedParts(OLD_WIDE, '1.2.3')
  const updated = updatePin(OLD_WIDE, '1.2.3')
  assert.equal(updatedMessage({ updated, changed, marked: false, version: '1.2.3' }), `Updated its pin (v1.2.3), triggers and permissions. ${mergeIt(['pr-tour.yml'])}`)
  assert.equal(updatedMessage({ updated, changed, marked: true, version: '1.2.3' }), `Updated its pin (v1.2.3), triggers and permissions. ${mergeIt(['pr-tour.yml', '.gitattributes'])}`)
  const sha = 'a'.repeat(40)
  const pinnedOld = OLD_SETUP.replace('action@v0.1.0', `action@${sha} # v0.1.0`)
  const pinned = updatePin(pinnedOld, '1.2.3')
  assert.equal(updatedMessage({ updated: pinned, changed: outdatedParts(pinnedOld, '1.2.3'), marked: true, version: '1.2.3' }), `Updated its triggers. ${updateSha('1.2.3')}`)
  assert.equal(updateSha('1.2.3'), 'Update the action\'s sha in pr-tour.yml to v1.2.3\'s commit, then merge it.')
})
