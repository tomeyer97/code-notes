// The PR tour CLI's entry (built into cli/pr-tour.mjs): `main` when run as a command, and what the end-to-end tests of
// the built file read (test/cli/pr-tour-*.test.mjs). The pure modules are tested directly (test/prTour*.test.ts).
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { main } from './main'

export { main, EXIT } from './main'
export { actionRef } from './env'
export { badgeUrl, MARKER } from './body'
export { VERSION } from './version'

/** This file is the command being run (by real path: a symlink to it counts), not a module someone imported. */
function isMain(): boolean {
  if (!process.argv[1]) return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    // A script name that doesn't resolve (`node -e`): not this file.
    return false
  }
}

if (isMain()) {
  main(process.argv.slice(2), process.env, (line) => console.log(line)).then(
    (code) => { process.exitCode = code },
    (e) => { console.log(`✗ PR tour: ${String(e?.message ?? e).replace(/\s+/g, ' ')}`); process.exitCode = 2 },
  )
}
