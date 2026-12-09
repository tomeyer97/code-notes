# PR tours (design)

Status: the comment (part 1), the link and the worktree (parts 2 and 3, steps 1 to 3) are built. The tour in the new
window (part 4) is next.

A button on every pull request: **Tour this PR in VS Code**. One click opens the PR's code in VS Code, checked out
next to your own work, with a journey of the change open in the panel. If the PR already has a tour, it opens at once;
if not, you're offered one (written by your coding agent, about 3 min).

## The flow

```
PR page                         browser                      VS Code (any window)
┌──────────────────────┐
│ 🧭 Tour this PR      │──click──▶ https redirect ──▶ vscode://tomeyer97.code-notes/pr?repo=o/r&pr=42&head=<sha>
│ Tour ready · 7 steps │
└──────────────────────┘
                                                      1. find a clone of o/r          (open folders, remembered clones, or ask)
                                                      2. worktree of PR 42           (git fetch origin pull/42/head)
                                                      3. open it in a new window
                                                      4. the tour:  in the PR?  → open it
                                                                    written here before? → open it (or Refresh if behind)
                                                                    none     → "Write a tour of this PR · about 3 min"
```

## Parts

### 1. The comment (a GitHub Action, no server)

**Setup, per repository:** one workflow file, `.github/workflows/pr-tour.yml`. The command
**Code Notes: Add PR Tours to This Repo** writes it (pinned to the extension's own version tag) in the workspace folder
and opens it; the person commits it. A file already there is opened, never overwritten. Nothing else: no account, no
secret (it uses the workflow's `GITHUB_TOKEN`), no server. Each reviewer installs the extension once. Many
repositories: an organisation can run the same workflow everywhere with GitHub's organisation rulesets; a hosted
GitHub App is a later option (below).

```yaml
# Code Notes PR tours: a "Tour this PR in VS Code" comment on every pull request (docs/pr-tours.md).
# pull_request_target, so that fork pull requests get it too: the action only calls GitHub's API, it never checks
# out or runs the pull request's code.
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
      - uses: tomeyer97/code-notes/action@v0.27.0
```

The action (`action/action.yml`, a composite action) runs `cli/pr-tour.mjs comment` of the same tag with the runner's
Node. Inputs: `token` (default the workflow's token, posting as `github-actions`; a GitHub App's token, e.g. from
`actions/create-github-app-token`, posts as that App) and `journeys-folder` (default `journeys`, the default of
`codeNotes.journeys.folder`). `cli/pr-tour.mjs` is built from `cli/pr-tour/*.ts` into one file with no dependencies
(Node 18 or later), like `cli/understanding.mjs`, and committed.

It keeps ONE comment on the pull request up to date, found again by the marker `<!-- code-notes-pr-tour -->`:

```markdown
[![Tour this PR in VS Code](https://raw.githubusercontent.com/tomeyer97/code-notes/v<version>/action/tour-badge.svg?sanitize=true)](https://vscode.dev/redirect?url=…)
Tour by @<author> · 7 steps · for a1b2c3d (2 commits behind)
Journeys that walk this code: Placing an order step 3 · Refunds step 1
```

1. **The badge** (`action/tour-badge.svg`, by the release tag's raw URL) links to the redirect URL of the link (part
   2) with the repository, the pull request, its head commit, branch, base, author and host.
2. **The tour's status**: "Tour by @<author> · N steps · for <short sha>" when the head has a shared tour (the
   understanding check file's `journey`, else `.code-notes/tours/<branch-slug>.json`), with "(N commits behind)"
   when it was written for an older head (the compare API counts them). The author is the pull request's: only the
   author commits a tour to the branch. Else "No tour yet. Click to write one in VS Code."
3. **Journeys that walk this code**, only when there are any: up to 3 journeys of the base branch whose steps sit on
   the changed lines (the base side of each file's patch: removed lines, and the line above added ones), each with
   the step to start at. Ranked by the "See also" rule (`src/core/list/seeAlso.ts`): every changed stretch of lines
   asks which journey shows it best; the journey best for the most stretches comes first.

Only GitHub API calls (the pull request's files, the contents API at the head and base commits, the comments): no
model call, and it never checks out, builds or runs the pull request's code. That makes `pull_request_target` safe,
which fork pull requests need (`pull_request` from a fork gets a read-only token). A failed API call leaves the
comment as it was and fails the job (exit 2) with one line saying which call.

### 2. The link (GitHub won't render `vscode://`)

GitHub strips `href`s that aren't http(s), so the button points at an https page that forwards to `vscode://`:
`https://vscode.dev/redirect?url=<encoded vscode:// link>` (what "Install in VS Code" badges use). Verified: it
answers `302` with `Location: vscode://tomeyer97.code-notes/pr?repo=…&pr=…&url=<the whole link again>`, so the
handler ignores parameters it does not know (`url` among them). Fallback if that page ever changes: a one-file
redirect page on GitHub Pages. The page also says "Don't have Code Notes? Install it".

Link: `vscode://tomeyer97.code-notes/pr?repo=<owner/name>&pr=<n>&head=<sha>[&branch=…][&base=…][&author=…][&host=…]`.
`repo`, `pr` and `head` (a full commit sha) are required; `branch` and `base` are branch names, `author` a login, and
`host` defaults to `github.com`. Carries no secret; the extension re-reads everything from git. Every value is
untrusted (it comes from a web page): `src/core/prLink.ts` checks each one before use and answers a bad link with a
typed error naming the parameter; parameters it does not know are ignored. The same module builds the link and its
https redirect, for the comment's CLI.

### 3. The extension's `/pr` route

VS Code hands the link to the last focused window, not the one with the repo. So, unlike `/explain`, **any window
handles it**:

1. **Find a clone**: an open folder with a remote whose URL is the repo on that host (https, ssh, `.git` or not, owner
   and name in any case; `origin` first when several remotes are) → else a clone it remembered (still a clone with
   that remote) → else "Clone o/r… / I have it: locate the folder…" (a folder without that remote is refused, with
   the reason). Remembers the answer (global state, per host and repository).
2. **Worktree**: `git fetch <remote> pull/<n>/head` (works for fork PRs), then
   `git worktree add --detach <clone>.worktrees/pr-<n> <the fetched commit>`. Your own checkout is never touched, so a
   dirty tree is fine. Exists already → fetch and move it to the new head; with edits there, a modal asks "Open as Is
   / Discard My Edits" (closing it opens nothing). A fetched head newer than the link's is used (and logged). git
   never prompts for credentials here: a link clicked in a browser must not wait on a prompt nobody sees.
3. **Open** it in a new window (or the window that already has it). The new window picks up the intent from a small
   pending file in the extension's global storage (`pr-intents/<hash of the worktree path>.json`: repo, pr, head,
   branch, base, author, host, created at), read and deleted when it starts; older than 10 minutes it is ignored.
4. **The tour** (below).

All of it runs under one progress notification ("Opening pull request #N of o/r…"); a failure is one error in words
(no network, no such pull request, git missing, a remote that is not the repo, …), git's output goes to the Code Notes
log.

**Cleanup**: **Code Notes: Remove Pull Request Worktrees** lists the open clones' `.worktrees/pr-*` by number and
removes the ones picked (`git worktree remove`; one with uncommitted changes only after confirming). Later: label
them merged or closed (from the GitHub API), and offer it from the Journeys view.

Not installed / old version: VS Code offers to install the extension, then the link does nothing. The redirect page
says to click again after installing.

### 4. Where the tour comes from

In order:

1. **In the PR**: the understanding check file's tour (`understanding/<branch>.json`, `journey`), or a shared tour
   `.code-notes/tours/<branch-slug>.json` committed on the branch. Opens at once.
2. **Written here before**: a personal tour in the notes folder, keyed by repo + PR, records its head. Same head →
   opens; behind → opens with "Written for a1b2c3d, 3 commits behind · Refresh" (refreshJourney).
3. **None**: the panel shows the PR's title and changed files and **Write a tour of this PR · about 3 min**. It uses the
   tour writer the check already has (change-sized: 2-10 steps, changed code + the code it depends on). No Claude
   Code CLI → **Copy the prompt** (for any agent; the code-journey skill + `journey.py` do the rest).

Never written automatically on click: it costs the reader's model time and money, and most clicks are a quick look.

**Share it** (author only, their branch): "Add this tour to the PR" commits it as `.code-notes/tours/<branch-slug>.json`;
the comment then says "Tour by `@<author>`". A reviewer's tour stays theirs (we never push to someone else's branch).

## Where it lives

In this repo, not a new one:

- `action/action.yml` + `cli/pr-tour.mjs`: used as `uses: tomeyer97/code-notes/action@v<version>` (the release tag).
- The link format, the tour format and the extension route ship together, tagged together; a separate repo would
  need its own version matrix against the extension.
- Cost: a subfolder action can't be listed on the GitHub Marketplace (that needs `action.yml` at a repo root). If we
  want the listing later, a tiny `code-notes-action` repo wraps this one.

A hosted GitHub App (webhook server) is NOT needed for v1. It becomes worth it only for: install-on-the-org with no
workflow file in each repo, or tours written server-side.

## Later (not v1)

- **Tours written in CI** (opt-in, label `tour` or `workflow_dispatch`): the action runs the agent headless with the
  repo's own key and commits the tour on same-repo PRs. Every reader gets it instantly; fork PRs can't (no secrets).
- GitLab: same comment from a CI job (the understanding CLI already speaks both forges); link `host=gitlab.com`.
- Open in github.dev / Codespaces for people without a local clone.

## Decisions

1. **No tour yet:** the click opens the PR and OFFERS "Write a tour of this PR · about 3 min" (never writes on its own);
   **Copy the prompt** as the fallback for any agent.
2. **Where it lives:** in this repository, as an Action in `action/`, tagged with the extension.
3. **Worktree**, never a checkout of the open folder.
4. **One tour per pull request, shared with the understanding check.** The tour is the same object as the check's
   `journey` (journey format v2, change-sized). Lookup: the check file's `journey` first, then
   `.code-notes/tours/<branch-slug>.json`. "Add this tour to the PR" writes into the check file's `journey` when the
   branch has a check file (and it has no tour yet), else into `.code-notes/tours/<branch-slug>.json`. When the
   understanding check later writes its tour and a shared tour of the same head exists, it takes that one instead of
   writing another.
5. **Every pull request** gets the comment (in a repository that has the workflow).
6. **Posts as `github-actions`**; an optional `token` input lets a repository post as its own GitHub App.

## Risks still to check

- The URI reaching the extension in Remote-SSH / WSL / dev-container windows (worktree created on the remote side).
- Opening a new window and resuming the intent there (pending file vs. `vscode.openFolder` + activation event).
