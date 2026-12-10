// Workflows for the PR tours setup tests (test/prWorkflowPin.test.ts, test/prWorkflowTexts.test.ts).

// The workflow an earlier version wrote: on every push (synchronize).
export const OLD_SETUP = `# Code Journeys PR tours (an older setup)
name: PR tour
on:
  pull_request_target:
    types: [opened, synchronize, reopened]
permissions:
  pull-requests: write
  contents: read
jobs:
  comment:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: tomeyer97/code-notes/action@v0.1.0
        with:
          journeys-folder: docs/journeys
`

/** An older setup whose permissions differ too (it granted more than the comment needs). */
export const OLD_WIDE = OLD_SETUP.replace('  contents: read\n', '  contents: write\n')
