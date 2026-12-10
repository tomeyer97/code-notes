# PR tours (design)

Status: all four parts are built: the comment (part 1), the link and the worktree (parts 2 and 3) and the tour
in the new window (part 4).

A button on every pull request: **Tour this PR in VS Code**. One click opens the PR's code in VS Code, checked out
next to your own work, with a journey of the change open in the panel. If the PR already has a tour, it opens at once;
if not, you're offered one (written by your coding agent, about 3 min).

## The flow

```
PR page                         browser                      VS Code (any window)
┌──────────────────────┐
│ 🧭 Tour this PR      │──click──▶ open page ──▶ vscode://tomeyer97.code-notes/pr?repo=o/r&pr=42&head=<sha>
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

### 1. The comment and the check run (a GitHub Action, no server)

**Setup, per repository:** one workflow file, `.github/workflows/pr-tour.yml`, and one `.gitattributes` line,
`.code-notes/tours/** linguist-generated=true` (GitHub collapses shared tours in Files changed). The command
**Code Notes: Add PR Tours to This Repo** writes both in the workspace folder (the workflow pinned to the extension's
own version tag; the line appended to `.gitattributes` unless it is there) and opens the workflow. It says to merge
them into the default branch: `pull_request_target` runs the workflow as the base branch has it, so the pull request
that adds it gets no comment, and open pull requests get theirs when reopened or when their tour changes. In a repository with no GitHub
remote it first asks ("This repository has no GitHub remote: PR tours need GitHub pull requests.") and writes only
on **Add Anyway**. A workflow already there is opened, never overwritten; when its `uses:` pins another ref than this
version (a `# v<version>` comment after a commit counts), one line says so with **Update the pin** (it also adds
`checks: write` when missing). No account, no secret (the workflow's `GITHUB_TOKEN`), no server. Each reviewer
installs the extension once.

```yaml
# Code Notes PR tours: a "Tour this PR in VS Code" comment and check run on every pull request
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
      - uses: tomeyer97/code-notes/action@v0.27.0
```

**When it runs**: when a pull request opens, reopens or is marked ready for review, and on a push to a branch that
changes a shared tour (`.code-notes/tours/**`, or the understanding check file that can hold one, `understanding/**`).
Not on every push: on a private repository every run bills at least a minute. Why a `push` trigger with `paths` and
not `synchronize`: GitHub's `paths` filter applies to every type of a trigger and, for `pull_request_target`, to the
whole pull request's diff, so on `pull_request_target` it would drop the comment of every pull request without a tour
and still run on every push of one with a tour; an early exit inside the job is billed like a full run. A `push`'s
`paths` are those of the pushed commits: exactly "this push changed the tour". The job then finds the branch's open
pull request (the pulls API; none: it stops at once). A fork's push happens in the fork and starts nothing here: a
fork's author can't share a tour on the branch anyway (Share it, part 4). `branches-ignore: [main, master]` skips the
merge of a pull request with a tour. Because nothing runs on a plain push, the comment and the check run are about the
head they last saw: the check run stays on that commit (a later commit has none until the tour changes or the pull
request reopens), the link opens the latest head anyway (the extension fetches it), and the comment never says "N
commits behind".

**Roll out** (the README's box): one short job per pull request, plus one when the tour changes; a tour only when a
reviewer asks, by their own agent (about 3 min, about $0.75); reviewers need Code Notes (an agent CLI to write a tour, VS Code's GitHub sign-in to
share one); many repositories: an organisation ruleset requiring this workflow; `pull_request_target` is safe because
nothing of the pull request is checked out or run. A shared tour stays in the repository after merge, as the change's
documentation.

The action (`action/action.yml`, a composite action) runs `cli/pr-tour.mjs comment` of the same ref with the runner's
Node. Inputs: `token` (default the workflow's token, posting as `github-actions`; a GitHub App's token, e.g. from
`actions/create-github-app-token`, posts as that App), `journeys-folder` (default `journeys`, the default of
`codeNotes.journeys.folder`) and `open-page` (default `https://tomeyer97.github.io/code-notes/open/`; a company's own
copy of `docs/open/`, https only, refused otherwise). `cli/pr-tour.mjs` is built from `cli/pr-tour/*.ts` into one
file with no dependencies (Node 18 or later), like `cli/understanding.mjs`, and committed. A release tag must hold `action/action.yml`,
`cli/pr-tour.mjs` and `action/tour-badge.svg` (test/prTourRecipe.test.ts, run by CI on the tag).

It keeps ONE comment on the pull request up to date, found again by the marker `<!-- code-notes-pr-tour -->`:

```markdown
[![Tour this PR in VS Code](https://raw.githubusercontent.com/tomeyer97/code-notes/<ref>/action/tour-badge.svg?sanitize=true)](https://tomeyer97.github.io/code-notes/open/#repo=…&pr=…&head=…)
Tour by `<login>` · 7 steps · for a1b2c3d
Journeys that walk this code: [Placing an order](https://github.com/o/r/blob/<base>/api/orders.js#L14-L17) step 3 · …
```

1. **The badge** (`action/tour-badge.svg`, read at the ref the action runs from: `github.action_ref`, so a tag, a
   branch or a commit all work; `v<version>` when the runner gives none) links to the open page (part 2) with the
   repository, the pull request, its head commit, branch, base, author and host.
2. **The tour's status**: "Tour by `<login>` · N steps · for <short sha>" when the head has a shared tour (the
   understanding check file's `journey`, else `.code-notes/tours/<branch-slug>.json`). The login is whoever last
   committed that file (the commits API), in a code span: never an @-mention; "Tour · N steps" when GitHub doesn't
   know one. Never "N commits behind": the comment is not updated on every push (When it runs), so a count would
   go stale; VS Code shows how far behind the tour is when it opens. A tour file that is there but can't be used
   says so: "The tour in `<file>` (line N) can't be read: fix or delete it", or "… is format vN: it needs a newer Code Notes". Else
   "Opens this PR in VS Code · no tour yet": the click opens it, never writes a tour.
3. **Journeys that walk this code**, only when there are any: up to 3 journeys of the base branch, each a link to its
   step's lines at the base commit, then the step's number. Every changed line counts (removed lines, and added ones
   on the base line above them); the journeys whose steps cover the most changed lines come first, at the step
   covering the most. A journey covering under 10% of the changed lines (and under 50) is not named: a few incidental
   lines (a config value beside a new feature) would point away from what the change is about.

**Small changes** (`src/core/prSize.ts`, from the files API's additions and deletions: docs only, or under 20 changed
code lines) get one line instead: `[Open in VS Code](…)`, then the tour's status only when there is a tour (no offer,
no journeys).

**The check run** "PR tour" on the head commit carries the same link (as its details URL and in its summary) and the
status, where reviewers look: the merge box and the Checks tab, beside Files changed. Title: "Tour ready · N steps",
"No tour yet", "Small change" or why the tour can't be used. Its conclusion is success with a tour, else neutral: it
never blocks merging. One per commit it ran for, updated in place (not on every commit: When it runs). It needs `checks: write`; refused, the job prints a warning
and still passes (the comment is there).

Only GitHub API calls (the pull request's files, the contents API at the head and base commits, compare and commits,
the comments, the check runs): no model call, and it never checks out, builds or runs the pull request's code. That
makes `pull_request_target` safe, which fork pull requests need (`pull_request` from a fork gets a read-only token). A
failed API call leaves the comment as it was and fails the job (exit 2) with one line saying which call.

### 2. The link (GitHub won't render `vscode://`)

GitHub strips `href`s that aren't http(s), so the badge points at an https page that opens the `vscode://` link: the
**open page**, `docs/open/` of this repository served by GitHub Pages,
`https://tomeyer97.github.io/code-notes/open/#repo=<owner/name>&pr=<n>&head=<sha>[&branch=…][&base=…][&author=…][&host=…]`.

- **The values are in the fragment**, never the query: a browser doesn't send a fragment, so neither GitHub Pages nor
  anyone else learns which pull request was opened.
- **No open redirect**: the page never goes to a URL it was given. Its script (`docs/open/open.js`) is bundled from
  `web/open/page.ts` and `src/core/prLink.ts` (`npm run build`, committed, checked up to date), so it checks the
  fragment with the extension's own rules and builds the one `vscode://tomeyer97.code-notes/pr?…` link itself. A bad
  value: "This link can't be opened" and which value, no navigation.
- **What the reader sees**: "Opening pull request #N of owner/name in VS Code…", and the page opens the link at once.
  If the page still has the focus 2 s later (nothing took it), or gets it back, it shows **Nothing happened?**:
  install Code Notes (Marketplace, Open VSX), **Try again**, and "VS Code may be asking for permission: look at its
  window" (VS Code's "Allow 'Code Notes' to open this URI?" can sit behind the browser). One line for people without
  VS Code links to the README.
- **The page itself**: static HTML, CSS and one script from the same origin; a CSP meta (`default-src 'none';
  script-src 'self'; style-src 'self'; img-src 'self'`), no inline script, nothing from elsewhere (no fonts, no
  analytics); light and dark; works from 320 px up. `test/open-page/check.mjs` (CI) runs it in Chromium with every
  case of `test/prLinkCases.ts` and checks it opens exactly the link the extension builds, or nothing.
- **Served as committed**: `docs/.nojekyll` turns Jekyll off (Liquid would otherwise rewrite `${{ … }}` in the other
  docs' workflow examples, and the page should be byte for byte what was reviewed). `.github/CODEOWNERS` requires the
  owner's review for `docs/open/`, `action/` and the PR tour CLI. Settings: CONTRIBUTING.md.
- **Own copy**: the action's `open-page` input links a company's own copy of `docs/open/` instead (https only).
- **Older comments** linked `https://vscode.dev/redirect?url=<encoded vscode:// link>`, which answers `302` with
  `Location: vscode://tomeyer97.code-notes/pr?repo=…&url=<the whole link again>`; they still work, the handler ignores
  parameters it does not know (`url` among them). It was replaced because the bare 302 showed nothing: no word when
  VS Code or the extension is missing, or when VS Code's permission prompt is behind the browser.

Link: `vscode://tomeyer97.code-notes/pr?repo=<owner/name>&pr=<n>&head=<sha>[&branch=…][&base=…][&author=…][&host=…]`.
`repo`, `pr` and `head` (a full commit sha) are required; `branch` and `base` are branch names, `author` a login, and
`host` defaults to `github.com`. Carries no secret; the extension re-reads everything from git. Every value is
untrusted (it comes from a web page): `src/core/prLink.ts` checks each one before use and answers a bad link with a
typed error naming the parameter; parameters it does not know are ignored. The same module builds the link and the
open page's URL (for the comment's CLI) and checks the open page's fragment (bundled into the page).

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

Not installed / old version: VS Code offers to install the extension, then the link does nothing. The open page
offers the install links and **Try again**.

### 4. Where the tour comes from

Once the new window has shown everything, the tour of the pull request it was opened for (the pending intent) is
looked for, first found wins (`src/prs/tourLookup.ts`):

1. **In the PR**: (a) the understanding check file of the head branch, `understanding/<branch-slug>.json`, its
   `journey`; (b) the shared tour `.code-notes/tours/<branch-slug>.json` committed on the branch (the slug is the
   check's file name). Opens at once.
2. **Written here before**: (c) a personal tour in the notes folder,
   `<notes folder>/pr-tours/<host>/<owner>/<name>/<number>.json` (git-ignored). Opens at once; when the worktree's
   HEAD is not the head it records, a bar under the header says "Written for a1b2c3d · 3 commits behind" with
   **Refresh**: the out-of-date steps are rewritten (Refresh Journey's own run), then the tour records the new head.
3. **None** (d): the panel shows the pull request's title line (from GitHub's API; the number alone when it can't be
   read), the changed files by top folder (6 names at most, then "… N more"), **Write a tour of this PR · about 3 min**
   and **Copy the prompt**. Write runs the journey writer (Claude Code with the code-journey skill) with the check's
   tour rules: 2-10 steps by the change's size, the changed code and the code it depends on, the change being
   `git diff <merge base>...<head>` with the base branch fetched in the worktree. It is checked like the check's tour
   (`journey.py check`, but its own step count) and saved as the personal tour (c); one progress notification; a
   failure says "Couldn't write the tour · Try again". Without the Claude Code CLI only Copy the prompt is offered,
   with one line why. Copy the prompt puts a self-contained prompt for any agent on the clipboard (the diff range, the
   code-journey skill, the exact path of (c) and the `pr` field to add); the panel watches that path and opens the
   tour when it is there.

A file that is there but can't be walked is passed over (the log says why). Every tour is walked like the check's
(storyline, map, code links; step 1 or where it was left) and is not listed with the repository's journeys. Its
format: docs/journey-format.md, "A pull request's tour".

Never written automatically on click: it costs the reader's model time and money, and most clicks are a quick look.

**Share it** (author only, their branch): under a personal tour, **Add this tour to the pull request** shows when the
GitHub account VS Code is signed in with (asked silently, never a prompt) is the link's `author` and the head branch
is in the clone's repository (the remote has that branch at the pull request's head: a fork's is not there). It
writes the tour into the check file's `journey` when the branch has a check file without a tour (and the tour fits
it, as below), else `.code-notes/tours/<branch-slug>.json`; one commit "Add a tour of this change" (only that file),
then `git push <remote> HEAD:<branch>`. A refused push (the branch moved on, no permission, a protected branch) is
explained and nothing is forced. A reviewer's tour stays theirs (we never push to someone else's branch). The
comment (part 1) will then say "Tour by `<author>`".

**One tour per pull request.** When the understanding check is about to write its tour and the branch has a shared
tour of the same code (its `head`, or a later commit that changed only Code Notes' own files, such as the one that
added it), the check takes that tour instead of writing another (`src/check/sharedTour.ts`): checked as `tour-finish`
checks a tour (the step count for the change's size, each question after the first step in its file, the file still
valid); one that doesn't fit is logged and the tour is written as before.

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
5. **Every pull request** gets the comment (in a repository that has the workflow); a small change gets one line,
   "Open in VS Code", without a tour offer. The same link is also a "PR tour" check run.
6. **Posts as `github-actions`**; an optional `token` input lets a repository post as its own GitHub App.
7. **The badge opens our own page** (`docs/open/` on GitHub Pages from `main`), not vscode.dev/redirect: values in the
   fragment (private), checked with the extension's rules and never forwarded as given (no open redirect), with help
   when nothing happens. An `open-page` input lets a company host its own copy. `docs/.nojekyll`: served as committed.
8. **Not on every push** (private repositories pay a minute per run): opened, reopened, ready for review, and a push
   that changes a shared tour (`push` + `paths`, When it runs). The comment names the tour's commit, never "N commits
   behind".

## Risks still to check

- The URI reaching the extension in Remote-SSH / WSL / dev-container windows (worktree created on the remote side).
- Opening a new window and resuming the intent there (pending file vs. `vscode.openFolder` + activation event).
