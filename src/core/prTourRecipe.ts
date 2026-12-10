// The PR tours workflow a repository adds (docs/pr-tours.md): the README shows it, and Code Journeys: Add PR Tours to
// This Repo writes it, pinned to the extension's own version (test/prTourRecipe.test.ts keeps the three the same). Its
// push `paths:` are the folders a tour is kept in (src/core/ownFiles.ts TOUR_FOLDERS).
import { TOUR_FOLDERS } from './ownFiles'
import { ACTION } from './prLink'

/** Where the workflow goes, relative to the repository. */
export const PR_TOUR_WORKFLOW = '.github/workflows/pr-tour.yml'

/** The command that writes (and updates) the workflow, as package.json titles it, and its button that brings an
 *  out-of-date one to this version: the extension shows them, the PR comment tells reviewers to click them. */
export const ADD_PR_TOURS = 'Add PR Tours to This Repo'
export const UPDATE_WORKFLOW = 'Update'

/** A release's tag: `v1.2.3`. The workflow pins it, the Action's badge falls back to it. */
export const releaseTag = (version: string) => `v${version}`

/** The push trigger's `paths:`, as the workflow writes them. */
const pushPaths = () => `[${TOUR_FOLDERS.map((d) => `'${d}/**'`).join(', ')}]`

/** The workflow's text, using the action of release `version`. */
export function prTourWorkflow(version: string): string {
  return `# Code Journeys PR tours: a "Tour this PR in VS Code" comment on every pull request
# (docs/pr-tours.md). It runs when a pull request opens, reopens or is ready for review, and on a push that changes a
# shared tour: not on every push. pull_request_target, so that fork pull requests get it too: the action only calls
# GitHub's API, it never checks out or runs the pull request's code. GitHub runs this file as the base branch has it.
name: PR tour
on:
  pull_request_target:
    types: [opened, reopened, ready_for_review]
  push:
    branches-ignore: [main, master]
    paths: ${pushPaths()}
permissions:
  pull-requests: write
  contents: read
jobs:
  comment:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ${ACTION}@${releaseTag(version)}
`
}
