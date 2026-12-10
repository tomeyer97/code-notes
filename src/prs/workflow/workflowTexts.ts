// What Code Journeys: Add PR Tours to This Repo says (no vscode: unit-tested): after writing the workflow and the
// .gitattributes line; for an existing workflow that is out of date, which of its pin, triggers and permissions Update
// changes; and after Update, what it changed.
import * as path from 'path'
import { PR_TOUR_WORKFLOW } from '../../core/prTourRecipe'
import { actionPin, isShaPin, outdatedParts, type ActionPin, type WorkflowPart } from './workflowPin'

/** The workflow's file name, as the messages name it. */
const WORKFLOW = path.posix.basename(PR_TOUR_WORKFLOW)
const GITATTRIBUTES = '.gitattributes'

export const NO_GITHUB = 'This repository has no GitHub remote: PR tours need GitHub pull requests.'

/** What to do next: merge into the default branch (pull_request_target runs the base branch's workflow). */
export const mergeIt = (files: string[]): string =>
  `Merge ${files.join(' and ')} into the default branch: pull requests opened or reopened after that get the tour link `
  + `(not the one adding ${files.length > 1 ? 'them' : 'it'}).`

/** After updating a workflow pinned to a commit: the sha is the person's to move. */
export const updateSha = (version: string): string =>
  `Update the action's sha in ${WORKFLOW} to v${version}'s commit, then merge it.`

export const ALREADY_THERE = `${WORKFLOW} is there already: opened as it is.`

/** The button that brings an out-of-date workflow to this version. */
export const UPDATE = 'Update'

/** Parts in words, the pin as `pin` says it: "its pin (v0.1.0 → v1.2.3), triggers and permissions". */
function partsText(parts: WorkflowPart[], pin: string): string {
  const words = parts.map((p) => (p === 'pin' ? pin : p))
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]
  return `its ${list}`
}

/** The workflow is not this version's: what Update changes. */
export function outOfDate(parts: WorkflowPart[], pin: ActionPin | undefined, version: string): string {
  const pinWord = isShaPin(pin) ? 'pin (a commit: you move it)' : `pin (${pin?.ref} → v${version})`
  return `${WORKFLOW} is out of date. ${UPDATE} changes ${partsText(parts, pinWord)}.`
}

/** The files to merge: the workflow when this run wrote it, .gitattributes when it marked tours generated. */
const toMerge = (o: { workflow: boolean; marked: boolean }) =>
  [...(o.workflow ? [WORKFLOW] : []), ...(o.marked ? [GITATTRIBUTES] : [])]

/** What the command says after writing: the line, and the parts Update would change (none: no Update offered). */
export function setupMessage(o: { created: boolean; marked: boolean; workflow: string; version: string }): {
  text: string
  outdated: WorkflowPart[]
} {
  const outdated = o.created ? [] : outdatedParts(o.workflow, o.version)
  if (outdated.length) return { text: outOfDate(outdated, actionPin(o.workflow), o.version), outdated }
  const files = toMerge({ workflow: o.created, marked: o.marked })
  return { text: files.length ? mergeIt(files) : ALREADY_THERE, outdated }
}

/** What the command says after Update changed `changed` of the workflow, now `updated`: move a commit pin by hand, or
 *  merge it. */
export function updatedMessage(o: { updated: string; changed: WorkflowPart[]; marked: boolean; version: string }): string {
  const pin = actionPin(o.updated)
  const done = o.changed.filter((p) => p !== 'pin' || !isShaPin(pin))
  const said = done.length ? `Updated ${partsText(done, `pin (v${o.version})`)}. ` : ''
  if (o.changed.includes('pin') && isShaPin(pin)) return `${said}${updateSha(o.version)}`
  return `${said}${mergeIt(toMerge({ workflow: true, marked: o.marked }))}`
}
