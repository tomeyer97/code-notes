// Code Journeys' own files (src/core/ownFiles.ts): one list for the Action's changed files, the check's counted files
// and the diff a pull request's tour is written from.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { isOwnFile, OWN_EXCLUDES } from '../src/core/ownFiles'
import { own } from '../cli/understanding/changeFiles'

const CASES: [string, boolean][] = [
  ['understanding/main.json', true],
  ['.code-notes/tours/main.json', true],
  ['.code-notes/n1.json', true],
  ['.claude/skills/understanding-check/SKILL.md', true],
  ['.gitattributes', true],
  ['.ignore', true],
  ['tools/understanding.mjs', true],
  ['understanding.mjs', true],
  ['src/understanding.ts', false],
  ['docs/.gitattributes', false],
  ['understandings/x.json', false],
  ['src/app.js', false],
]

test('isOwnFile: the check, the notes, what init writes, a copy of the CLI; nothing else', () => {
  for (const [file, want] of CASES) assert.equal(isOwnFile(file), want, file)
  assert.equal(own, isOwnFile, 'the Action and the check read the same rule')
})

test('OWN_EXCLUDES leaves out of a git diff exactly the files isOwnFile names', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'))
  try {
    const git = (...a: string[]) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' })
    git('init', '-q')
    for (const [file] of CASES) {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
      fs.writeFileSync(path.join(repo, file), 'x\n')
    }
    git('add', '-A')
    const listed = git('diff', '--cached', '--name-only', '--', '.', ...OWN_EXCLUDES).split('\n').filter(Boolean).sort()
    assert.deepEqual(listed, CASES.filter(([, o]) => !o).map(([f]) => f).sort())
  } finally { fs.rmSync(repo, { recursive: true, force: true }) }
})
