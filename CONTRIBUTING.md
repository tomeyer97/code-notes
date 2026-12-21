# Contributing

```sh
npm ci
npm run build               # the extension, the CLI bundle and the pages (scripts/build.mjs)
npm run lint                # ESLint, and the layers of src/ and their import cycles (scripts/check-layers.mjs)
npm test                    # unit tests, golden tests included (test/README.md)
npm run test:goldens        # only the golden tests; UPDATE_GOLDENS=1 rewrites them
npm run test:integration    # the extension in a real VS Code (needs a display, or xvfb); CI runs it nightly and
                            # before every release, not on pull requests: run it yourself when you change UI
npm run package             # code-journeys-<version>.vsix
```

Open the folder in VS Code and press F5 ("Code Journeys (dev)") for a window that reloads itself when the code changes.

Releases: see [CHANGELOG.md](CHANGELOG.md). Pushing a tag `v<version>` publishes that version. The tag must hold
`action/action.yml`, `cli/pr-tour.mjs` and `action/tour-badge.svg`: the PR tours setup pins `action@v<version>`
(test/prTourRecipe.test.ts fails a release without them).

## Repository settings (owner)

- **GitHub Pages** (Settings → Pages): Source "Deploy from a branch", branch `main`, folder `/docs`. It serves
  `docs/open/`, the page every PR tour badge opens, at https://tomeyer97.github.io/code-notes/open/. `docs/.nojekyll`
  turns Jekyll off, so the files are served exactly as committed (the other `docs/*.md` are then reachable as raw
  Markdown, which they already are on GitHub). `docs/open/open.js` is generated (`npm run build`); CI fails if it is
  out of date.
- **Branch protection** for `main` (Settings → Branches, or a ruleset): require a pull request before merging, with
  "Require review from Code Owners". `.github/CODEOWNERS` names the open page, `action/` and the PR tour CLI: a
  change there changes what every badge opens.
