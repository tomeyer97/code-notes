// Whether a pull request's worktree needs its dependencies installed: a new worktree has none (git doesn't carry
// them), so a project's manifest without its install folder is said on the pull request's page. No vscode here
// (unit-tested).
import * as fs from 'fs'
import * as path from 'path'

/** A project's manifest and the folder its dependencies install into: the worktree has the one, not the other. */
const DEPS: [manifest: string, installed: string][] = [
  ['package.json', 'node_modules'],
  ['Pipfile', '.venv'],
  ['pyproject.toml', '.venv'],
  ['Gemfile', 'vendor/bundle'],
  ['composer.json', 'vendor'],
]

/** How deep below the worktree a project's manifest is looked for (a monorepo's services/api/package.json). */
const DEPS_DEPTH = 2

/** Install folders: never looked into for a manifest (a dependency's own is not the project's). */
const INSTALL_FOLDERS = new Set(DEPS.map(([, d]) => d.split('/')[0]))

/** The folders a manifest is looked for in: the worktree and its folders up to DEPS_DEPTH deep (hidden ones and
 *  install folders left out). */
function projectFolders(dir: string, depth = DEPS_DEPTH): string[] {
  if (depth === 0) return [dir]
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { /* unreadable: only the folder itself */ }
  const subs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !INSTALL_FOLDERS.has(e.name))
  return [dir, ...subs.flatMap((e) => projectFolders(path.join(dir, e.name), depth - 1))]
}

/** `dir` has a manifest whose install folder is missing. */
const missingIn = (dir: string) =>
  DEPS.some(([manifest, installed]) => fs.existsSync(path.join(dir, manifest)) && !fs.existsSync(path.join(dir, installed)))

/** The worktree's dependencies aren't installed: a project's manifest, at its root or up to 2 folders down, without
 *  its install folder. */
export const depsMissing = (wt: string) => projectFolders(wt).some(missingIn)
