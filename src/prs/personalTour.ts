// The person's own tour of a pull request, saved in the notes folder (tourLookup.ts, place c). No vscode here
// (unit-tested).
import * as fs from 'fs'
import * as path from 'path'
import { PERSONAL_TOURS_DIR } from '../core/prTour'

/** Writes a personal tour (its folder ignored first). */
export async function savePersonalTour(output: string, tour: Record<string, unknown>): Promise<void> {
  await ignorePersonalTours(output)
  await fs.promises.writeFile(output, `${JSON.stringify(tour, null, 2)}\n`)
}

/** The personal tours' folder (above `file`) made, with a .gitignore of everything in it: a worktree never shows a
 *  personal tour as a change (the notes folder may have no .gitignore of its own yet). */
export async function ignorePersonalTours(file: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  let dir = path.dirname(file)
  while (path.basename(dir) !== PERSONAL_TOURS_DIR && path.dirname(dir) !== dir) dir = path.dirname(dir)
  if (path.basename(dir) === PERSONAL_TOURS_DIR) await fs.promises.writeFile(path.join(dir, '.gitignore'), '*\n')
}
