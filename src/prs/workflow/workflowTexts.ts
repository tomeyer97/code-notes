// Everything Code Journeys: Add PR Tours to This Repo says (no vscode: unit-tested): picking the folder, a repository
// without GitHub, after writing the workflow and the .gitattributes line; for an existing workflow that is out of date,
// which of its pin, triggers and permissions Update changes; and after Update, what it changed.
import * as path from 'path'
import { COLLAPSED } from '../../core/prTour'
import { PR_TOUR_WORKFLOW, releaseTag, UPDATE_WORKFLOW } from '../../core/prTourRecipe'
import { actionPin, isShaPin, outdatedParts, type ActionPin, type WorkflowPart } from './workflowPin'

/** The workflow's file name, as the messages name it. */
const WORKFLOW = path.posix.basename(PR_TOUR_WORKFLOW)
const GITATTRIBUTES = '.gitattributes'

/** The folder picker's placeholder, when the window has several. */
export const PICK_FOLDER = 'The repository to add PR tours to'
/** No folder open. */
export const NO_FOLDER = 'Open the repository\'s folder first.'

export const NO_GITHUB = 'This repository has no GitHub remote: PR tours need GitHub pull requests.'
/** NO_GITHUB's button that adds the workflow all the same. */
export const ADD_ANYWAY = 'Add Anyway'

/** What to do next: merge into the default branch (pull_request_target runs the base branch's workflow). */
export const mergeIt = (files: string[]): string =>
  `Merge ${files.join(' and ')} into the default branch: pull requests opened or reopened after that get the tour link `
  + `(not the one adding ${files.length > 1 ? 'them' : 'it'}).`

/** After updating a workflow pinned to a commit: the sha is the person's to move. */
export const updateSha = (version: string): string =>
  `Update the action's sha in ${WORKFLOW} to ${releaseTag(version)}'s commit, then merge it.`

export const ALREADY_THERE = `${WORKFLOW} is there already: opened as it is.`

/** The button that brings an out-of-date workflow to this version. */
export const UPDATE = UPDATE_WORKFLOW

/** Parts in words, the pin as `pin` says it: "its pin (v0.1.0 → v1.2.3), triggers and permissions". */
function partsText(parts: WorkflowPart[], pin: string): string {
  const words = parts.map((p) => (p === 'pin' ? pin : p))
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]
  return `its ${list}`
}

/** The .gitattributes line, as a question names it before writing it. */
const ADDS_LINE = `adds a ${GITATTRIBUTES} line (shared tours ${COLLAPSED})`

/** The workflow is not this version's: what Update changes (`unmarked`: and the .gitattributes line it adds). */
export function outOfDate(parts: WorkflowPart[], pin: ActionPin | undefined, version: string, unmarked = false): string {
  const pinWord = isShaPin(pin) ? 'pin (a commit: you move it)' : `pin (${pin?.ref} → ${releaseTag(version)})`
  return `${WORKFLOW} is out of date. ${UPDATE} changes ${partsText(parts, pinWord)}${unmarked ? `, and ${ADDS_LINE}` : ''}.`
}

/** The workflow is current but shared tours aren't marked generated: asked before the line is written. */
export const MARK_QUESTION = `${WORKFLOW} is there already. Add a ${GITATTRIBUTES} line (shared tours ${COLLAPSED})?`
/** MARK_QUESTION's button. */
export const ADD_LINE = 'Add'

/** The files to merge: the workflow when this run wrote it, .gitattributes when it marked tours generated. */
const toMerge = (o: { workflow: boolean; marked: boolean }) =>
  [...(o.workflow ? [WORKFLOW] : []), ...(o.marked ? [GITATTRIBUTES] : [])]

/** What the command says: after writing a new workflow (and the line, `marked`), what to merge; for one that was there,
 *  nothing is written before the person answers: the parts Update would change (and the .gitattributes line it would
 *  add, `unmarked`), or the question about the line alone (`ask`). */
export function setupMessage(o: { created: boolean; marked: boolean; workflow: string; version: string; unmarked?: boolean }): {
  text: string
  outdated: WorkflowPart[]
  ask?: 'mark'
} {
  const outdated = o.created ? [] : outdatedParts(o.workflow, o.version)
  if (outdated.length) return { text: outOfDate(outdated, actionPin(o.workflow), o.version, !!o.unmarked), outdated }
  if (!o.created && o.unmarked) return { text: MARK_QUESTION, outdated, ask: 'mark' }
  const files = toMerge({ workflow: o.created, marked: o.marked })
  return { text: files.length ? mergeIt(files) : ALREADY_THERE, outdated }
}

/** What the command says after Update changed `changed` of the workflow, now `updated`: move a commit pin by hand, or
 *  merge it. */
export function updatedMessage(o: { updated: string; changed: WorkflowPart[]; marked: boolean; version: string }): string {
  // A commit pin is not moved by Update: the person moves it, then merges.
  const shaLeft = o.changed.includes('pin') && isShaPin(actionPin(o.updated))
  const moved = shaLeft ? o.changed.filter((p) => p !== 'pin') : o.changed
  const said = moved.length ? `Updated ${partsText(moved, `pin (${releaseTag(o.version)})`)}. ` : ''
  const next = shaLeft ? updateSha(o.version) : mergeIt(toMerge({ workflow: true, marked: o.marked }))
  return `${said}${next}`
}
