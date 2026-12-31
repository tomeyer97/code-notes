# Changelog

## 0.29.1

### Fixed

- **Listen.** Code highlighted past the editor's right edge scrolls into view, also when its line is already on
  screen; the code goes back to column 1 for the next highlight near a line's start.

## 0.29.0

### Added

- **A pull request's tour can be listened to.** A podcast next to the shared tour (`.code-notes/tours/<branch>.podcast.json`
  and its audio) plays in the window the pull request's link opens: ▶ and its length on the tour's row in the Pull
  Request section, the player in its panel, the code following the voice.

### Fixed

- **No podcast played in a pull request's window**: ▶ on a journey said "The Listen view could not be opened, so the
  audio has nowhere to play."

## 0.28.1

### Fixed

- **A pull request could open at another one's commit** when two links were clicked together, or while VS Code fetched
  in the background: its files, its diff and its tour were then the other pull request's. Each fetch now has a ref of
  its own.
- **Two links clicked together in a pull request's window**: the second was lost without a word when the first switched
  the window. Now the first opens in a window of its own and both open.
- **Write a tour of this PR**: clicking the pull request's link again while its tour is being written no longer changes
  the code under it, and Try again reads the pull request's commit again (it kept the old one and failed each time).

## 0.28.0

### Changed

- Links name the extension by its Marketplace id, `tomeyer97.code-journeys`.

### Added

- **Open a pull request from a link.** A `vscode://tomeyer97.code-journeys/pr?repo=…&pr=…&head=…` link, in any VS Code
  window, finds your clone of the repository (or clones it), fetches the pull request into a worktree beside it
  (`<clone>.worktrees/<repo>-pr-<n>`) and opens that in its review window. Your own checkout is never touched. **Code Journeys:
  Clean Up Review Worktrees…** cleans them up; **Restore Kept Edits…** brings back edits an update kept.
- **PR tours.** A GitHub Action (`uses: tomeyer97/code-notes/action@v<version>`) keeps one comment on every pull
  request: a **Tour this PR in VS Code** badge that opens it from that link, whether the pull request has a tour yet
  (whose, how many steps, how far behind in words, or why its file can't be read), and links to the repository's
  journeys that walk a clear share of the changed lines. A small change (docs only, or under 20 code lines) gets one
  line, **Open in VS Code**. Only GitHub API calls with the workflow's token: no server, no model, safe under
  `pull_request_target`. It runs when a pull request opens, reopens or is ready for review, and on a push that changes
  a shared tour: not on every push. **Code Journeys: Add PR Tours to This Repo** writes the workflow and a
  `.gitattributes` line that collapses shared tours in Files changed, asks first in a repository without a GitHub
  remote, and for an existing workflow says which of its pin, triggers and permissions are out of date and offers to
  update those. The badge opens a small page (GitHub Pages, `docs/open/`) that opens VS Code, links back to the pull
  request, says "You can close this tab" once VS Code opened and what to do when nothing happens (install or update
  Code Journeys, try again, VS Code's permission prompt); the pull request's details stay in the link's fragment. The
  action's `open-page` input points it at your own copy.
- **Tour a pull request.** In the window a pull request link opened, the pull request's tour opens at once: the
  understanding check's, one shared on its branch, or one you wrote before (with "Written for a1b2c3d · 3 commits
  behind · Refresh" when the pull request moved on). With none, the panel lists the changed files and offers **Write a
  tour of this PR · about 3 min** or **Copy the prompt** for any agent; nothing is written until you ask. The author
  can **Add this tour to the pull request** (one commit on its branch), and the understanding check then uses that
  tour instead of writing a second one.
- **PR tours in VS Code, reviewed.** One review window per repository switches to the pull request clicked (setting
  `codeNotes.pullRequests.window`: `new` for a window each; unsaved files are asked about first); a link goes to the
  window that has its pull request. Worktrees are named `<repo>-pr-<n>` (`codeNotes.pullRequests.worktreeFolder` moves
  new ones; one a pull request has is used wherever it is, whatever the link's case); a fork's goes outside your
  trusted folders, and an offline guess is asked again online. A repeat click just opens it; edits are kept across an
  update under Code Journeys' own git ref, never your stash list; your notes and tours being written are never edits;
  offline, the worktree on disk opens; the author is offered their own checkout. The pull request's page shows its
  title and state (or Sign in), each changed file opens its diff against the head commit, and a tour is offered only
  when one is worth it. A tour marks the changed lines and tags context steps; its line says whose it is (who shared
  it), for which commit and how far behind (a link to what it misses), with Refresh for any tour (an author's tour is
  refreshed as a copy: your own is never replaced), Write my own, and the other tour; what it leaves out is listed.
  The header's "‹ PR #n" leads to the page and back. A **Pull Request** sidebar section, **Show the PR Tour**, **Write
  a Tour of This PR**, **Refresh the PR Tour**, **Close the PR Tour** and **Open Pull Request…** (a number or a link)
  are in the palette. Adding a tour to the pull request asks first (and says when it is behind), adds only the tour,
  and commits in your own clone when it has the branch. Cleanup lists every review worktree with its title or branch,
  states and ages, and Cancel removes nothing; review worktrees stay out of Open Recent. A link to another host than
  github.com is asked about once.

## 0.27.1

### Changed

- **Code Notes is now Code Journeys**, the name you see in VS Code and on the Marketplace. The extension id
  is now `tomeyer97.code-journeys` (the Marketplace has another `code-notes`); settings (`codeNotes.*`) and files stay
  the same. A copy installed from a `.vsix` of an earlier release is a different extension: uninstall it. The notes
  list is the **Notes** view.
- The release publishes to the Visual Studio Marketplace and Open VSX with `--skip-duplicate`, so a release that
  stopped half way can be run again.

## 0.27.0

### Changed

- **Listen.** The playback speed is remembered, damaged audio is reported in Problems, and only one player plays at a
  time. A mark's camera move stops when the walk moves on or you seek meanwhile, and the Listen view comes back
  whenever its page is missing.
- **The Journeys view.** One row per journey in small repos, plain descriptions and one verb per state; journeys
  being written are visible while they are written.
- **The map** opens readable: no overlapping labels, nothing cut off at the edge, no second copy of the code.
- **The journey walk** keeps 80 columns of code, survives binary files and folder changes, and the panel leaves its
  list when a journey opens.
- **Writing journeys with Claude** says when there is nothing to refresh, refuses vague questions, puts Claude's
  question in front and keeps script errors out of the way. **Ask Claude** is a labelled button, never starts an
  empty paid run, and Stop keeps what was written and really stops.
- **The Notes view.** One row shape, sessions read as a severity list, honest counts, and session commands that
  finish the job and never block.
- **Threads and anchors.** Stale lines are visible in the editor, a move is shown clearly, applied suggestions are
  recorded, and links read well aloud.
- **The understanding check** is hidden on the default branch, runs in the background only where the check is used,
  no longer shows a false "Reopened", and its warnings are readable. Its CLI skips the default branch, never counts
  its own files as the change, and `init` works from a copied CLI.
- **The manifest** says what the extension does: welcome texts, palette entries, menus, keys and settings wording.

### Fixed

- **Saving a note never loses anyone's words**: agent fields and replies are kept when the file is being written at
  the same moment, and Undo never overwrites.
- **Adding a note**: the box keeps the keyboard, file and folder notes ask for their text, the new note stays in view,
  and a closed box's draft comes back however long the box takes to open.
- **Notes and journeys** never write a deleted note back and never show an empty list while journeys reload.
- **Slow machines**: opening journeys, walking steps and switching branches no longer race; the sidebar waits for
  VS Code to finish a reveal before it redraws.
- **Docs match the extension.** The GitLab recipe for the understanding check uses the `test` stage, so it also runs
  as a project's only job (GitLab creates no pipeline with only `.post` jobs). Skipping the check is described as it
  works: the label plus an approval by someone else. The README lists the two VS Code defaults the extension changes
  and how to undo them, no longer mentions a gutter `+` or a status bar bell, and ships the docs it links;
  development moved to CONTRIBUTING.md.

### Internal

- The extension is split into layers (core, platform, features) with a layer and cycle check, one format core for
  journeys, scenes, marks, podcasts and notes (with JSON Schemas), injected services instead of singletons, bundled
  webviews with typed messages, and one agent runner for notes, journeys and the check. The understanding CLI is
  TypeScript. The integration suite passes on GitHub's runners; the tests in a real VS Code run nightly and before
  every release.

## 0.26.0

### Added

- **Listen to a journey.** A journey with an audio episode next to it (`<journey>.podcast.json`) gets ▶ Listen on its
  row: the walk follows the voice step by step and beat by beat, with captions, a chapter list and a timeline marked
  by step. Code highlights as the words are said (`marks`), and the editor gives you time to read before it moves
  (`codeNotes.listen.readBeforeMove`, `codeNotes.listen.settleAfterMove`). The audio plays in the new **Listen** view,
  so closing the journey panel doesn't stop it. Keys: Ctrl+' Space, Ctrl+' ← →, Ctrl+' Shift+← →. How it works and
  the file format: [docs/podcast-format.md](docs/podcast-format.md).
- **Podcast checks.** A podcast file that can't be played, or doesn't match its journey, says why in the Problems view
  and on its row; `journey.py podcast` and `journey.py check` run the same checks.
- **Understanding check: a tour of the change.** After the questions, Claude writes a short journey through the
  change, each question placed after the step that shows its answer. **Walk the tour** in the Check view walks it.

### Changed

- **Faster over Remote-SSH and on big repositories.** Notes, journeys and step files are read with Node's fs instead
  of through the window, and the understanding check reads git on a worker thread and only when something it shows
  can have changed.

### Fixed

- The sidebar no longer logs "Failed to resolve tree node"; notes queued for Claude no longer stay "Queued…" when the
  Claude Code CLI isn't found; a note on a file that shrank is placed again.
- Step text: a bare `file#L9` ref links to its line, line labels move with the code, and a step link opens the journey
  of its own folder.
- A reply or an answer sent twice with a quick double Ctrl+Enter is saved once; a quick Next, Next, Next ends on the
  last step asked for.
- With reduced motion, journey scenes don't animate; a question id with a quote no longer stops the Check view
  drawing.

## 0.24.0

- **Understanding check:** **Check my understanding** has Claude Code ask a few questions about your branch's change,
  each a thread on its lines. Answer in the thread; Claude grades it and replies with a short confirmation, a hint, or
  (after a second miss) the explanation, naming the code as clickable links. The **Check** view in the sidebar lists
  the questions; the status bar says where the check stands; **Commit & push** finishes it. Answers are saved in
  `understanding/<branch>.json` for a merge request check that needs no model (`cli/understanding.mjs ci`, GitLab and
  GitHub recipes in [docs/understanding-check.md](docs/understanding-check.md)). The bundled `understanding-check` skill writes the questions.
- **Finding journeys:** journeys have their own **Journeys** view: In this file, Continue, Checks, then All by area,
  with search and sort. The panel's Journeys list gets a search field, chips, the same sections and a preview of the
  selected journey (its map, small, and its steps); a click selects, Enter or **Walk** starts it.

## 0.23.0

First release on the Visual Studio Marketplace.

- **Notes:** comment threads on code that a coding agent answers; unread replies, bulk resolve, suggestions you can
  apply, notes that follow the code when it moves and go stale when it changes.
- **Code Journeys:** an answer to "how does X work?" as a map of the parts involved and a storyline of steps through
  the real code, walked step by step with a card above each step's lines.
- **Step animations:** a step can play as a short animation, beat by beat, each beat lighting the line of code that
  does it; a small view of that code sits under the caption.
- **Code links and value hints:** phrases of a step's text link to the exact lines they describe; faint hints above
  the code show what a variable holds in an example run.
- **Writing journeys:** "Ask a Question About the Code…" has Claude Code write a journey with the bundled
  `code-journey` skill; nothing else needs installing.
