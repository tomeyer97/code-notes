// What Code Notes: Add PR Tours to This Repo writes and checks in a repository folder: the PR tours workflow (never
// over a file that is there: the repository's own version of it may be edited), the .gitattributes line that marks
// shared tours as generated (GitHub collapses them in a diff), whether the repository has a GitHub remote, and an
// existing workflow's pin, triggers and permissions (brought to this version's recipe on request). No vscode here: unit-tested.
import { promises as fs } from 'fs'
import * as path from 'path'
import { remoteRepo, type Remote } from '../core/gitRemote'
import { PR_TOUR_WORKFLOW, prTourWorkflow } from '../core/prTourRecipe'

/** The workflow file's path, and whether this call wrote it (false: it was there, left as it was). */
export interface WorkflowWritten { file: string; created: boolean }

export async function writePrTourWorkflow(folder: string, version: string): Promise<WorkflowWritten> {
  const file = path.join(folder, ...PR_TOUR_WORKFLOW.split('/'))
  await fs.mkdir(path.dirname(file), { recursive: true })
  try {
    // 'wx': fails when the file exists, in the same step as the write (nothing can slip in between).
    await fs.writeFile(file, prTourWorkflow(version), { flag: 'wx' })
    return { file, created: true }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return { file, created: false }
    throw e
  }
}

/** Shared tours are generated files: GitHub collapses them in Files changed and leaves them out of language stats. */
export const GENERATED_TOURS = '.code-notes/tours/** linguist-generated=true'

/** Adds GENERATED_TOURS to the folder's .gitattributes (made when missing); false when the line was there already. */
export async function markToursGenerated(folder: string): Promise<boolean> {
  const file = path.join(folder, '.gitattributes')
  let text = ''
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  if (text.split(/\r?\n/).some((l) => l.trim().split(/\s+/).join(' ') === GENERATED_TOURS)) return false
  await fs.writeFile(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${GENERATED_TOURS}\n`)
  return true
}

/** One of the remotes is on GitHub (github.com, or a GitHub Enterprise host with "github" in its name). */
export function hasGithubRemote(remotes: readonly Remote[]): boolean {
  return remotes.some((r) => {
    const host = remoteRepo(r.url)?.host
    return !!host && /(^|[.-])github([.-]|$)/.test(host)
  })
}

const USES = /^(\s*-?\s*uses:\s*tomeyer97\/code-notes\/action@)(\S+)([ \t]+#[ \t]*(\S+))?[ \t]*$/m

/** The action's pin in a workflow's text (a tag, a branch or a commit, and its `# v1.2.3` comment); undefined: none. */
export function actionPin(text: string): { ref: string; note?: string } | undefined {
  const m = USES.exec(text)
  return m ? { ref: m[2], ...(m[4] ? { note: m[4] } : {}) } : undefined
}

/** The pin is this version's tag (or a commit noted as it). */
export const pinIsCurrent = (pin: { ref: string; note?: string }, version: string): boolean =>
  pin.ref === `v${version}` || pin.note === `v${version}`

/** A top-level key's block in a workflow (`on:`, `permissions:`): its line and the indented lines under it. */
const block = (key: string) => new RegExp(`^(?:${key}|'${key}'|"${key}"):.*\\n(?:[ \\t]+\\S.*\\n)*`, 'm')
const ON = block('on')
const PERMISSIONS = block('permissions')
const recipeBlock = (re: RegExp, version: string) => re.exec(prTourWorkflow(version))![0]
const withNewline = (t: string) => (t.endsWith('\n') ? t : `${t}\n`)

/** The pin is a commit (a sha): only the person can move it, to the release's commit. */
export const isShaPin = (pin: { ref: string } | undefined): boolean => !!pin && /^[0-9a-f]{40}$/.test(pin.ref)

/** The workflow runs when this version's recipe does, with its permissions, at this version (a sha pin noted as it). */
export function workflowIsCurrent(text: string, version: string): boolean {
  const pin = actionPin(text)
  const t = withNewline(text)
  return !!pin && pinIsCurrent(pin, version) && ON.exec(t)?.[0] === recipeBlock(ON, version)
    && PERMISSIONS.exec(t)?.[0] === recipeBlock(PERMISSIONS, version)
}

/**
 * The workflow brought to this version's recipe: its triggers (`on:`) and `permissions:` replaced by the recipe's
 * (older ones ran on every push), and its pin moved to `v<version>`. A commit pin is left as it is (its new sha can't
 * be known here: the message asks for it). Everything else (the job, its name, `with:` inputs, comments) is kept.
 */
export function updatePin(text: string, version: string): string {
  let out = withNewline(text)
  const pin = actionPin(out)
  if (pin && !isShaPin(pin)) out = out.replace(USES, (_all, head: string) => `${head}v${version}`)
  out = ON.test(out) ? out.replace(ON, recipeBlock(ON, version)) : out
  const perms = recipeBlock(PERMISSIONS, version)
  if (PERMISSIONS.test(out)) out = out.replace(PERMISSIONS, perms)
  else if (ON.test(out)) out = out.replace(ON, (on) => `${on}${perms}`)
  return out
}

export const NO_GITHUB = 'This repository has no GitHub remote: PR tours need GitHub pull requests.'

/** What to do next: merge into the default branch (pull_request_target runs the base branch's workflow). */
export const mergeIt = (files: string[]): string =>
  `Merge ${files.join(' and ')} into the default branch: pull requests opened or reopened after that get the tour link `
  + `(not the one adding ${files.length > 1 ? 'them' : 'it'}).`
/** After updating a workflow pinned to a commit: the sha is the person's to move. */
export const updateSha = (version: string): string => `Update the action's sha in pr-tour.yml to v${version}'s commit, then merge it.`
export const ALREADY_THERE = 'pr-tour.yml is there already: opened as it is.'
export const pinDiffers = (ref: string, version: string): string => `pr-tour.yml uses the action at ${ref}; this extension is ${version}.`
/** The pin is current but the triggers or permissions are an older setup's (on every push). */
export const OLDER_SETUP = 'pr-tour.yml is an older setup: it runs on every push.'

/** What the command says after writing: the line, and whether it offers to update the pin. */
export function setupMessage(o: { created: boolean; marked: boolean; workflow: string; version: string }): { text: string; updatePin: boolean } {
  const pin = o.created ? undefined : actionPin(o.workflow)
  if (pin && !pinIsCurrent(pin, o.version)) return { text: pinDiffers(pin.ref, o.version), updatePin: true }
  if (pin && !workflowIsCurrent(o.workflow, o.version)) return { text: OLDER_SETUP, updatePin: true }
  const files = [...(o.created ? ['pr-tour.yml'] : []), ...(o.marked ? ['.gitattributes'] : [])]
  return { text: files.length ? mergeIt(files) : ALREADY_THERE, updatePin: false }
}
