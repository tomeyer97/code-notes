# Code Journeys

Four things for understanding code you did not write, in VS Code:

- **Notes**: leave a question or a remark on any lines of code. Your coding agent answers in the thread; replies show
  up as unread.
- **Journeys**: an answer to "how does X work?" as a small map of the parts involved and a storyline of steps
  through the real code. You walk it step by step; a step can play as a short animation.
- **Understanding check**: before you merge a change (yours, or your agent's), answer a few short questions about
  it next to the code. A merge request check makes sure it was done.
- **PR tours**: a **Tour this PR in VS Code** link on every pull request opens it in VS Code, next to your own work,
  with a tour of the change: a few steps through the changed code and the code it depends on.

![A journey: the storyline, a step's animation and the code it is about](docs/images/journey.png)

## Notes

- **Add one:** select code, press **Ctrl+'** then **C**, type, Ctrl+Enter. Or right-click → **Add Note**. A note can also be on a whole file or folder (right-click it in the Explorer).
- **Threads:** each note is a comment thread on its lines. Reply in the thread.
- **Answers from an agent** arrive as unread: a dot in the sidebar and a badge on the Code Journeys icon. With the [Claude Code](https://claude.com/claude-code) CLI installed, **Ask Claude** on a note answers
  it right there; any other agent can answer by editing the note files (see [Storage](#storage)).
- **Resolve:** ✓ on the thread or the list row; tick several and resolve them together. Resolved notes are hidden.
- **Suggestions:** an agent's ` ```suggestion ` block gets **Apply suggestion**, which replaces the note's lines.
- **Notes follow the code.** If the lines move, the note moves with them. If they change or disappear, the note is
  marked stale where the code is now, with **Keep here** and **Move**.

## Journeys

A journey is one JSON file in your repository (`journeys/` by default), reviewed in pull requests like code. Open one
from the **Journeys** view in the Code Journeys sidebar, or run **Ask a Question About the Code…** and have Claude Code
write one.

- **Finding one:** the Journeys view groups them: **In this file** (journeys with a step in the file you are in),
  **Continue**, **Checks**, then **All** by area (the top folder most steps visit). Search and sort are in its title
  bar. The panel's **‹ Journeys** list has the same groups, a search field (it also searches step titles and file
  paths), chips by kind and area, and a preview of the selected journey; Enter walks it.

- **The panel** shows the storyline (the numbered steps) beside a map of the systems, modules and functions involved.
  It never leaves the code under 80 columns: in a narrower window the walk uses the step card alone (Ctrl+' V: the map).
- **In the editor**, a card above the step's lines says what happens there, with **Next**, **Ask** and **More**.
- **Code links:** tinted phrases in the card jump to the exact lines that do that part.
- **Value hints:** faint text above a line shows what a variable holds in an example run.
- **Show animation** plays the step beat by beat in place of the map. Each beat shows one thing happening, highlights
  the line of code that does it, and shows that line with a few around it under the caption.
- **Steps follow the code** like notes do: moved code is followed, changed code is flagged. Your own edits to a
  step's lines (typing, an applied fix) are followed, not flagged.
- **Listen:** a journey with an audio episode next to it (`<journey>.podcast.json`) has ▶ Listen on its row. The walk
  follows the voice: each step's code opens, the animation moves beat by beat, the caption shows the sentence being
  said. The timeline is marked by step; click or drag anywhere and the walk is exactly where it is at that time. The
  storyline becomes the chapter list (▶ for one step, the transcript of the step being said). The audio plays in the
  Listen view, so it goes on when the journey panel is closed or VS Code is in the background.
  [docs/podcast-format.md](docs/podcast-format.md) describes the format and its checks: problems show in the
  Problems view, and a podcast that can't play says why in its row's tooltip.

![What a step's animation can draw](docs/images/objects.png)

Animations are data in the journey file, drawn from a fixed set of objects: a terminal, a file, a service, a database
table, a cluster (with a cluster inside it), a web app window, a browser, a chat, a queue and a gauge.
[docs/journey-format.md](docs/journey-format.md) describes the format.

### Writing journeys

The extension ships with the `code-journey` skill for Claude Code: instructions plus a script that writes and checks
a journey, so every step points at real lines. **Ask a Question About the Code…** uses it. To change how journeys are
written in your repository, copy [skills/code-journey](skills/code-journey) to `.claude/skills/code-journey` there;
the repository's copy wins.

## Understanding check

**Code Journeys: Check my understanding** has Claude Code ask a few questions about your branch's change. You answer
them next to the code, Claude grades each answer, and a short tour of the change walks you through the code that holds
the answers. The answers are saved in `understanding/<branch>.json`; a CI job on GitLab or GitHub (no model, no key)
checks that file on the merge request. How to use it, its settings and the CI recipes:
[docs/understanding-check.md](docs/understanding-check.md).

## PR tours

Every pull request gets one comment with a **Tour this PR in VS Code** link. One click opens the pull request in VS
Code, in a worktree beside your own clone (below). The comment says whether there is a tour yet ("Tour by Ann · 7
steps · 2 commits behind") and links the repository's journeys that walk a clear share of the changed code. A small
change (docs only, or under 20 code lines) gets one line: **Open in VS Code**.

Setup: **Code Journeys: Add PR Tours to This Repo** writes `.github/workflows/pr-tour.yml` (pinned to this version) and
a `.gitattributes` line that collapses shared tours in Files changed. Merge both into the default branch: GitHub runs
this workflow as the base branch has it, so the pull request adding it gets no comment, and open ones get theirs when
reopened or when their tour changes. A workflow that is there already is never overwritten, and nothing is written
before you answer: when its pin, triggers or permissions are out of date, the command says which (and the
`.gitattributes` line it would add), and **Update** changes those. A workflow that still runs on every push says so
in its comment. Or copy it:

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

> **Roll out.** Cost: one short job per pull request, plus one when the tour changes; no model, no server, no secret. A
> tour is written only when a reviewer asks, by their own coding agent (about 3 min, about $0.75). Reviewers need Code
> Journeys; writing a tour needs an agent CLI (Claude Code, or any agent with Copy the prompt); sharing one needs push
> access to the branch. Many repositories: an organisation ruleset that requires this workflow. `pull_request_target`
> is safe here: the action never checks out or runs the pull request's code.

A shared tour is a file on the branch (`.code-notes/tours/`) and stays in the repository after merge, as the change's
documentation. The action's inputs: `token` (a GitHub App's token posts as that App), `journeys-folder` (default
`journeys`) and `open-page` (your own https copy of [the open page](https://github.com/tomeyer97/code-notes/tree/main/docs/open) instead of ours). [docs/pr-tours.md](docs/pr-tours.md) describes the whole feature.

## Open a pull request from a link

A link `vscode://tomeyer97.code-journeys/pr?repo=<owner/name>&pr=<n>&head=<sha>` opens the pull request in VS Code. The
comment's badge links to its https form, `https://tomeyer97.github.io/code-notes/open/#repo=…&pr=…&head=…` (the values in
the fragment never reach a server): that page checks them, opens VS Code, links back to the pull request, and says
what to do if nothing happened.

1. Code Journeys finds your clone of the repository: the clone that has the pull request's review worktree already,
   an open folder with it as a remote, a clone it remembers from an earlier link, or it asks (**Clone owner/name…** or **I have it: locate the folder…**).
2. It fetches the pull request (`git fetch <remote> pull/<n>/head`) into a worktree beside the clone,
   `<clone>.worktrees/<name>-pr-<n>` (setting `codeNotes.pullRequests.worktreeFolder`), detached; a fork's pull
   request goes to the extension's own storage, outside your trusted folders. Your own checkout (its branch, files
   and index) is never touched. Opening it again moves the worktree to the latest commit; if you edited it or
   committed in it, it asks first (**Update, Keep My Edits**): your commits go on a branch of their own, your edits
   are kept under the extension's own git ref (never on your stash list) and put back. Edits that conflict are named;
   **Code Journeys: Restore Kept Edits…** brings them back as they were.
3. The worktree opens in the repository's review window: one window per repository, switched to each pull request you
   open (setting `codeNotes.pullRequests.window`: `new` for a window per pull request).

Without a link: **Code Journeys: Open Pull Request…** takes a number or a GitHub pull request URL.

**Code Journeys: Clean Up Review Worktrees…** lists your review worktrees and removes the ones you pick (one with
edits or notes only after you confirm).

## Tour a pull request

In the window the link opened, the pull request's tour opens in the journey panel: the understanding check's tour, a tour shared
on its branch (`.code-notes/tours/<branch>.json`), or one you wrote before. When the pull request moved on, "n commits
behind" opens what the tour misses, and **Add steps for the new changes · about 1 min** has your agent add steps for
them (for the author's tour that makes your own copy; a tour you wrote is replaced only when you confirm a rewrite).
Until then the tour stays behind: its steps just follow the new code. The changes no step covers are listed under the
tour ("Not in the tour: a.js line 12 · Show"). **‹ PR #n** goes back to
the pull request; **Code Journeys: Show the PR Tour** brings the tour back.
With none, the panel shows the changed files and offers **Write a tour of this PR · about 3 min** (Claude Code) or
**Copy the prompt** for any agent; it opens once written. As the author, **Add this tour to the pull request** commits
only the tour file on the branch and pushes it (with your git credentials), so every reviewer gets it at once; the
comment and the panel credit it the same way ("Tour by Ann Lee").

## Keys

One chord: **Ctrl+'** (or **Ctrl+<** on ISO keyboards), then a letter.

| Key | Does |
|---|---|
| **C** | New note on the selection |
| **R** | Resolve the note at the cursor and go to the next unread |
| **D** / **A** | Next / previous: the journey step while walking one, else the unread note |
| **V** | The journey map |
| **P** | The current step's animation, on or off |
| **J** | Search journeys |
| **Space** | Listen: play or pause |
| **←** / **→** | Listen: back / forward 15 s |
| **Shift+←** / **Shift+→** | Listen: previous / next step |

## Requirements

- VS Code 1.100 or newer.
- Optional: the [Claude Code](https://claude.com/claude-code) CLI, for **Ask Claude**, writing journeys and the
  understanding check. Claude
  never runs in an untrusted workspace, and it cannot edit your files: it answers in notes and writes journey files.
- Optional: Python 3, used by the journey skill's script.

## Storage

One JSON file per note in `.code-notes/` of your workspace (setting `codeNotes.folder`). The extension writes a
`README.md` there that describes the format for agents. To have any agent answer, ask it: *"Answer my open code notes
in .code-notes/"*. What you have read is kept per person in VS Code, not in the files.

Journeys live in `journeys/` (setting `codeNotes.journeys.folder`); personal ones in `.code-notes/journeys/` are read
too.

## Settings

The extension changes two VS Code defaults; a value in your own settings wins:

| Default | Why | To undo |
|---|---|---|
| `comments.openView`: `never` | the Comments panel doesn't pop up for every note (this applies to other comment extensions too) | `"comments.openView": "firstFile"` |
| `editor.smoothScrolling`: `true` | the editor glides between a journey's steps | `"editor.smoothScrolling": false` |

All other settings are under **Code Journeys** in the Settings editor, named by what they are about:

| Prefix | About |
|---|---|
| `codeNotes.*` (no group) | notes: your name, their folder and git, how they show in the editor |
| `codeNotes.claude.*` | the Claude Code CLI that answers notes: on or off, its path, model and skills |
| `codeNotes.claudeLinks` | code links in a Claude Code chat |
| `codeNotes.journeys.*` | journeys: their folder, the code lens, author mode, the model that writes them |
| `codeNotes.pullRequests.*` | PR tours: the review window, where review worktrees go |
| `codeNotes.listen.*` | listening to a journey: how long the code waits for you |
| `codeNotes.understanding.*` | the understanding check: the model that writes and grades it, background questions |

The settings that choose what runs (the CLI, the models, the skills) are taken only from your user settings in a
workspace you have not trusted.

## License

[MIT](LICENSE)
