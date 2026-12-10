// What Code Journeys: Add PR Tours to This Repo says (no vscode: unit-tested): after writing the workflow, and after
// updating an existing one's pin, triggers and permissions.
import * as path from 'path'
import { PR_TOUR_WORKFLOW } from '../core/prTourRecipe'
import { actionPin, isShaPin, pinIsCurrent, workflowIsCurrent } from './workflowPin'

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

export const pinDiffers = (ref: string, version: string): string =>
  `${WORKFLOW} uses the action at ${ref}; this extension is ${version}.`

/** The pin is current but the triggers or permissions are an older setup's (on every push). */
export const OLDER_SETUP = `${WORKFLOW} is an older setup: it runs on every push.`

/** The files to merge: the workflow when this run wrote it, .gitattributes when it marked tours generated. */
const toMerge = (o: { workflow: boolean; marked: boolean }) =>
  [...(o.workflow ? [WORKFLOW] : []), ...(o.marked ? [GITATTRIBUTES] : [])]

/** What the command says after writing: the line, and whether it offers to update the pin. */
export function setupMessage(o: { created: boolean; marked: boolean; workflow: string; version: string }): {
  text: string
  updatePin: boolean
} {
  const pin = o.created ? undefined : actionPin(o.workflow)
  if (pin && !pinIsCurrent(pin, o.version)) return { text: pinDiffers(pin.ref, o.version), updatePin: true }
  if (pin && !workflowIsCurrent(o.workflow, o.version)) return { text: OLDER_SETUP, updatePin: true }
  const files = toMerge({ workflow: o.created, marked: o.marked })
  return { text: files.length ? mergeIt(files) : ALREADY_THERE, updatePin: false }
}

/** What the command says after updating the workflow to `updated`: move a commit pin by hand, or merge it. */
export function updatedMessage(o: { updated: string; marked: boolean; version: string }): string {
  const pin = actionPin(o.updated)
  if (pin && isShaPin(pin) && !pinIsCurrent(pin, o.version)) return updateSha(o.version)
  return mergeIt(toMerge({ workflow: true, marked: o.marked }))
}
