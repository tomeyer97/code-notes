// The PR tours workflow a repository adds (docs/pr-tours.md): the README shows it, and Code Journeys: Add PR Tours to
// This Repo writes it, pinned to the extension's own version (test/prTourRecipe.test.ts keeps the three the same).
import { ACTION } from './prLink'

/** Where the workflow goes, relative to the repository. */
export const PR_TOUR_WORKFLOW = '.github/workflows/pr-tour.yml'

/** The workflow's text, using the action of release `version`. */
export function prTourWorkflow(version: string): string {
  return `# Code Journeys PR tours: a "Tour this PR in VS Code" comment and check run on every pull request
# (docs/pr-tours.md). It runs when a pull request opens, reopens or is ready for review, and on a push that changes a
# shared tour: not on every push. pull_request_target, so that fork pull requests get it too: the action only calls
# GitHub's API, it never checks out or runs the pull request's code. GitHub runs this file as the base branch has it.
name: PR tour
on:
  pull_request_target:
    types: [opened, reopened, ready_for_review]
  push:
    branches-ignore: [main, master]
    paths: ['.code-notes/tours/**', 'understanding/**']
permissions:
  pull-requests: write
  checks: write
  contents: read
jobs:
  comment:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ${ACTION}@v${version}
`
}
