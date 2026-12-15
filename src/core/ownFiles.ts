// Code Journeys' own files in a repository: the notes folder (a shared tour among them), the understanding check, what
// `init` writes for it, and a committed copy of the check's CLI. One list, read by everything that leaves them out of
// "the change": the Action's changed files and "behind" count (movesTour; cli/understanding/changeFiles.ts `own`), the check's
// counted files, and the diff a pull request's tour is written from (src/core/prTourPrompt.ts). The PR tours
// workflow's push `paths:` (src/core/prTourRecipe.ts) are TOUR_FOLDERS, the two of these folders a tour is kept in
// (test/prTourRecipe.test.ts keeps them the same). Pure.

/** The understanding check's folder: a branch's check file (and its tour) is `<this>/<branch-slug>.json`. */
export const CHECK_DIR = 'understanding'
/** The notes folder Code Journeys' shared files go in (the codeNotes.folder setting's default). */
export const NOTES_DIR = '.code-notes'
/** Shared tours, committed on the pull request's branch: `<this>/<branch-slug>.json` (docs/journey-format.md). */
export const SHARED_TOURS_DIR = `${NOTES_DIR}/tours`
/** The check's skill, as `init` installs it. */
export const CHECK_SKILL_DIR = '.claude/skills/understanding-check'

/** Folders that are Code Journeys' own, everything in them. */
export const OWN_FOLDERS = [CHECK_DIR, NOTES_DIR, CHECK_SKILL_DIR] as const
/** Files at the repository's root that `init` writes its lines into. */
export const OWN_FILES = ['.gitattributes', '.ignore'] as const
/** A committed copy of the check's CLI, in any folder (the docs suggest tools/understanding.mjs for CI). */
export const OWN_CLI_NAME = 'understanding.mjs'

/** The folders a pull request's tour is kept in: a push that changes one brings the PR comment up to date. */
export const TOUR_FOLDERS = [SHARED_TOURS_DIR, CHECK_DIR] as const

/** A branch's name as a file name, the one rule for every per-branch file: `feat/discount-codes` -> `feat-discount-codes`. */
export function slugOf(branch: string): string {
  return String(branch).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'branch'
}

/** A branch's check file, relative to the repository. */
export const checkFileOf = (branch: string): string => `${CHECK_DIR}/${slugOf(branch)}.json`
/** A branch's shared tour, relative to the repository. */
export const sharedTourOf = (branch: string): string => `${SHARED_TOURS_DIR}/${slugOf(branch)}.json`

/** Whether `file` (relative to the repository, `/`-separated) is one of Code Journeys' own. */
export function isOwnFile(file: string): boolean {
  return OWN_FOLDERS.some((d) => file.startsWith(`${d}/`))
    || (OWN_FILES as readonly string[]).includes(file)
    || file === OWN_CLI_NAME || file.endsWith(`/${OWN_CLI_NAME}`)
}

/** A commit that changed `files` moves a tour on (it counts in "N commits behind"): it changes a file that isn't Code
 *  Journeys' own, or lists none (a merge). One that changes only own files, such as the commit that shared the tour,
 *  doesn't. The PR comment (cli/pr-tour/tour.ts) and the panel (src/prs/tour/tourGit.ts) count with it. */
export const movesTour = (files: readonly string[]): boolean => !files.length || files.some((f) => !isOwnFile(f))

/** Git pathspecs that leave Code Journeys' own files out (after `-- .`). */
export const OWN_EXCLUDES: readonly string[] = [
  ...[...OWN_FOLDERS, ...OWN_FILES].map((p) => `:(exclude)${p}`),
  `:(exclude,glob)**/${OWN_CLI_NAME}`,
]
