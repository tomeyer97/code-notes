// An existing PR tours workflow read and brought up to date as text (no YAML parser among the dependencies): the
// action's pin, the triggers (`on:`) and the `permissions:`, compared with and replaced by this version's recipe
// (src/core/prTourRecipe.ts). Pure: unit-tested.
import { ACTION, isCommitSha } from '../core/prLink'
import { prTourWorkflow } from '../core/prTourRecipe'

/** The action's pin and its `# v1.2.3` note. */
export interface ActionPin { ref: string; note?: string }

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/**
 * The step that uses the action: `      - uses: tomeyer97/code-notes/action@v1.2.3` or `uses: …/action@<sha> # v1.2.3`.
 * Groups: 1 everything up to the `@`, 2 the ref, 4 the note.
 */
const USES = new RegExp(`^(\\s*-?\\s*uses:\\s*${escaped(ACTION)}@)(\\S+)([ \\t]+#[ \\t]*(\\S+))?[ \\t]*$`, 'm')

/** The action's pin in a workflow's text (a tag, a branch or a commit, and its `# v1.2.3` comment); undefined: none. */
export function actionPin(text: string): ActionPin | undefined {
  const m = USES.exec(text)
  return m ? { ref: m[2], ...(m[4] ? { note: m[4] } : {}) } : undefined
}

/** The pin is this version's tag (or a commit noted as it). */
export const pinIsCurrent = (pin: ActionPin, version: string): boolean =>
  pin.ref === `v${version}` || pin.note === `v${version}`

/** The pin is a commit (a sha): only the person can move it, to the release's commit. */
export const isShaPin = (pin: { ref: string } | undefined): boolean => !!pin && isCommitSha(pin.ref)

/**
 * A top-level key's block in a workflow: its line and the indented lines under it, the key bare or quoted.
 * `block('on')` matches `on:\n  push:\n    paths: [x]\n` up to the next unindented line.
 */
const block = (key: string) => new RegExp(`^(?:${key}|'${key}'|"${key}"):.*\\n(?:[ \\t]+\\S.*\\n)*`, 'm')
/** `on:` and the triggers under it. */
const ON = block('on')
/** `permissions:` and the permissions under it. */
const PERMISSIONS = block('permissions')

/** This version's recipe's `on:` and `permissions:` blocks. */
function recipeBlocks(version: string): { on: string; permissions: string } {
  const recipe = prTourWorkflow(version)
  return { on: ON.exec(recipe)![0], permissions: PERMISSIONS.exec(recipe)![0] }
}

const withNewline = (t: string) => (t.endsWith('\n') ? t : `${t}\n`)

/** A `permissions:` block without `checks: write`: an older setup's grant for the check run (gone), harmless. */
const withoutChecks = (block: string) => block.replace(/^[ \t]+checks:[ \t]*write[ \t]*\n/m, '')

/** The workflow runs when this version's recipe does, with its permissions, at this version (a sha pin noted as it). */
export function workflowIsCurrent(text: string, version: string): boolean {
  const pin = actionPin(text)
  if (!pin || !pinIsCurrent(pin, version)) return false
  const t = withNewline(text)
  const recipe = recipeBlocks(version)
  return ON.exec(t)?.[0] === recipe.on && withoutChecks(PERMISSIONS.exec(t)?.[0] ?? '') === recipe.permissions
}

/**
 * The workflow brought to this version's recipe: its triggers (`on:`) and `permissions:` replaced by the recipe's
 * (older ones ran on every push), and its pin moved to `v<version>`. A commit pin is left as it is (its new sha can't
 * be known here: the message asks for it). Everything else (the job, its name, `with:` inputs, comments) is kept.
 */
export function updatePin(text: string, version: string): string {
  const recipe = recipeBlocks(version)
  let out = withNewline(text)
  const pin = actionPin(out)
  if (pin && !isShaPin(pin)) out = out.replace(USES, (_all, head: string) => `${head}v${version}`)
  if (ON.test(out)) out = out.replace(ON, recipe.on)
  if (PERMISSIONS.test(out)) out = out.replace(PERMISSIONS, recipe.permissions)
  else if (ON.test(out)) out = out.replace(ON, (on) => `${on}${recipe.permissions}`)
  return out
}
