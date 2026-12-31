// Bringing a range on screen without scrolling the code sideways more than it must.
import * as vscode from 'vscode'

/** An extension's reveal scrolls smoothly over a few frames: the line is drawn after this long (ms)… */
const LINE_DRAWN_MS = 200
/** …and a sideways scroll after this long. */
const SIDEWAYS_DRAWN_MS = 350

const drawn = (ms: number) => new Promise((res) => setTimeout(res, ms))

/** A mark longer than this (characters) is shown up to here: an editor as narrow as ~66 columns still fits it. */
const SHOWN_CHARS = 60

/** Whether `line` is on `e`'s screen. */
const lineShown = (e: vscode.TextEditor, line: number) => e.visibleRanges.some((v) => v.start.line <= line && line <= v.end.line)

/**
 * The characters of `r`'s first line to have in view: from its start, at most SHOWN_CHARS. A range from the line's own
 * text (whole lines) needs its start only: the line is read from there, however long it is.
 */
function charsToShow(doc: vscode.TextDocument, r: vscode.Range): { from: number; to: number } {
  const text = doc.lineAt(r.start.line)
  const from = r.start.character
  if (from <= text.firstNonWhitespaceCharacterIndex) return { from, to: from + 1 }
  const end = r.isSingleLine ? r.end.character : text.text.length
  return { from, to: Math.max(from + 1, Math.min(end, from + SHOWN_CHARS)) }
}

/**
 * `r`'s line brought on screen (centred) with column 1 (the indentation, the keywords) in view; only when `r` runs
 * past the editor's right edge does it scroll right, just enough to show it. `still()` false (the caller's reason
 * is gone), or the line scrolled away meanwhile, stops it.
 */
export async function revealKeepingIndent(e: vscode.TextEditor, r: vscode.Range, still: () => boolean): Promise<void> {
  // VS Code scrolls sideways only to a line it has drawn: first the line on screen.
  const line = r.start.line
  e.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport)
  await drawn(LINE_DRAWN_MS)
  await fromColumn1(e, r, still)
}

/**
 * `r`, on a line already on screen, brought into view sideways: past the right edge, or left of the view after an
 * earlier scroll right. One in view stays where it is; one that ends within the first SHOWN_CHARS columns brings
 * column 1 back. `still()` as above.
 */
export async function revealSideways(e: vscode.TextEditor, r: vscode.Range, still: () => boolean): Promise<void> {
  const { from, to } = charsToShow(e.document, r)
  if (to <= SHOWN_CHARS) return fromColumn1(e, r, still)
  // Not by way of column 1: two marks far right on one line would swing the code left and right again.
  if (still() && lineShown(e, r.start.line)) e.revealRange(new vscode.Range(r.start.line, from, r.start.line, to), vscode.TextEditorRevealType.Default)
}

/** Column 1 with `r` (both, if they fit), then `r` alone (if they didn't: the least scroll right). */
async function fromColumn1(e: vscode.TextEditor, r: vscode.Range, still: () => boolean): Promise<void> {
  const line = r.start.line
  if (!still() || !lineShown(e, line)) return
  const { from, to } = charsToShow(e.document, r)
  e.revealRange(new vscode.Range(line, 0, line, to), vscode.TextEditorRevealType.Default)
  if (from === 0) return
  await drawn(SIDEWAYS_DRAWN_MS)
  if (!still() || !lineShown(e, line)) return
  e.revealRange(new vscode.Range(line, from, line, to), vscode.TextEditorRevealType.Default)
}
