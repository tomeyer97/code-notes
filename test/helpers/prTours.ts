// Pull request tours for the tests: a small journey of the change (a sample journey's first steps, on the files a test
// names) with its `pr` field, and the pull request it is of.
import * as fs from 'fs'
import * as path from 'path'
import type { PrRef } from '../../src/core/prTour'

const SAMPLE = path.join(__dirname, '../../../test/fixtures/journey/journeys/order-lifecycle.json')

export const HEAD = 'a'.repeat(40)
export const REF: PrRef = { host: 'github.com', repo: 'octo/hello', number: 7, head: HEAD }

/** A journey (format v2) with one step per file of `files`, in order; `pr` set unless it is null. */
export function tourOn(files: string[], pr: PrRef | null = REF): Record<string, unknown> {
  const j = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'))
  const steps = files.map((file, i) => ({ ...j.steps[i], file }))
  return { ...j, id: 'tour', title: 'Refunds by staff', steps, ...(pr ? { pr } : {}) }
}

/** Writes `v` as JSON at `rel` under `dir`, making its folders. */
export function writeJson(dir: string, rel: string, v: unknown): string {
  const file = path.join(dir, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(v, null, 2))
  return file
}
