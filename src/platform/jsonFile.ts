// Reading and writing a JSON file: one the extension does not own the shape of (a journey an agent wrote, a request a
// script left) read as `unknown` for the caller to narrow, with why it can't be used; the extension's own small files
// read as what they are, or undefined. Written whole, never half (a watcher may read it any time). No vscode here.
import * as fs from 'fs'
import * as path from 'path'
import { report } from './run'

/** The line a JSON.parse error points at in `text` (from its position), when it says. */
export function jsonErrorLine(text: string, e: unknown): number | undefined {
  const msg = e instanceof Error ? e.message : ''
  const line = /line (\d+)/.exec(msg)
  if (line) return Number(line[1])
  const pos = /position (\d+)/.exec(msg)
  return pos ? text.slice(0, Number(pos[1])).split('\n').length : undefined
}

/** A JSON file read: its value, or why it is not JSON (and the line, when the parser says). */
export type JsonRead = { ok: true; json: unknown } | { ok: false; why: string; line?: number; error: unknown }

/** The JSON in `file`: undefined when there is no such file (or it can't be read: `unreadable` hears why); else its
 *  value, or why it is not JSON. */
export async function readJson(file: string, unreadable?: (e: unknown) => void): Promise<JsonRead | undefined> {
  let text: string
  try { text = await fs.promises.readFile(file, 'utf8') } catch (e) {
    unreadable?.(e)
    return undefined
  }
  try { return { ok: true, json: JSON.parse(text) } } catch (e) {
    const line = jsonErrorLine(text, e)
    return { ok: false, why: line ? `not valid JSON (line ${line})` : 'not valid JSON', ...(line ? { line } : {}), error: e }
  }
}

/** The file's JSON; undefined when it is missing (said nowhere), can't be read or is not JSON (logged). */
export async function readJsonFile(file: string): Promise<unknown> {
  const what = { what: `read ${file}` }
  const r = await readJson(file, (e) => { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') report(e, what) })
  if (r && !r.ok) report(r.error, what)
  return r?.ok ? r.json : undefined
}

/** The file's JSON as the extension wrote it (its own small files); undefined when it is missing or not JSON. */
export async function readOwnJson<T>(file: string): Promise<T | undefined> {
  const r = await readJson(file)
  return r?.ok ? (r.json as T) : undefined
}

/** `v` as JSON with two spaces, through a temporary file renamed over `file` (its folder made). */
export async function writeJsonFile(file: string, v: unknown): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true })
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`)
  await fs.promises.writeFile(tmp, JSON.stringify(v, null, 2) + '\n')
  await fs.promises.rename(tmp, file)
}
