// Writes the PR tours workflow into a repository folder, never over a file that is there (the repository's own
// version of it may be edited). No vscode here: unit-tested.
import { promises as fs } from 'fs'
import * as path from 'path'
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
