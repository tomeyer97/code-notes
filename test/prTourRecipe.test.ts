// The PR tours setup people copy: the README's and docs/pr-tours.md's workflow is exactly what Code Notes: Add PR
// Tours to This Repo writes, pinned to this version; action/action.yml runs the committed CLI with the inputs the docs
// name; any third-party action is pinned to a commit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { PR_TOUR_WORKFLOW, prTourWorkflow } from '../src/core/prTourRecipe'

const ROOT = path.join(__dirname, '../..')
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const version = JSON.parse(read('package.json')).version
const action = read('action/action.yml')

/** The fenced yaml blocks of a Markdown text. */
const yamlBlocks = (md: string) => [...md.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1])

test('the README and docs/pr-tours.md show the workflow the command writes, pinned to this version', () => {
  const recipe = prTourWorkflow(version)
  for (const doc of ['README.md', 'docs/pr-tours.md']) {
    const blocks = yamlBlocks(read(doc)).filter((b) => b.includes('tomeyer97/code-notes/action@'))
    assert.deepEqual(blocks, [recipe], `${doc}: one recipe, the command's`)
  }
  assert.match(read('README.md'), /^## PR tours$/m)
  assert.ok(read('README.md').includes(PR_TOUR_WORKFLOW))
})

test('every use of the action names this version\'s tag', () => {
  for (const doc of ['README.md', 'docs/pr-tours.md']) {
    const tags = [...read(doc).matchAll(/tomeyer97\/code-notes\/action@(\S+?)[`\s]/g)].map((m) => m[1])
    assert.ok(tags.length, doc)
    for (const t of tags) assert.ok(t === `v${version}` || t === 'v<version>', `${doc}: ${t}`)
  }
})

test('the recipe: pull_request_target on opened, synchronize and reopened; write pull requests, read contents; one step', () => {
  const r = prTourWorkflow(version)
  assert.match(r, /^on:\n {2}pull_request_target:\n {4}types: \[opened, synchronize, reopened\]$/m)
  assert.match(r, /^permissions:\n {2}pull-requests: write\n {2}contents: read$/m)
  assert.equal([...r.matchAll(/^ {6}- /gm)].length, 1)
  assert.match(r, new RegExp(`^ {6}- uses: tomeyer97/code-notes/action@v${version.replace(/\./g, '\\.')}$`, 'm'))
  assert.doesNotMatch(r, /actions\/checkout/, 'never checks out the pull request')
})

test('action.yml: a composite action running the committed CLI, with the token and journeys-folder inputs', () => {
  assert.match(action, /^ {2}using: composite$/m)
  assert.match(action, /^ {6}run: node "\$GITHUB_ACTION_PATH\/\.\.\/cli\/pr-tour\.mjs" comment$/m)
  assert.ok(fs.existsSync(path.join(ROOT, 'cli/pr-tour.mjs')))
  assert.match(action, /^ {2}token:\n(?: {4}.+\n)*? {4}default: \$\{\{ github\.token \}\}$/m)
  assert.match(action, /^ {2}journeys-folder:\n/m)
  assert.match(action, /^ {8}GITHUB_TOKEN: \$\{\{ inputs\.token \}\}$/m)
  assert.match(action, /^ {8}PR_TOUR_JOURNEYS_FOLDER: \$\{\{ inputs\.journeys-folder \}\}$/m)
  // A small structural check (no YAML parser among the dependencies): two-space indents, no tabs.
  for (const l of action.split('\n')) {
    assert.doesNotMatch(l, /\t/, l)
    assert.equal((l.length - l.trimStart().length) % 2, 0, l)
  }
})

test('third-party actions are pinned to a full commit', () => {
  for (const text of [action, prTourWorkflow(version)]) {
    for (const [, name, ref] of text.matchAll(/uses: ([\w.-]+\/[\w./-]+)@(\S+)/g)) {
      if (name.startsWith('tomeyer97/code-notes')) continue
      assert.match(ref, /^[0-9a-f]{40}$/, name)
    }
  }
})

test('the badge the comment shows is committed', () => {
  const svg = read('action/tour-badge.svg')
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(svg, /aria-label="Tour this PR in VS Code"/)
})
