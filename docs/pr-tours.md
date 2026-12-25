# PR tours (design)

Status: all four parts are built: the comment (part 1), the link and the worktree (parts 2 and 3) and the tour
in the review window (part 4).

A button on every pull request: **Tour this PR in VS Code**. One click opens the PR's code in VS Code, checked out
next to your own work, with a journey of the change open in the panel. If the PR already has a tour, it opens at once;
if not, you're offered one (written by your coding agent, about 3 min).

## The flow

```
PR page                         browser                      VS Code (any window)
┌──────────────────────┐
│ 🧭 Tour this PR      │──click──▶ open page ──▶ vscode://tomeyer97.code-journeys/pr?repo=o/r&pr=42&head=<sha>
│ Tour ready · 7 steps │
└──────────────────────┘
                                                      1. find a clone of o/r          (open folders, remembered clones, or ask)
                                                      2. worktree <repo>-pr-42      (git fetch origin pull/42/head)
                                                      3. open it in its review window
                                                      4. the tour:  in the PR?  → open it
                                                                    your own? → open it (both reachable)
                                                                    none     → the PR's page: diffs, and a tour offer
                                                                               when one is worth it
```

## Parts

### 1. The comment (a GitHub Action, no server)

**Setup, per repository:** one workflow file, `.github/workflows/pr-tour.yml`, and one `.gitattributes` line,
`.code-notes/tours/** linguist-generated=true` (GitHub collapses shared tours in Files changed). The command
**Code Journeys: Add PR Tours to This Repo** writes both in the workspace folder (the workflow pinned to the extension's
own version tag; the line appended to `.gitattributes` unless it is there) and opens the workflow. It says to merge
them into the default branch: `pull_request_target` runs the workflow as the base branch has it, so the pull request
that adds it gets no comment, and open pull requests get theirs when reopened or when their tour changes. In a
repository with no GitHub remote it first asks ("This repository has no GitHub remote: PR tours need GitHub pull requests.") and writes only
on **Add Anyway**. A workflow already there is opened, never overwritten, and nothing is written before the person answers (the folder
may be their work in progress): a missing `.gitattributes` line is asked about ("Add a .gitattributes line (shared
tours collapsed on GitHub)?", **Add**), or named in Update's message; when its pin (`uses:` at
another ref than this version; a `# v<version>` comment after a commit counts), its triggers or its permissions are
not this version's, one line names which: "pr-tour.yml is out of date. Update changes its pin (v0.26.0 → v0.28.1),
triggers and permissions, and adds a .gitattributes line (shared tours collapsed on GitHub)." **Update** replaces only those (the `on:` and `permissions:` blocks, the pin moved to
`v<version>`), keeps the job, its name and its `with:` inputs, and says what it changed. An older grant of
`checks: write` alone doesn't count as out of date (harmless, unused). A pin to a commit is kept (its new sha can't be
known here): the message asks to update the sha to `v<version>`'s commit. The `.gitattributes` line is written here,
once, not by sharing a tour (a pull request's size stays the change's). No account, no secret (the workflow's `GITHUB_TOKEN`), no server. Each reviewer
installs the extension once.

```yaml
# Code Journeys PR tours: a "Tour this PR in VS Code" comment on every pull request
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
  contents: read
jobs:
  comment:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: tomeyer97/code-notes/action@v0.28.1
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
merge of a pull request with a tour. Because nothing runs on a plain push, the comment is about the head it last saw;
the link opens the latest head anyway (the extension fetches it).

**Roll out** (the README's box): one short job per pull request, plus one when the tour changes; a tour only when a
reviewer asks, by their own agent (about 3 min, about $0.75); reviewers need Code Journeys (an agent CLI to write a
tour, push access to the branch to share one); many repositories: an organisation ruleset requiring this workflow; `pull_request_target` is safe because
nothing of the pull request is checked out or run. A shared tour stays in the repository after merge, as the change's
documentation.

The action (`action/action.yml`, a composite action) runs `cli/pr-tour.mjs comment` of the same ref with the runner's
Node. Inputs: `token` (default the workflow's token, posting as `github-actions`; a GitHub App's token, e.g. from
`actions/create-github-app-token`, posts as that App), `journeys-folder` (default `journeys`, the default of
`codeNotes.journeys.folder`) and `open-page` (empty by default: Code Journeys' own page,
`https://tomeyer97.github.io/code-notes/open/`; a company's own copy of `docs/open/`, https only, refused otherwise). `cli/pr-tour.mjs` is built from `cli/pr-tour/*.ts` into one
file with no dependencies (Node 18 or later), like `cli/understanding.mjs`, and committed. A release tag must hold `action/action.yml`,
`cli/pr-tour.mjs` and `action/tour-badge.svg` (test/prTourRecipe.test.ts, run by CI on the tag).

It keeps ONE comment on the pull request up to date, found again by the marker `<!-- code-notes-pr-tour -->`:

```markdown
[![Tour this PR in VS Code](https://raw.githubusercontent.com/tomeyer97/code-notes/<ref>/action/tour-badge.svg?sanitize=true)](https://tomeyer97.github.io/code-notes/open/#repo=…&pr=…&head=…)
Tour by Ann Lee · 7 steps · 2 commits behind
Journeys that walk this code: [Placing an order](https://github.com/o/r/blob/<base>/api/orders.js#L14-L17) step 3 · …
```

1. **The badge** (`action/tour-badge.svg`, read at the ref the action runs from: `github.action_ref`, so a tag, a
   branch or a commit all work; `v<version>` when the runner gives none) links to the open page (part 2) with the
   repository, the pull request, its head commit, branch, base, author and host.
2. **The tour's status**: "Tour by <name> · N steps" when the head has a shared tour (the understanding check file's
   `journey`, else `.code-notes/tours/<branch-slug>.json`). The name is the panel's too, one rule
   (`src/core/tourCredit.ts`): the tour's `pr.sharedBy` (written by the author's VS Code when sharing), else
   the pull request author's GitHub name, else their login; never whoever last committed the file (a reformat would
   take the credit), and never an @-mention (`@` is dropped). When the tour was written for an earlier
   commit, how far behind it was when the job ran, in words: "2 commits behind" (commits that change only Code
   Journeys' own files, such as the one that shared it, don't count; the compare API, then each commit's files for up
   to 20), "written before a force-push" (its commit is not in the head's history), or "written for an earlier
   commit" (GitHub can't compare). Current: nothing more. No bare commit hash. The job doesn't run on every push (When
   it runs), so the count is as of the tour's last change; VS Code shows the live state. A tour file that is there but
   can't be used (checked as VS Code checks it) says so: "The tour in `<file>` (line N) can't be read: fix or delete
   it", or "… is format vN: it needs a newer Code Journeys"; another pull request's tour is no tour. Else "Opens this PR in VS Code · no tour yet": the click opens it, never writes a
   tour.
3. **Journeys that walk this code**, only when there are any: up to 3 journeys of the base branch, each a link to its
   step's lines at the base commit, then the step's number. Every changed line counts (removed lines, and added ones
   on the base line above them); the journeys whose steps cover the most changed lines come first, at the step
   covering the most. A journey is named only when it covers at least 20% of ALL the pull request's changed lines
   (new files included; Code Journeys' own files left out), or 50 of them: a route inserted beside the one a journey
   walks, or a config value next to a new feature, would point away from what the change is about.

**An older workflow** (it ran on a plain push, `synchronize`, which this version's triggers leave out): one quiet last
line, "Workflow out of date (runs on every push): in VS Code, run Add PR Tours to This Repo, then Update.", and the
same as a warning on the run, so a lead with many repositories sees it without opening each in VS Code.

**Small changes** (`src/core/prSize.ts`, from the files API's additions and deletions, Code Journeys' own files left
out: docs only, or under 20 changed code lines) get one line instead: `[Open in VS Code](…)`, then the tour's status only when there is a tour (no offer,
no journeys).

**No check run**: a check run belongs to one commit, and the workflow doesn't run on every
push, so it vanished from the merge box after the first fix-up push, and a green tick for a link read like a passed
gate. The comment is the one entry. A workflow that still grants `checks: write` keeps working (the grant is unused).

Only GitHub API calls (the pull request's files, the contents API at the head and base commits, compare and commits,
the comments): no model call, and it never checks out, builds or runs the pull request's code. That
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
  fragment with the extension's own rules and builds the one `vscode://tomeyer97.code-journeys/pr?…` link itself. A bad
  value: "This link can't be opened" and which value, no navigation.
- **What the reader sees**: "‹ Back to PR #N" (a link to the pull request, built from the checked values), then
  "Opening pull request #N of owner/name in VS Code…" with "If VS Code asks, allow it to open the link.", and the
  page opens the link at once. A host other than github.com is named ("… #N of example.com/owner/name …", "‹ Back to
  PR #N on example.com"), as the extension's own messages name it (`src/core/prLink.ts` `namesHost`); the name breaks
  after its "/", never mid-word. 2 s later: the page lost the focus and didn't get it back (the window's blur, or the
  tab hidden: VS Code took it): "Opened pull request #N of owner/name in VS Code · You can close this tab." with a quiet
  **Didn't open?**; it lost it and got it back (a prompt of the browser's own, "Open this link?", took it): "Allow VS
  Code to open it: its question may be behind this window. Then close this tab." (never "You can close this tab"
  before); it never lost it (nothing took it), or gets it back without having lost it (a background tab): **Nothing
  happened?**: install Code Journeys or update it to <this version> or later (the version is package.json's, written
  in by the build; older versions ignore the link; Marketplace, Open VSX), **Try again**, and "VS Code may be asking
  for permission: look at its window". On a phone or tablet nothing is opened: "Pull request #N of owner/name opens in
  VS Code on a computer", led by the way back. A line for a reader without VS Code links the pull request on GitHub,
  and the README. GitHub Markdown can't make the badge open a new tab, so the back link is the way back.
- **The page itself**: static HTML, CSS and one script from the same origin; a CSP meta (`default-src 'none';
  script-src 'self'; style-src 'self'; img-src 'self'`), no inline script, nothing from elsewhere (no fonts, no
  analytics); light and dark; works from 320 px up. `test/open-page/check.mjs` (CI) runs it in Chromium with every
  case of `test/prLinkCases.ts` and checks it opens exactly the link the extension builds, or nothing.
- **Served as committed**: `docs/.nojekyll` turns Jekyll off (Liquid would otherwise rewrite `${{ … }}` in the other
  docs' workflow examples, and the page should be byte for byte what was reviewed). `.github/CODEOWNERS` requires the
  owner's review for `docs/open/`, `action/` and the PR tour CLI. Settings: CONTRIBUTING.md.
- **Own copy**: the action's `open-page` input links a company's own copy of `docs/open/` instead (https only).
- **Older comments** linked `https://vscode.dev/redirect?url=<encoded vscode:// link>`, which answers `302` with
  `Location: vscode://tomeyer97.code-journeys/pr?repo=…&url=<the whole link again>`; they still work, the handler ignores
  parameters it does not know (`url` among them). It was replaced because the bare 302 showed nothing: no word when
  VS Code or the extension is missing, or when VS Code's permission prompt is behind the browser.

Link: `vscode://tomeyer97.code-journeys/pr?repo=<owner/name>&pr=<n>&head=<sha>[&branch=…][&base=…][&author=…][&host=…]`.
`repo`, `pr` and `head` (a full commit sha) are required; `branch` and `base` are branch names, `author` a login, and
`host` defaults to `github.com`. Carries no secret; the extension re-reads everything from git. Every value is
untrusted (it comes from a web page): `src/core/prLink.ts` checks each one before use and answers a bad link with a
typed error naming the parameter; parameters it does not know are ignored. The same module builds the link and the
open page's URL (for the comment's CLI) and checks the open page's fragment (bundled into the page).

A tour's text is untrusted too (a shared tour comes from the pull request's author): on the step card, a link to a
command the card may not run reads as plain text, and a link to code (Open Code Reference) opens only a file inside
the workspace's own folders (never another folder, never a path that climbs out with `..`).

### 3. The extension's `/pr` route

VS Code hands the link to the last focused window, not the one with the repo. So **any window takes it**, then hands
it on when another window should act on it:

1. **Host**: a link to a host other than github.com is asked about once per host ("Open pull requests from
   example.com? Only if your team uses it"), and every message names that host (`#4 of example.com/owner/name`): a
   look-alike repository on a stranger's server never reads like the person's own.
2. **Which window**: windows on a pull request's worktree say so in the extension's global storage
   (`pr-review/windows/<session>.json`, refreshed every 20 s, with when the window last had the focus). The link goes
   to the window on that pull request; else, with `codeNotes.pullRequests.window` = `reuse` (the default), to the
   repository's **review window** the person focused last, which switches to the new pull request's worktree (one
   window per repository); `new` opens a window per pull request. The link is handed over as
   `pr-review/requests/<session>.json`; that window takes it at once, whatever the last one is still waiting for (a
   question, an error nobody answered: its errors are never waited for), and the window that got the link only
   brings it to the front. A closing window removes its file before it goes; one that doesn't take a link within
   1.5 s is forgotten, so the next click doesn't wait for it again.
3. **Find a clone**: the clone of the review worktree the pull request has already (its record, or its folder in
   `codeNotes.pullRequests.worktreeFolder`), whichever clone is open: a second clone of the repository never hides the
   review in the first, nor makes a second worktree → else an open folder with a remote whose URL is the repo on that
   host (https, ssh, `.git` or not, owner and name in any case; `origin` first when several remotes are) → else a
   clone it remembered (still a clone with
   that remote) → else "Clone to ~/src/name" (the folder most remembered clones are in, or `git.defaultCloneDirectory`)
   / "Clone into…" / "I have it: locate the folder…" (a folder without that remote: "<folder> isn't a clone of
   owner/name." with Locate Another… and Clone…). Remembers the answer (global state, per host and repository).
4. **Worktree**: the link's values are hints: when GitHub's API can be asked (asked while the clone is found), its
   head, branches, author and whether it is a fork's win (an old, edited or just-pushed link). `git fetch <remote>
   pull/<n>/head` (works for fork pull requests); GitHub moves that ref a few seconds after a push, so a newer commit
   the link names is fetched itself; a link's commit that isn't the pull request's opens its current head (logged). Then
   `git worktree add --detach <folder>/<repo>-pr-<n> <the fetched commit>`: the name tells windows and Recent apart.
   `<folder>` is `<clone>.worktrees`, or `codeNotes.pullRequests.worktreeFolder` (for new worktrees: one the pull
   request has already is used wherever it is, found among the clone's worktrees by its name in any case). The link's
   repository is spelled as the clone's remote spells it, so a link in another case finds the same worktree, record
   and tour. The folder is checked before anything waits on it: a system folder (`/proc`, `/sys`, `/dev`) or one that
   can't be made says so, naming it, with **Change Worktree Folder** ("Couldn't create the review folder /usr/reviews
   (permission denied)."); making it never blocks the window (asynchronous, 5 s at most). When the clone has the pull
   request's branch checked out (its author's), one question first: **Open There** (that window, on the branch) or
   **Review Worktree**, asked once per pull request (the answer is kept), never in that pull request's review window.
   A **fork's** pull request (GitHub's
   word when it can be asked; else its branch is not in this repository at that head, `git ls-remote`, asked again on
   every online open; no branch known: a branch of the repository at the head means it is not a fork, else unknown;
   offline, not a fork when the clone last saw the branch at the link's head, else unknown. Unknown is never called a
   fork: no fork warning, but a new worktree goes where a fork's would) goes to the extension's
   own storage instead, outside the person's trusted folders: VS Code's Workspace Trust is inherited from a parent
   folder, and a stranger's code must open restricted. Your own checkout is never touched, so a dirty tree is fine.
   Exists already → fetch and move it to the new head, no question when it has no edits and no commits of the
   person's; **at that head already: opened as it is, no question**. With edits, or commits made in it on top of the
   commit it was put at (its record keeps that commit; without it, the worktree's last checkout),
   and new commits, a modal names the edited files, the commits and how far the pull request moved ("2 new commits
   (a1b2c3d → e4f5a6b)", or "force-pushed (…)"): **Update, Keep My Edits** (or **Update, Keep My Commits**) or Cancel.
   The commits stay on a branch of their own first, `pr-<n>-local-<time>` (said once it opened), never only in the
   reflog.
   The edits are saved first as a stash-shaped commit under the extension's own ref,
   `refs/code-notes/kept/pr-<n>-<time>` (never on the stash list: it is the clone's, shared by all its worktrees, and
   the person's own `git stash pop` must never take a pull request's edits), the worktree moves, and they are put back
   with a three-way merge; the ref is deleted once they applied cleanly. A conflict is one modal naming the files with
   markers ("Your edits conflict with the new commits in refunds.js.", **Open refunds.js**); the ref stays, and
   **Code Journeys: Restore Kept Edits…** lists kept edits (every clone the cleanup looks in, by pull request and
   time, with their files) and puts the picked ones back into their review worktree. Notes of the person's are never
   edits (below). **Offline**: the worktree at the
   link's head opens as it is; behind it, it opens with "Offline: showing a1b2c3d; the pull request may have moved
   on."; no worktree but the clone has the link's commit: made from it. git never prompts for credentials here.
5. **Open** it: in this window when it is the worktree's, in the review window (switched to it; a tour being written
   there is asked about first, "A tour of #1 is being written. Switching this window to #2 stops it.", **Switch
   Anyway** / **Open in a New Window**; then unsaved files, "Switch this window to pull request #2?", **Save and
   Switch** / **Open in a New Window**; a cancel says the pull request wasn't opened), or in a new window (also while this window is still opening another
   link: switching reloads it, and that link would be lost). A window handed a link whose worktree folder
   was deleted makes it again before it is brought to the front.
   The window picks up the intent from a small pending file (`pr-intents/<hash of the worktree path>.json`: repo, pr,
   head, branch, base, author, host, fork, a notice to show, created at), read and deleted when it starts; older than
   10 minutes it is ignored. What a worktree is (its pull request, title, state, the commit it was put at, whether the
   tour was closed) is kept in `pr-review/records/`, so a window reloaded on it opens its tour again, unless the
   person closed it (**Close the PR Tour** sticks over a reload until the tour is asked for again).
6. **The tour** (below).

**Nothing is written into a pull request's worktree** by opening it (no notes README, no personal tour): a worktree
opened twice is as clean as git made it. A question note, or a tour being written (`.writing/`), goes into the notes folder,
which then ignores everything in it, itself too (`*` in its own `.gitignore`, unless the branch has one): git never
shows them as edits, and the cleanup counts a note once, as a note.

**The window**: a **Pull Request** section first in the Code Journeys sidebar (the pull request, its title or else its
branch, and its state; its tours, the shown one and the other, as soon as one is written or opened; its changed files,
each opening its diff; Remove This Worktree once it is merged or closed). The palette finds the tour's verbs by
"tour": **Show the PR Tour** (the tour or the page comes back after the panel was closed; asked for, so the panel
shows even in a narrow window), **Write a Tour of This PR**, **Refresh the PR Tour**, **Close the PR Tour** (Show,
Refresh and Close only while the pull request has a tour). The author-side understanding check (its sidebar section and status
item) is not shown in a review window. The Listen section comes, as in any window, while a podcast plays.

**Code Journeys: Open Pull Request…** (any window) takes a number of the open folder's repository (`42`, `#42`) or a
pull request's link (with or without `https://` and `www.`; a link to another page of a repository says so: "That's
a link to o/r, not to a pull request."), and opens it as its badge link would: for a repository without the workflow, a pull request
opened before it, or when the browser hand-off fails. Head, branch, base and author come from GitHub's API; without it
(a private repository and no sign-in) the head from `git ls-remote` and the branch of the repository at that head
(none: only a tour of your own is looked for).

All of it runs under one progress notification ("Opening pull request #N of o/r…"); a failure is one error in words
(no network, no such pull request, git missing, a remote that is not the repo, …), git's output goes to the Code Journeys
log. An unknown number is one short line, "Pull request #999 not found in o/r, or no access." with **Open on GitHub**.

**Cleanup**: **Code Journeys: Clean Up Review Worktrees…** (one name for it everywhere) lists every review worktree the extension made (its
records, whichever clone is open, and the open clones' own) by number, title (else the branch), state (merged, closed,
open: asked of GitHub, signed in or not) and age, with the repository when there are several; merged and closed ones
(or, state unknown, untouched for 14 days) come picked; with no state known and no sign-in the picker says "Sign in to
GitHub to see which are merged". Worktrees open in a window are kept (and said); this window's own is listed too,
never picked ("this window: close it first"). Ones with edits (named) or with the person's notes are named in one
question (**Remove Anyway**); Cancel removes none. Edits kept from an update stay in the clone and are said ("Edits
of #1 kept from an update stay: Restore Kept Edits…."). Personal tours live outside the worktree, so removing it never
loses one. A removed worktree leaves Open Recent too; so does every review window each time it opens a worktree (by
every spelling of its path), and a window focused by a link (`_workbench.removeFromRecentlyOpened`; a VS Code without it keeps them): review worktrees never push the
person's own projects off Recent.

Not installed / old version: VS Code offers to install the extension, then the link does nothing. The open page
offers the install links (or an update to this version or later) and **Try again**.

### 4. Where the tour comes from

In VS Code the pull request's thing is a **tour** wherever the reviewer meets it (its page, its line, the card's and
the panel's words); "journey" stays for the repository's saved walkthroughs.

Once the new window has shown everything, the tours of the pull request it was opened for are looked for
(`src/prs/tour/tourLookup.ts`; (a) and (b), and how a tour file is checked, are `src/core/prTourLookup.ts`'s, which the
PR comment's Action reads too, so the comment and the panel never disagree about a tour); the first found is shown, every one found stays reachable ("Your tour · Author's tour"):

1. **In the PR**: (a) the understanding check file of the head branch, `understanding/<branch-slug>.json`, its
   `journey`; (b) the shared tour `.code-notes/tours/<branch-slug>.json` committed on the branch, **when its
   `pr.number` is this pull request's** (a branch name used again finds an old merged tour: never this one's).
2. **Your own**: (c) a personal tour in the extension's global storage,
   `pr-tours/<host>/<owner>/<name>/<number>.json`, never in the worktree.
3. **None** (d): the pull request's page (below).

The shared tour can have a podcast beside it (`<branch-slug>.podcast.json` and its audio, docs/podcast-format.md): its
row in the sidebar shows how long it is and has ▶ Listen, and its panel has the player.

A file that is there but can't be walked is passed over and said on the page, not only in the log: a newer format
("This PR's tour needs a newer Code Journeys · Update", Write then only a link; beside your own tour, under its header
and in the sidebar: "Author's tour needs a newer Code Journeys · Update"), a file that can't be read ("The tour in
.code-notes/tours/x.json (line 12) can't be read · Open the file"; beside your own tour, under its header and in the
sidebar: "Author's tour can't be read · Open the file"; your own, by its name, never its storage path: "Your tour (line
4) can't be read"). Your own tour files (yours and your copy of the author's) are watched while the window is open:
one that turns unreadable is said at once ("Your tour of #2 can't be read (line 4)." with **Open the file**), and the
tour is never shown again from memory.

**The tour's line** under its header says whose it is, for which commit and how it stands, in plain words:
"Written with Claude for a1b2c3d · 3 commits behind" (yours), "Tour by Ann · written with Claude · for a1b2c3d ·
written before a force-push" (the author's, credited as the PR comment credits it: its `pr.sharedBy`, else the pull
request author's GitHub name, else their login; never who committed the file), "Refreshed from Ann's tour · for
a1b2c3d" (your refreshed copy of it: "Your tour", or "Your refreshed tour" beside a tour of your own). Whose it is reads in the description colour; only how
it stands is amber, and "3 commits behind" is a link to what the tour misses (the diff from its commit to the head, in
one multi-file diff editor). Behind counts only commits that change more than Code
Notes' own files (the commit that added a shared tour doesn't count); when the tour's commit is not in the head's
history it says "written before a force-push", not a count (the PR comment's words too: `behindText`). Its links:
**Add steps for the new changes · about 1 min** (a tour behind by new commits: your agent, run as Write runs it, gets
the tour and only the new commits and adds steps for them; the tour is then written for the head and no longer
behind), **Refresh** (steps that lost their lines, or a tour written before a force-push; a shared one is copied
first, `pr-tours/…/<number>.author.json` beside your own tour, which it never replaces; the copy, and what Add steps
writes for an author's tour, is yours and stands in for the author's tour until the author shares a newer one),
**Write my own** (a shared one, while you have no tour of your
own), the other tour. The status item says "3/7 · behind" too (the panel is often closed; "3/7 · force-pushed" for a
tour written before a force-push): both read the one standing worked out when the tour opens, also right after an
update in the same window, so a worktree moved to a head the tour is current for loses "behind" in both. After a
reload the tour you were reading opens again (yours or the author's, kept in the worktree's record), one panel of it:
a panel VS Code restores after the tour opened anew is closed. Diff tabs of a moment ("not in the tour", "since the
tour", a changed file at an older head) are closed, not restored empty. Opening a tour closes the pull request's page first, so the code gets the editor's width when the panel
doesn't fit beside 80 columns (that rule also runs again when the window is resized).

**What the tour leaves out** is said when it opens, hunk by hunk: "Not in the tour: prLink.ts line 12 and askClone.ts
line 40 · Show" (a file with a step on one hunk is named at the hunk it misses, never as a whole; Show opens the first
one's diff at its line; Code Journeys' own files, a shared tour among them, never count).

**The change is marked**: the lines the pull request added or changed against its merge base get a bar where the
gutter is (and on the overview ruler), and a step on code the change didn't touch is tagged "context" (the others, the
usual case, carry no tag). Both read the pull request's head commit, not the reader's own edits. "⚠ 2 steps out of
date" counts the steps whose own lines the commits since the tour's commit changed, worked out once as the tour opens
(it never changes as steps are visited, and a step in a file nobody touched is never counted). Steps not found
follow their lines to where git's diff from the tour's commit puts them, instead of "can't find these lines". **Refresh** on a tour behind its head only does that again (the steps follow the new code) and lists
what the new commits change that no step covers ("Not in the tour: new changes at a.js line 3 · Show"); it never
calls the tour current: nobody read the new commits into it. "Behind" stays until Add steps for the new changes has
covered them. On a tour at its head, Refresh rewrites the steps whose lines are gone (Refresh Journey's run). In a review window the header never says "‹ Journeys": over the
tour it says "‹ PR #n" (the pull request's page, which leads back with "‹ Your tour (7 steps)"; the walk ends there,
its place kept), over a journey of the repository a See-also step led to "‹ PR #n tour". Show the PR Tour, the
sidebar and the status item bring the tour back from anywhere, the Journeys list too.

**The page** (no tour, or Write my own) shows the pull request's title and state (from GitHub's API, without a token
for a public repository; the number alone when it can't be read, with "Sign in to GitHub to see the title · Sign in"
when VS Code isn't signed in), one line when the worktree's dependencies aren't installed (a manifest at its root or up to 2 folders down without its install folder: "errors about missing
packages aren't the PR's": a worktree never has them), the changed files by top folder (Code Journeys' own files left out; 6 names at most, then
"… N more" listing them all), **each opening its diff** from the merge base to the head commit (the reader's own edits in the worktree are not
the pull request's). Then, only when a tour is worth it:

- a **small change** (`src/core/prSize.ts`: docs only, or under 20 changed code lines, from `git diff --numstat`):
  no offer; one line why ("Only docs changed: the diff is quicker than a tour."), and its diff opens at once;
- a **merged or closed** pull request: said ("Merged into main"), no offer, **Remove this worktree**;
- a **fork's**: one line ("its files may carry instructions aimed at your agent"), and Write asks first;
- else **Write a tour of this PR · about N min** (by the tour's size) and **Copy the prompt**; with a tour of your own,
  **Rewrite my tour** (asked first, naming it: yours stays until the new one is written).

Write runs the journey writer (Claude Code with the code-journey skill) with the check's tour rules: 2-10 steps by the
change's size (up to 12 from 300 changed lines), the changed code and the code it depends on, every changed hunk on a
step (a tour never skips part of the change; edited docs get a step too; a change too big for its steps names the
files no step shows in the last step's "Not covered: …" line), the change being
`git diff <merge base>...<head> -- . ':(exclude)understanding' ':(exclude).code-notes' …` (Code Journeys' own files left
out, as the comment leaves them out: `src/core/ownFiles.ts`; no step on a shared tour) with the base branch fetched in
the worktree. It is checked like the check's tour (`journey.py check`, but its own step count) and saved as
the personal tour (c); one progress notification; a failure says "Couldn't write the tour · Try again". Without the
Claude Code CLI only Copy the prompt is offered, with one line why. Copy the prompt puts a self-contained prompt for
any agent on the clipboard: first the folder to work in (the review worktree at the pull request's head: an agent in
your own clone would read your branch's files), the diff range, **the code-journey skill's SKILL.md and journey.py by their absolute
paths** (the agent may not have the skill installed), the exact path of (c) and the `pr` field to add; the page
watches that path and opens the tour when it is there. "Ask" on a step says it runs Claude ("Enter asks Claude ·
about 30 s").

Every tour is walked like the check's (storyline, map, code links; step 1 or where it was left) and is not listed with
the repository's journeys. Its format: docs/journey-format.md, "A pull request's tour".

Never written automatically on click: it costs the reader's model time and money, and most clicks are a quick look.

**Share it** (author only, their branch): under a personal tour, **Add this tour to the pull request** shows when
the head branch is in the clone's repository at the pull request's head (a fork's is not there) and the person is the
author: the GitHub account VS Code is signed in with (asked silently, never a prompt) is the link's `author`; not
signed in to GitHub in VS Code, the person's git identity (`user.email`) wrote a commit of the pull request (the push
decides the rest); and the branch doesn't have this very tour already (the same title, question and steps: shared,
the offer goes). One modal confirms it first: "Replaces Bob Martins's tour on the pull request." when the branch has a
shared tour, then "Adds 1 commit (+N lines, collapsed on GitHub) to <branch>; CI runs again." (N: the lines it
changes). It writes the tour into the check file's `journey` when the branch has a check file without a tour (and the
tour fits it, as below), else `.code-notes/tours/<branch-slug>.json` with `"sharedBy"` in its `pr` (the GitHub name,
else the login, else the git name: the credit stays with whoever shared it); one commit "Add a tour of this change" (only that file:
the `.gitattributes` line that collapses it on GitHub is the setup command's, never this commit's), then
`git push <remote> HEAD:<branch>`. A tour behind its head says so in the modal first ("This tour is 1 commit behind:
reviewers get it as it is", **Add Steps First**, or **Refresh First** for a tour written before a force-push); "collapsed on GitHub" only when the repository has the line. The commit is made in
the author's own clone when it has the branch checked out at the pull request's head (their next push is not
refused); else in the worktree, and the message says "pull before you push again". A refused push (the branch moved
on, no permission, a protected branch) is explained and nothing is forced; a failed commit is said in git's own words
(never "Command failed: git …"), and nothing to commit as "<branch> has this tour already". A reviewer's tour stays theirs (we never
push to someone else's branch). The shared tour stays in the repository after the merge, as the change's
documentation (marked generated). The comment (part 1) and the panel then both say "Tour by <name>".

**One tour per pull request.** When the understanding check is about to write its tour and the branch has a shared
tour of the same code (its `head`, or a later commit that changed only Code Journeys' own files, such as the one that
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
   "Open in VS Code", without a tour offer. No check run: the comment is the one entry on GitHub (a check run belongs
   to one commit and vanished after the next push).
6. **Posts as `github-actions`**; an optional `token` input lets a repository post as its own GitHub App.
7. **The badge opens our own page** (`docs/open/` on GitHub Pages from `main`), not vscode.dev/redirect: values in the
   fragment (private), checked with the extension's rules and never forwarded as given (no open redirect), with help
   when nothing happens. An `open-page` input lets a company host its own copy. `docs/.nojekyll`: served as committed.
8. **Not on every push** (private repositories pay a minute per run): opened, reopened, ready for review, and a push
   that changes a shared tour (`push` + `paths`, When it runs). The comment says how far behind the tour was when it
   ran, in words; VS Code shows the live state.

## Risks still to check

- The URI reaching the extension in Remote-SSH / WSL / dev-container windows (worktree created on the remote side).
- Opening a new window and resuming the intent there (pending file vs. `vscode.openFolder` + activation event).
