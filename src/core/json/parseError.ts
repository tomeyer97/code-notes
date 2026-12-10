// Where JSON.parse stopped, read from its error's words: the one place that knows how the engine says it. V8 words it
// "… in JSON at position 42 (line 3 column 5)" (Node 22), "… at position 42" (older), or names no place ("Unexpected
// end of JSON input"). Pure.
import { lineCol } from './spans'

/** What a JSON.parse error names: the offset it stopped at, and its line and column (1-based), each when it says. */
export interface JsonErrorPlace { offset?: number; line?: number; col?: number }

const POSITION = /\bposition (\d+)/
const LINE_COL = /\bline (\d+) column (\d+)/

/** The place a JSON.parse error's message names. */
export function jsonErrorPlace(message: string): JsonErrorPlace {
  const pos = POSITION.exec(message)
  const lc = LINE_COL.exec(message)
  return {
    ...(pos ? { offset: Number(pos[1]) } : {}),
    ...(lc ? { line: Number(lc[1]), col: Number(lc[2]) } : {}),
  }
}

/** The line and column (1-based) a JSON.parse error of `text` points at: the ones it names, else those of the offset
 *  it names in `text`; undefined when it names neither. */
export function jsonErrorLineCol(message: string, text: string | undefined): { line: number; col: number } | undefined {
  const at = jsonErrorPlace(message)
  if (at.line !== undefined && at.col !== undefined) return { line: at.line, col: at.col }
  if (at.offset === undefined || typeof text !== 'string') return undefined
  const { line, col } = lineCol(text, Math.min(at.offset, text.length))
  return { line: line + 1, col: col + 1 }
}

/** The line (1-based) a JSON.parse error `e` of `text` points at, when it says. */
export const jsonErrorLine = (text: string, e: unknown): number | undefined =>
  jsonErrorLineCol(e instanceof Error ? e.message : '', text)?.line

/** The JSON in `text`, or why it is not JSON (with the line, when the parser says) and the parser's error. */
export type JsonText = { ok: true; json: unknown } | { ok: false; why: string; line?: number; error: unknown }

export function readJsonText(text: string): JsonText {
  try { return { ok: true, json: JSON.parse(text) } } catch (e) {
    const line = jsonErrorLine(text, e)
    return { ok: false, why: line ? `not valid JSON (line ${line})` : 'not valid JSON', ...(line ? { line } : {}), error: e }
  }
}
