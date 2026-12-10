// An existing PR tours workflow read and brought up to date as lines (no YAML parser among the dependencies): the
// action's pin (its `uses:` line), the triggers (the top-level `on:` block) and the `permissions:` block, compared with
// and replaced by this version's recipe (src/core/prTourRecipe.ts). Everything else is kept line for line. Pure:
// unit-tested.
import { ACTION, isCommitSha } from '../../core/prLink'
import { prTourWorkflow, releaseTag } from '../../core/prTourRecipe'

/** The action's pin and its `# v1.2.3` note. */
export interface ActionPin { ref: string; note?: string }

// ---------- the workflow as lines ----------

/** The text's lines; the last is '' (the text ends with a newline). */
type Lines = string[]
const linesOf = (text: string): Lines => (text.endsWith('\n') ? text : `${text}\n`).split('\n')
const textOf = (lines: Lines) => lines.join('\n')

/** A top-level key's block, as line indexes [start, end): its line (the key bare or quoted) and the indented lines
 *  under it, up to the next line that is not indented (or blank). The first such key only. */
type Block = { start: number; end: number }

function blockOf(lines: Lines, key: string): Block | undefined {
  const start = lines.findIndex((l) => [key, `'${key}'`, `"${key}"`].some((k) => l.startsWith(`${k}:`)))
  if (start < 0) return undefined
  let end = start + 1
  while (end < lines.length && /^[ \t]+\S/.test(lines[end])) end++
  return { start, end }
}

/** A block's lines, each with its newline (as compared with the recipe's). */
const blockText = (lines: Lines, b: Block | undefined) => (b ? lines.slice(b.start, b.end).map((l) => `${l}\n`).join('') : '')

/** `text`'s lines in place of the block `b` (an empty block: inserted at its start). */
function putBlock(lines: Lines, b: Block, text: string): void {
  lines.splice(b.start, b.end - b.start, ...text.replace(/\n$/, '').split('\n'))
}

/** The step that uses the action: `      - uses: tomeyer97/code-notes/action@v1.2.3` or `uses: …/action@<sha> # v1.2.3`:
 *  its line, everything up to the ref (`head`), the ref and the note. */
type Uses = { at: number; head: string; ref: string; note?: string }

const USES_LINE = /^([ \t]*(?:-[ \t]*)?uses:[ \t]*)(\S+?)@(\S+)(?:[ \t]+#[ \t]*(\S+))?[ \t]*$/

function usesOf(lines: Lines): Uses | undefined {
  for (const [at, line] of lines.entries()) {
    const m = USES_LINE.exec(line)
    if (m && m[2] === ACTION) return { at, head: `${m[1]}${m[2]}@`, ref: m[3], ...(m[4] ? { note: m[4] } : {}) }
  }
  return undefined
}

// ---------- the pin ----------

/** The action's pin in a workflow's text (a tag, a branch or a commit, and its `# v1.2.3` comment); undefined: none. */
export function actionPin(text: string): ActionPin | undefined {
  const u = usesOf(linesOf(text))
  return u ? { ref: u.ref, ...(u.note ? { note: u.note } : {}) } : undefined
}

/** The pin is this version's tag (or a commit noted as it). */
export const pinIsCurrent = (pin: ActionPin, version: string): boolean =>
  pin.ref === releaseTag(version) || pin.note === releaseTag(version)

/** The pin is a commit (a sha): only the person can move it, to the release's commit. */
export const isShaPin = (pin: { ref: string } | undefined): boolean => !!pin && isCommitSha(pin.ref)

// ---------- compared with the recipe ----------

/** This version's recipe's `on:` and `permissions:` blocks. */
function recipeBlocks(version: string): { on: string; permissions: string } {
  const recipe = linesOf(prTourWorkflow(version))
  return { on: blockText(recipe, blockOf(recipe, 'on')), permissions: blockText(recipe, blockOf(recipe, 'permissions')) }
}

/** A `permissions:` block without `checks: write`: an older setup's grant for the check run (gone), harmless. */
const withoutChecks = (block: string) => block.replace(/^[ \t]+checks:[ \t]*write[ \t]*\n/m, '')

/** What of a workflow is not this version's: the pin, the triggers (`on:`), the permissions. */
export type WorkflowPart = 'pin' | 'triggers' | 'permissions'

/** The parts of the workflow (one that uses the action) that differ from this version's recipe, in that order. */
export function outdatedParts(text: string, version: string): WorkflowPart[] {
  const lines = linesOf(text)
  const pin = usesOf(lines)
  if (!pin) return []
  const recipe = recipeBlocks(version)
  const parts: WorkflowPart[] = []
  if (!pinIsCurrent(pin, version)) parts.push('pin')
  if (blockText(lines, blockOf(lines, 'on')) !== recipe.on) parts.push('triggers')
  if (withoutChecks(blockText(lines, blockOf(lines, 'permissions'))) !== recipe.permissions) parts.push('permissions')
  return parts
}

/** The workflow runs when this version's recipe does, with its permissions, at this version (a sha pin noted as it). */
export const workflowIsCurrent = (text: string, version: string): boolean =>
  !!actionPin(text) && !outdatedParts(text, version).length

// ---------- brought up to date: one step per part ----------

/** The pin moved to this version's tag; a commit pin is left as it is (its new sha can't be known here). */
function movePin(lines: Lines, version: string): void {
  const u = usesOf(lines)
  if (u && !isShaPin(u)) lines[u.at] = `${u.head}${releaseTag(version)}`
}

/** The recipe's triggers in place of the workflow's (a workflow without `on:` is left: no place to put them). */
function setTriggers(lines: Lines, on: string): void {
  const b = blockOf(lines, 'on')
  if (b) putBlock(lines, b, on)
}

/** The recipe's permissions in place of the workflow's; none there: right after `on:`. */
function setPermissions(lines: Lines, permissions: string): void {
  const b = blockOf(lines, 'permissions')
  if (b) return putBlock(lines, b, permissions)
  const on = blockOf(lines, 'on')
  if (on) putBlock(lines, { start: on.end, end: on.end }, permissions)
}

/**
 * The workflow brought to this version's recipe: the parts that differ (outdatedParts) replaced by the recipe's: its
 * triggers (`on:`; older ones ran on every push), its `permissions:`, and its pin moved to `v<version>`. A commit pin is
 * left as it is (the message asks for it). Everything else (the job, its name, `with:` inputs, comments) is kept.
 */
export function updatePin(text: string, version: string): string {
  const parts = outdatedParts(text, version)
  const recipe = recipeBlocks(version)
  const lines = linesOf(text)
  if (parts.includes('pin')) movePin(lines, version)
  if (parts.includes('triggers')) setTriggers(lines, recipe.on)
  if (parts.includes('permissions')) setPermissions(lines, recipe.permissions)
  return textOf(lines)
}
