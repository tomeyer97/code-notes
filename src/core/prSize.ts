// How big a pull request's change is, for deciding whether a tour is worth offering (docs/pr-tours.md, "Small
// changes"): docs-only and tiny changes get no tour offer, in the comment and in VS Code. One rule for both sides,
// fed by GitHub's files API (the Action) or `git diff --numstat` (the extension). No vscode here.

/** One changed file: its path and the lines added and removed. */
export interface ChangedFile { path: string; added: number; removed: number }

/** Below this many changed code lines a change is tiny: reading the diff is faster than any tour. */
export const TINY_CODE_LINES = 20

const DOC_EXT = /\.(md|mdx|markdown|txt|rst|adoc)$/i
const DOC_NAME = /(^|\/)(LICENSE|LICENCE|NOTICE|AUTHORS|CODEOWNERS|CHANGELOG)(\.[^/]*)?$/i
const DOC_DIR = /^(docs?|documentation)\//i

/** A file that is documentation, not code: text formats, docs folders and the usual top-level notices. */
export const isDocFile = (path: string) => DOC_EXT.test(path) || DOC_NAME.test(path) || DOC_DIR.test(path)

export interface ChangeSize {
  /** Lines added + removed in files that are not documentation. */
  codeLines: number
  /** Every changed file is documentation (and there is at least one). */
  docsOnly: boolean
  /** Docs-only, or fewer than TINY_CODE_LINES changed code lines: no tour is offered. */
  small: boolean
}

/** The size of a change made of `files`. */
export function changeSize(files: ChangedFile[]): ChangeSize {
  const code = files.filter((f) => !isDocFile(f.path))
  const codeLines = code.reduce((n, f) => n + f.added + f.removed, 0)
  const docsOnly = files.length > 0 && code.length === 0
  return { codeLines, docsOnly, small: docsOnly || codeLines < TINY_CODE_LINES }
}
