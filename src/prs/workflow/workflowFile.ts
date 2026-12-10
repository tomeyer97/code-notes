// What Code Journeys: Add PR Tours to This Repo writes and checks in a repository folder: the PR tours workflow (never
// over a file that is there: the repository's own version of it may be edited), the .gitattributes line that marks
// shared tours as generated (GitHub collapses them in a diff), and whether the repository has a GitHub remote. An
// existing workflow's pin is read and updated in workflowPin.ts; what the command says is in workflowTexts.ts. No
// vscode here: unit-tested.
import { promises as fs } from 'fs'
import * as path from 'path'
import { remoteRepo, type Remote } from '../../core/gitRemote'
import { withGeneratedTours } from '../../core/prTour'
import { PR_TOUR_WORKFLOW, prTourWorkflow } from '../../core/prTourRecipe'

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

/** The folder's .gitattributes doesn't mark shared tours generated yet (nothing is written here). */
export async function toursUnmarked(folder: string): Promise<boolean> {
  let text = ''
  try {
    text = await fs.readFile(path.join(folder, '.gitattributes'), 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  return withGeneratedTours(text) !== undefined
}

/** Adds GENERATED_TOURS (src/core/prTour.ts) to the folder's .gitattributes (made when missing); false when shared
 *  tours are marked generated there already. */
export async function markToursGenerated(folder: string): Promise<boolean> {
  const file = path.join(folder, '.gitattributes')
  let text = ''
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  const marked = withGeneratedTours(text)
  if (marked === undefined) return false
  await fs.writeFile(file, marked)
  return true
}

/** One of the remotes is on GitHub (github.com, or a GitHub Enterprise host with "github" in its name). */
export function hasGithubRemote(remotes: readonly Remote[]): boolean {
  return remotes.some((r) => {
    const host = remoteRepo(r.url)?.host
    return !!host && /(^|[.-])github([.-]|$)/.test(host)
  })
}
