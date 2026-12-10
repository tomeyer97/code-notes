// What Code Notes: Add PR Tours to This Repo writes and checks in a repository folder: the PR tours workflow (never
// over a file that is there: the repository's own version of it may be edited), the .gitattributes line that marks
// shared tours as generated (GitHub collapses them in a diff), whether the repository has a GitHub remote, and the
// action's pin in an existing workflow. No vscode here: unit-tested.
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

/**
 * The workflow with its pin moved to `v<version>`, and `checks: write` added beside `pull-requests: write` when it
 * is missing (this version's action also publishes a check run). Everything else is left as it is.
 */
export function updatePin(text: string, version: string): string {
  let out = text.replace(USES, (_all, head: string) => `${head}v${version}`)
  if (!/^\s*checks:\s*write\s*$/m.test(out)) {
    out = out.replace(/^([ \t]*)pull-requests:[ \t]*write[ \t]*$/m, (l, indent: string) => `${l}\n${indent}checks: write`)
  }
  return out
}

export const NO_GITHUB = 'This repository has no GitHub remote: PR tours need GitHub pull requests.'

/** What to do next: merge into the default branch (pull_request_target runs the base branch's workflow). */
export const mergeIt = (files: string[]): string =>
  `Merge ${files.join(' and ')} into the default branch: pull requests opened or pushed to after that get the tour link `
  + `(not the one adding ${files.length > 1 ? 'them' : 'it'}).`
export const ALREADY_THERE = 'pr-tour.yml is there already: opened as it is.'
export const pinDiffers = (ref: string, version: string): string => `pr-tour.yml uses the action at ${ref}; this extension is ${version}.`

/** What the command says after writing: the line, and whether it offers to update the pin. */
export function setupMessage(o: { created: boolean; marked: boolean; workflow: string; version: string }): { text: string; updatePin: boolean } {
  const pin = o.created ? undefined : actionPin(o.workflow)
  if (pin && !pinIsCurrent(pin, o.version)) return { text: pinDiffers(pin.ref, o.version), updatePin: true }
  const files = [...(o.created ? ['pr-tour.yml'] : []), ...(o.marked ? ['.gitattributes'] : [])]
  return { text: files.length ? mergeIt(files) : ALREADY_THERE, updatePin: false }
}
