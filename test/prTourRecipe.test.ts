// The PR tours setup people copy: the README's and docs/pr-tours.md's workflow is exactly what Code Notes: Add PR
// Tours to This Repo writes, pinned to this version; action/action.yml runs the committed CLI with the inputs the docs
// name; any third-party action is pinned to a commit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { execFileSync } from 'child_process'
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

test('the recipe: pull_request_target on opened, reopened and ready_for_review, a push only when a shared tour changed; write pull requests and checks, read contents; one step', () => {
  const r = prTourWorkflow(version)
  assert.match(r, /^on:\n {2}pull_request_target:\n {4}types: \[opened, reopened, ready_for_review\]\n {2}push:\n {4}branches-ignore: \[main, master\]\n {4}paths: \['\.code-notes\/tours\/\*\*', 'understanding\/\*\*'\]$/m)
  assert.doesNotMatch(r, /synchronize/, 'not on every push: a private repository pays a minute for each run')
  assert.match(r, /^permissions:\n {2}pull-requests: write\n {2}checks: write\n {2}contents: read$/m)
  assert.equal([...r.matchAll(/^ {6}- /gm)].length, 1)
  assert.match(r, new RegExp(`^ {6}- uses: tomeyer97/code-notes/action@v${version.replace(/\./g, '\\.')}$`, 'm'))
  assert.doesNotMatch(r, /actions\/checkout/, 'never checks out the pull request')
})

test('action.yml: a composite action running the committed CLI, with the token, journeys-folder and open-page inputs', () => {
  assert.match(action, /^ {2}using: composite$/m)
  assert.match(action, /^ {6}run: node "\$GITHUB_ACTION_PATH\/\.\.\/cli\/pr-tour\.mjs" comment$/m)
  assert.ok(fs.existsSync(path.join(ROOT, 'cli/pr-tour.mjs')))
  assert.match(action, /^ {2}token:\n(?: {4}.+\n)*? {4}default: \$\{\{ github\.token \}\}$/m)
  assert.match(action, /^ {2}journeys-folder:\n/m)
  assert.match(action, /^ {8}GITHUB_TOKEN: \$\{\{ inputs\.token \}\}$/m)
  assert.match(action, /^ {8}PR_TOUR_JOURNEYS_FOLDER: \$\{\{ inputs\.journeys-folder \}\}$/m)
  assert.match(action, /^ {2}open-page:\n(?: {4}.+\n)*? {4}default: https:\/\/tomeyer97\.github\.io\/code-notes\/open\/$/m, 'the open page by default')
  assert.match(action, /^ {8}PR_TOUR_OPEN_PAGE: \$\{\{ inputs\.open-page \}\}$/m)
  assert.match(action, /^ {8}PR_TOUR_ACTION_REF: \$\{\{ github\.action_ref \}\}$/m, 'the badge comes from the ref the action runs from')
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

// The release check: the setup command pins `action@v<version>`, so the tag v<version> must hold the action, the CLI it
// runs and the badge the comment shows. CI runs this on the tag itself (release.yml → ci.yml), so a tag without them
// fails its release.
test('the files `action@v<version>` needs are committed at this version: action.yml, the CLI it runs, the badge', () => {
  const tracked = (f: string) => execFileSync('git', ['ls-files', '--error-unmatch', f], { cwd: ROOT, stdio: 'pipe' }).toString().trim()
  for (const f of ['action/action.yml', 'cli/pr-tour.mjs', 'action/tour-badge.svg']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), f)
    assert.doesNotThrow(() => tracked(f), `${f} is not committed: the tag v${version} would not have it`)
  }
  assert.match(prTourWorkflow(version), new RegExp(`action@v${version.replace(/\./g, '\\.')}\n`))
  assert.ok(read('CONTRIBUTING.md').includes('action/action.yml'), 'CONTRIBUTING.md says what a release tag must hold')
})
