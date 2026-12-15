// What an agent is told to write a pull request's tour (src/core/prTourPrompt.ts), the step range by the change's size
// (src/prs/tour/tourShape.ts: the check's tourSize), and how the tour Claude wrote is judged
// (src/prs/page/stagedTour.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyPrompt, diffRange, promptMode, writePrompt, type PrChange } from '../src/core/prTourPrompt'
import { tourShape } from '../src/prs/tour/tourShape'
import { stepCountProblem, tourCheckProblems } from '../src/prs/page/stagedTour'
import { HEAD, REF } from './helpers/prTours'
import { addStepsChange, addStepsTarget } from '../src/prs/tour/addSteps'

const FROM = 'b'.repeat(40)
const change: PrChange = { ref: REF, base: 'main', from: FROM, steps: [4, 7], kind: 'code' }
const OUTPUT = '/home/me/.config/Code/User/globalStorage/x/pr-tours/github.com/octo/hello/7.json'
const SKILL = '/home/me/.vscode/extensions/x/skills/code-journey'

test('copy the prompt: self-contained, naming the diff range, the code-journey skill by its path and the exact output path', () => {
  const p = copyPrompt({ ...change, output: OUTPUT, skill: SKILL })
  assert.ok(p.startsWith(`Read ${SKILL}/SKILL.md and follow it (the code-journey skill; its script is ${SKILL}/scripts/journey.py) to write a tour of pull request #7 of octo/hello`), p.split('\n')[0])
  assert.match(p, /every changed hunk is on \(or inside\) a step's lines/, 'a tour never skips part of the change')
  assert.ok(!p.includes('Dropping refundReport'), 'no example title from another pull request')
  assert.ok(p.includes(`git diff ${FROM}...${HEAD} -- . ':(exclude)understanding' ':(exclude).code-notes' `), 'the diff range, without Code Journeys\' own files (a shared tour, the check)')
  assert.match(p, /No step on the files the diff leaves out/)
  assert.match(p, /the last step's details end with "Not covered: a\.js, b\.js", naming each changed file no step shows/)
  assert.ok(p.includes(`(${FROM.slice(0, 7)} is where it left main)`))
  assert.ok(p.includes(`Save the journey file as ${OUTPUT}`), 'the output path')
  assert.ok(p.includes(`"pr":{"host":"github.com","repo":"octo/hello","number":7,"head":"${HEAD}"}`), 'the pr field to add')
  assert.match(p, /4-7 steps through the changed code AND the unchanged code it depends on/)
  assert.match(p, /except its step count \(6-14 is for a journey of the repository; this tour has 4-7\)/)
  assert.match(p, /Code Journeys opens the tour as soon as that file is there\.$/)
})

test('the kinds of change get the check\'s rules: documentation, a removal', () => {
  assert.match(copyPrompt({ ...change, kind: 'docs', steps: [2, 3], output: OUTPUT, skill: SKILL }), /2-3 steps on the edited text and on the EXISTING code it describes/)
  assert.match(copyPrompt({ ...change, kind: 'removal', steps: [2, 3], output: OUTPUT, skill: SKILL }), /where the removed code used to be called/)
})

test('write: Claude Code with the skill writes one journey, slug tour, into the staging folder', () => {
  const p = writePrompt({ ...change, skill: '/ext/skills/code-journey', bundled: true, stage: '.code-notes/.writing/x1' })
  assert.match(p, /^Read \/ext\/skills\/code-journey\/SKILL.md and follow it exactly/)
  assert.ok(p.includes('slug `tour`, always with `--dir .code-notes/.writing/x1`'))
  assert.ok(p.includes(diffRange(change)))
  assert.ok(!p.includes('Save the journey file as'), 'the extension saves it, not Claude')
  assert.match(writePrompt({ ...change, skill: '/s', bundled: false, stage: 's' }), /^Use the code-journey skill to write a tour/)
})

test('size → step range: the check\'s tour rules (2-3 small, 2-4, 4-7, 6-10 large, 6-12 from 300 lines; documentation and removals 2-3)', () => {
  const shape = (added: number, removed: number, docsOnly = false) => tourShape({ added, removed, docsOnly })
  assert.deepEqual(shape(5, 2), { kind: 'code', steps: [2, 3] })
  assert.deepEqual(shape(12, 3), { kind: 'code', steps: [2, 4] })
  assert.deepEqual(shape(40, 10), { kind: 'code', steps: [4, 7] })
  assert.deepEqual(shape(200, 40), { kind: 'code', steps: [6, 10] })
  assert.deepEqual(shape(300, 40), { kind: 'code', steps: [6, 12] })
  assert.deepEqual(shape(200, 0, true), { kind: 'docs', steps: [2, 3] })
  assert.deepEqual(shape(0, 120), { kind: 'removal', steps: [2, 3] })
})

test('the tour Claude wrote: every journey.py problem counts but its 6-14 step count; the count is the change\'s', () => {
  const out = ['PROBLEM: 3 steps (want 6-14)', 'PROBLEM: step 2: its title is 90 characters', 'WARNING: step 1: a bare ref', 'OK'].join('\n')
  assert.deepEqual(tourCheckProblems(out), ['PROBLEM: step 2: its title is 90 characters'])
  assert.equal(stepCountProblem(3, [2, 3]), undefined)
  assert.equal(stepCountProblem(5, [2, 3]), '5 steps: a tour of this change has 2-3')
})

test('copy the prompt starts with the folder to work in: the pull request\'s checkout at its head', () => {
  const p = copyPrompt({ ...change, output: OUTPUT, skill: SKILL, cwd: '/home/me/src/hello.worktrees/hello-pr-7' })
  assert.equal(p.split('\n')[0], `Work in /home/me/src/hello.worktrees/hello-pr-7 (the pull request's checkout at ${HEAD.slice(0, 7)}).`)
})

test('add steps for the new changes: the tour it starts from, the new commits only, its own steps kept', () => {
  const OLD = 'c'.repeat(40)
  const shown = { source: 'shared' as const, file: '/wt/.code-notes/tours/x.json', tour: { steps: [{}, {}, {}, {}], pr: { ...REF, head: OLD, sharedBy: 'Ann' } }, pr: { ...REF, head: OLD } }
  const c = addStepsChange(shown, { base: 'main', from: FROM, added: 40, removed: 2, docsOnly: false }, REF)!
  assert.deepEqual([c.steps, c.since], [[4, 7], { commit: OLD, tour: '/wt/.code-notes/tours/x.json' }])
  assert.equal(addStepsChange({ ...shown, pr: REF }, { base: 'main', from: FROM, added: 40, removed: 2, docsOnly: false }, REF), undefined, 'current: nothing to add')
  const p = writePrompt({ ...c, skill: SKILL, bundled: true, stage: '/tmp/stage' })
  assert.match(p, /add steps to the tour of pull request #7 of octo\/hello for the commits pushed since it was written/)
  assert.ok(p.includes(`git diff ${OLD}..${HEAD} -- . `), 'only the new commits')
  assert.ok(p.includes('Start from the tour in /wt/.code-notes/tours/x.json'))
  assert.match(p, /4-7 steps in all/)
  assert.match(p, /No step on the files the diff leaves out/, 'the rules both modes share, in the same words')
  assert.match(p, /except its step count \(6-14 is for a journey of the repository; this tour has 4-7\)/)
  assert.deepEqual([promptMode(c).title(7), promptMode(change).title(7)], ['Adding steps to the tour of #7', 'Writing the tour of #7'])
  // The result is the person's: their copy of the author's tour, keeping which tour it is of and who shared it.
  const target = addStepsTarget(shown, { personalFile: '/s/7.json', copyFile: '/s/7.author.json' })
  assert.equal(target.file, '/s/7.author.json')
  assert.equal((target.keep.pr as { sharedBy: string }).sharedBy, 'Ann')
  assert.equal(typeof target.keep.copyOf, 'string')
  assert.deepEqual(addStepsTarget({ ...shown, source: 'personal' }, { personalFile: '/s/7.json', copyFile: '/s/7.author.json' }), { file: '/s/7.json', keep: {} })
})
