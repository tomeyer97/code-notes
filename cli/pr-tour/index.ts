// The PR tour CLI's entry (built into cli/pr-tour.mjs): its modules' exports for the tests, and `main` when run as a
// command.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { main } from './main'

export { main, EXIT } from './main'
export { readContext, actionRef, DEFAULT_JOURNEYS_FOLDER, JOURNEYS_VAR, ACTION_REF_VAR, OPEN_PAGE_VAR } from './env'
export { commentBody, checkRunText, statusLine, badgeUrl, plain, MARKER, NO_TOUR, BADGE_TEXT, OPEN_TEXT, CHECK_NAME } from './body'
export { changedLines, changedWeights, changesOf } from './changes'
export { rankJourneys, journeyItem, MAX_PICKS, MIN_SHARE, MIN_LINES } from './journeys'
export { tourFileFor, readJson, MAX_COMMITS_READ } from './tour'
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
