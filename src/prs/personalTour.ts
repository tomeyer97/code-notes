// The person's own tour of a pull request, kept in the extension's storage (tourLookup.ts, place c): never in the
// worktree, which is thrown away (and must show no change of ours). No vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'

/** Writes a personal tour (its folders made). */
export async function savePersonalTour(output: string, tour: Record<string, unknown>): Promise<void> {
  await fs.promises.mkdir(path.dirname(output), { recursive: true })
  await fs.promises.writeFile(output, `${JSON.stringify(tour, null, 2)}\n`)
}
