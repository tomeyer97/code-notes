// The person's own tour of a pull request, kept in the extension's storage (tourLookup.ts, place c): never in the
// worktree, which is thrown away (and must show no change of ours): written, and read back as JSON. No vscode here
// (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { readJsonFile } from '../../platform/jsonFile'

/** Writes a personal tour (its folders made). */
export async function savePersonalTour(output: string, tour: Record<string, unknown>): Promise<void> {
  await fs.promises.mkdir(path.dirname(output), { recursive: true })
  await fs.promises.writeFile(output, `${JSON.stringify(tour, null, 2)}\n`)
}

/** A personal tour's JSON (an object), or undefined when the file is missing or isn't one. */
export async function readPersonalTour(file: string): Promise<Record<string, unknown> | undefined> {
  const v = await readJsonFile(file)
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined
}
