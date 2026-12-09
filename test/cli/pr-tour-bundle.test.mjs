// cli/pr-tour.mjs is committed (the action runs it from the release tag): it must be the build of cli/pr-tour/*.ts as
// they are, with this version (npm run build writes it).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { BUILT, buildPrTour } from '../../scripts/build/prTour.mjs'

test('cli/pr-tour.mjs is up to date (npm run build)', async () => {
  assert.equal(fs.readFileSync(BUILT, 'utf8'), (await buildPrTour()).text)
})

test('every module of cli/pr-tour/ is in the built file, and nothing from node_modules', async () => {
  const { inputs } = await buildPrTour()
  const modules = fs.readdirSync(path.join(path.dirname(BUILT), 'pr-tour')).filter((f) => f.endsWith('.ts')).map((f) => `cli/pr-tour/${f}`)
  assert.deepEqual(modules.filter((m) => !inputs.includes(m)), [])
  assert.deepEqual(inputs.filter((i) => i.includes('node_modules')), [])
})

test('the built file imports Node\'s built-ins only', () => {
  const imports = [...fs.readFileSync(BUILT, 'utf8').matchAll(/^import .* from "([^"]+)"/gm)].map((m) => m[1])
  assert.ok(imports.length)
  for (const i of imports) assert.match(i, /^node:/)
})
