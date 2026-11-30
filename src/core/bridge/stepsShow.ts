// steps.show's steps checked against the files they name, and wrapped into a journey (format v2) the walk can show:
// one synthetic box per file, each step in its file's box. A step that can't be shown is left out and said in
// `problems`; the rest keep what they were sent with (marks, links, values, refs, scene). Pure: the files are looked
// up by the caller (bridge/stepFiles.ts). Unit-tested in test/bridgeStepsShow.test.ts.
import { baseName } from '../paths'
import { findMark, markCodeProblem, readMarks } from '../format/marks'
import { FORMAT_VERSION, MAX_NODE_LABEL } from '../format/journeyModel'

/** What a step's file is to the tour: its path in the tour's folder and its lines, or why it can't be used. */
export type StepFile = { path: string; lines: string[] } | { problem: 'missing' | 'outside' }

/** How a file a step names is looked up (as written: absolute, or relative to the tour's folder). */
export type FileLookup = (name: string) => StepFile

/** A step's anchor taken from the code at its lines (journeys/steps.ts captureStepAnchor). */
export type Capture = (lines: string[], range: { start: number; end: number }) => unknown

/** Each step's marks: how many light (their match found near their lines), how many don't. */
export interface MarkCount { step: number; lit: number; missed: number }

/** The usable steps as a journey (as written: readJourney reads it), its marks counted, and what was left out. */
export interface WrappedSteps { journey: Record<string, unknown>; usable: number[]; marks: MarkCount[]; problems: string[] }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isLine = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1
const hasPath = (f: StepFile): f is { path: string; lines: string[] } => 'path' in f

const FILE_PROBLEM = { missing: 'file not found', outside: 'file outside the open folders' } as const

/** Every file the steps name (their own, their marks', links' and values'), as written, each once. */
export function namedFiles(steps: unknown[]): string[] {
  const out = new Set<string>()
  const add = (v: unknown) => { if (typeof v === 'string' && v.trim()) out.add(v) }
  for (const s of steps.filter(isRecord)) {
    add(s.file)
    for (const list of [s.marks, s.links, s.values]) if (Array.isArray(list)) for (const x of list.filter(isRecord)) add(x.file)
  }
  return [...out]
}

/** Why a step can't be shown (its shape), or ''. */
function shapeProblem(s: unknown, maxText: number): string {
  if (!isRecord(s)) return 'not an object'
  if (typeof s.file !== 'string' || !s.file.trim()) return 'file: a path is needed'
  const r = s.range
  if (!isRecord(r) || !isLine(r.start) || (r.end !== undefined && (!isLine(r.end) || r.end < r.start))) {
    return 'range: {start, end} lines (1-based, end at or after start) are needed'
  }
  if (typeof s.lead !== 'string' || !s.lead.trim()) return 'lead: text is needed'
  for (const k of ['lead', 'details']) {
    const v = s[k]
    if (typeof v === 'string' && v.length > maxText) return `${k}: longer than ${maxText} characters`
  }
  return ''
}

/** A part's `file` in the tour's folder when it was sent absolute (as written otherwise). */
function inFolder(parts: unknown, file: FileLookup): unknown {
  if (!Array.isArray(parts)) return parts
  return parts.map((x) => {
    if (!isRecord(x) || typeof x.file !== 'string') return x
    const f = file(x.file)
    return hasPath(f) ? { ...x, file: f.path } : x
  })
}

/** A step as the journey holds it: its file in the folder, its box, an anchor taken from the code when it had none. */
function wrapStep(s: Record<string, unknown>, f: { path: string; lines: string[] }, node: string, file: FileLookup, capture: Capture) {
  const r = s.range as { start: number; end?: number }
  const range = { start: r.start, end: r.end ?? r.start }
  return {
    ...s, node, file: f.path, range,
    anchor: s.anchor ?? capture(f.lines, range),
    links: inFolder(s.links, file), values: inFolder(s.values, file), marks: inFolder(s.marks, file),
  }
}

/** Tour step `n`'s marks against the code: lit (found near their lines), or missed and why (`sent`: its number in the
 *  request, as problems name it). */
function countMarks(n: number, sent: number, s: Record<string, unknown>, own: StepFile, file: FileLookup, problems: string[]): MarkCount {
  const read = readMarks(s.marks)
  let lit = 0
  for (const p of read.problems) problems.push(`step ${sent}: ${p.what}`)
  read.marks.forEach((m, k) => {
    const f = m.file === undefined ? own : file(m.file)
    const doc = hasPath(f) ? f.lines : null
    if (doc && findMark(doc, m)?.found) { lit++; return }
    const why = markCodeProblem({ doc, file: m.file ?? (hasPath(own) ? own.path : ''), mark: m, onMissing: 'drop' })
    problems.push(`step ${sent}: mark ${k + 1}: ${why?.what ?? 'nothing is lit'}`)
  })
  return { step: n, lit, missed: read.marks.length - lit + read.problems.filter((p) => p.k !== undefined).length }
}

/** A box per file, in the order the files first appear. */
function boxes(paths: string[]): { id: string; kind: 'module'; label: string; summary: string; path: string }[] {
  return paths.map((p, i) => ({ id: `file-${i + 1}`, kind: 'module', label: baseName(p).slice(0, MAX_NODE_LABEL), summary: '', path: p }))
}

/**
 * The steps that can be shown, wrapped into a journey titled `title`; `usable` are their indexes in `steps`. A step is
 * left out when its shape is wrong, its file is missing or outside the open folders, or its lines go past the file's
 * end.
 */
export function wrapSteps(title: string, steps: unknown[], file: FileLookup, capture: Capture, maxText: number): WrappedSteps {
  const problems: string[] = []
  const kept: { s: Record<string, unknown>; f: { path: string; lines: string[] }; i: number }[] = []
  steps.forEach((s, i) => {
    const why = shapeProblem(s, maxText)
    const name = isRecord(s) && typeof s.file === 'string' ? ` (${s.file})` : ''
    if (why) return problems.push(`step ${i + 1}${name}: ${why}; left out`)
    const step = s as Record<string, unknown>
    const f = file(step.file as string)
    if (!hasPath(f)) return problems.push(`step ${i + 1}${name}: ${FILE_PROBLEM[f.problem]}; left out`)
    const r = step.range as { start: number; end?: number }
    const end = r.end ?? r.start
    if (end > f.lines.length) return problems.push(`step ${i + 1}${name}: lines ${r.start}-${end} go past the end of the file (${f.lines.length} lines); left out`)
    kept.push({ s: step, f, i })
  })
  const paths = [...new Set(kept.map((k) => k.f.path))]
  const nodeOf = (p: string) => `file-${paths.indexOf(p) + 1}`
  const marks = kept.map((k, n) => countMarks(n + 1, k.i + 1, k.s, k.f, file, problems))
  const journey = {
    version: FORMAT_VERSION, id: 'bridge', title, question: title, summary: '',
    nodes: boxes(paths), edges: [],
    steps: kept.map((k) => wrapStep(k.s, k.f, nodeOf(k.f.path), file, capture)),
  }
  return { journey, usable: kept.map((k) => k.i), marks, problems }
}

/**
 * The tour step a request's `start` (1-based, of the steps sent) opens: that step, or the next one kept when it was
 * left out, else the last one kept.
 */
export function startStep(start: number, usable: number[]): number {
  const at = usable.findIndex((i) => i >= start - 1)
  return at >= 0 ? at + 1 : usable.length
}
