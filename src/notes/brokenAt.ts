// Where a note file that can't be read is wrong, found from its JSON (not from the words of the reason it was
// refused, which may change): the first field that is not what a note file has. Pure.

import { parseJson } from '../core/format/result'
import { jsonErrorPlace } from '../core/json/parseError'
import { VERSIONS } from '../core/format/versions'

const isInt = (x: unknown): x is number => Number.isInteger(x)

/** The fields of a note file in the order the reader checks them, each with whether its value is one a note has. */
const FIELDS: [string, (v: Record<string, any>) => boolean][] = [
  ['version', (v) => v.version === undefined || v.version === VERSIONS.note],
  ['file', (v) => typeof v.file === 'string' && v.file !== ''],
  ['target', (v) => v.target === undefined || v.target === 'file' || v.target === 'folder'],
  ['range', (v) => !!v.target || (isInt(v.range?.start) && isInt(v.range?.end) && v.range.start >= 1 && v.range.end >= v.range.start)],
  ['status', (v) => v.status === undefined || v.status === 'open' || v.status === 'resolved'],
  ['messages', (v) => Array.isArray(v.messages) && v.messages.length > 0 && v.messages.every((m: any) => typeof m?.body === 'string')],
]

/** Where the parser stops in `text` (its error says "at position N", or that the text ended too soon); undefined: it
 *  parses, or its error names no place ("Unexpected token 'x'"). */
function stopsAt(text: string): number | undefined {
  try { JSON.parse(text); return undefined } catch (e) {
    const m = (e as Error).message
    const at = jsonErrorPlace(m).offset
    if (at !== undefined) return Math.min(at, text.length)
    return /end of JSON input/.test(m) ? text.length : undefined
  }
}

/** Whether `text` is wrong before its end (not only cut off). */
const wrongBeforeEnd = (text: string) => {
  try { JSON.parse(text); return false } catch { return (stopsAt(text) ?? -1) < text.length }
}

/** Where the parser stopped in `text`, which is not JSON: as its error says, else the shortest start of the text that
 *  is already wrong ends there. Cut off: the end. */
function syntaxErrorAt(text: string): number {
  const named = stopsAt(text)
  if (named !== undefined) return named
  let ok = 0
  let wrong = text.length
  while (wrong - ok > 1) {
    const mid = (ok + wrong) >> 1
    if (wrongBeforeEnd(text.slice(0, mid))) wrong = mid
    else ok = mid
  }
  return wrong - 1
}

/** Where in `text` (a note file) the cursor goes to fix it: where the parser stopped when it is not JSON, a wrong
 *  field's name, or the top (0) when no field is to blame. */
export function brokenOffset(text: string): number {
  const json = parseJson(text)
  if (!json.ok) return syntaxErrorAt(text)
  const v = json.value
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 0
  const field = FIELDS.find(([, ok]) => !ok(v as Record<string, any>))?.[0]
  const at = field ? text.indexOf(`"${field}"`) : -1
  return Math.max(at, 0)
}
