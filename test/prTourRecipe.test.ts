// The PR tours setup people copy: the README's and docs/pr-tours.md's workflow is exactly what Code Journeys: Add PR
// Tours to This Repo writes, pinned to this version; action/action.yml runs the committed CLI with the inputs the docs
// name; any third-party action is pinned to a commit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { ACTION, LINK_AUTHORITY, OPEN_PAGE, REPO } from '../src/core/prLink'
import { isOwnFile, TOUR_FOLDERS } from '../src/core/ownFiles'
import { ADD_PR_TOURS, PR_TOUR_WORKFLOW, prTourWorkflow } from '../src/core/prTourRecipe'
import { actionVars } from '../cli/pr-tour/env'

const ROOT = path.join(__dirname, '../..')
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const version = JSON.parse(read('package.json')).version
const action = read('action/action.yml')

/** The fenced yaml blocks of a Markdown text. */
const yamlBlocks = (md: string) => [...md.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1])

test('the README and docs/pr-tours.md show the workflow the command writes, pinned to this version', () => {
  const recipe = prTourWorkflow(version)
  for (const doc of ['README.md', 'docs/pr-tours.md']) {
    const blocks = yamlBlocks(read(doc)).filter((b) => b.includes(`${ACTION}@`))
    assert.deepEqual(blocks, [recipe], `${doc}: one recipe, the command's`)
  }
  assert.match(read('README.md'), /^## PR tours$/m)
  assert.ok(read('README.md').includes(PR_TOUR_WORKFLOW))
})

test('every use of the action names this version\'s tag', () => {
  for (const doc of ['README.md', 'docs/pr-tours.md']) {
    const tags = [...read(doc).matchAll(new RegExp(`${ACTION}@(\\S+?)[\`\\s]`, 'g'))].map((m) => m[1])
    assert.ok(tags.length, doc)
    for (const t of tags) assert.ok(t === `v${version}` || t === 'v<version>', `${doc}: ${t}`)
  }
})

test('the recipe: pull_request_target on opened, reopened and ready_for_review, a push only when a shared tour changed; write pull requests, read contents (no check run); one step', () => {
  const r = prTourWorkflow(version)
  assert.match(r, /^on:\n {2}pull_request_target:\n {4}types: \[opened, reopened, ready_for_review\]\n {2}push:\n {4}branches-ignore: \[main, master\]\n {4}paths: \['\.code-notes\/tours\/\*\*', 'understanding\/\*\*'\]$/m)
  assert.doesNotMatch(r, /synchronize/, 'not on every push: a private repository pays a minute for each run')
  assert.match(r, /^permissions:\n {2}pull-requests: write\n {2}contents: read$/m)
  assert.doesNotMatch(r, /checks:/, 'no check run: the comment is the one entry')
  assert.equal([...r.matchAll(/^ {6}- /gm)].length, 1)
  assert.match(r, new RegExp(`^ {6}- uses: ${ACTION}@v${version.replace(/\./g, '\\.')}$`, 'm'))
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
  assert.equal(/^ {2}open-page:\n(?: {4}.+\n)*? {4}default: (\S+)$/m.exec(action)?.[1], '\'\'', 'empty: the CLI falls back to OPEN_PAGE, the URL\'s one home')
  assert.match(action, /^ {8}PR_TOUR_OPEN_PAGE: \$\{\{ inputs\.open-page \}\}$/m)
  assert.match(action, /^ {8}PR_TOUR_ACTION_REF: \$\{\{ github\.action_ref \}\}$/m, 'the badge comes from the ref the action runs from')
  // A small structural check (no YAML parser among the dependencies): two-space indents, no tabs.
  for (const l of action.split('\n')) {
    assert.doesNotMatch(l, /\t/, l)
    assert.equal((l.length - l.trimStart().length) % 2, 0, l)
  }
})

test('the files that can\'t import REPO name the same repository: the action\'s default page, the open page\'s links', () => {
  assert.equal(ACTION, `${REPO}/action`)
  assert.equal(OPEN_PAGE, `https://${REPO.replace('/', '.github.io/')}/open/`)
  assert.ok(!action.includes(OPEN_PAGE), 'action.yml leaves the open page\'s URL to the CLI (OPEN_PAGE)')
  const page = read('docs/open/index.html')
  assert.ok(page.includes(`https://github.com/${REPO}#pr-tours`), 'docs/open/index.html: About PR tours')
  assert.ok(page.includes(`https://open-vsx.org/extension/${LINK_AUTHORITY.replace('.', '/')}`), 'docs/open/index.html: Open VSX')
  assert.ok(page.includes(`itemName=${LINK_AUTHORITY}`), 'docs/open/index.html: Marketplace')
})

test('third-party actions are pinned to a full commit', () => {
  for (const text of [action, prTourWorkflow(version)]) {
    for (const [, name, ref] of text.matchAll(/uses: ([\w.-]+\/[\w./-]+)@(\S+)/g)) {
      if (name.startsWith(REPO)) continue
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

test('the workflow\'s push paths are the folders a tour is kept in, and those are Code Journeys\' own files', () => {
  const paths = /^ {4}paths: \[(.*)\]$/m.exec(prTourWorkflow(version))?.[1]
  assert.equal(paths, TOUR_FOLDERS.map((d) => `'${d}/**'`).join(', '))
  for (const d of TOUR_FOLDERS) assert.ok(isOwnFile(`${d}/x.json`), d)
})

test('action.yml sets exactly the variables the CLI reads and lists in its help (cli/pr-tour/env.ts actionVars)', () => {
  const set = [...action.matchAll(/^ {8}(PR_TOUR_\w+):/gm)].map((m) => m[1])
  assert.deepEqual(set, actionVars(version).map((v) => v.name))
})

test('the command the PR comment names is package.json\'s Add PR Tours command, by its title', () => {
  const cmds: { command: string; title: string }[] = JSON.parse(read('package.json')).contributes.commands
  assert.equal(cmds.find((c) => c.command === 'codeNotes.addPrTours')?.title, ADD_PR_TOURS)
})
