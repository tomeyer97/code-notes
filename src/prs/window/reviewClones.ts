// The clones the cleanup commands look in (Clean Up Review Worktrees…, Restore Kept Edits…), each once: this window's
// folders', and those of every review worktree recorded (a record whose worktree is gone is forgotten on the way).
import * as fs from 'fs'
import { inspectClone } from '../open/cloneGit'
import { openFolders } from './openFolders'
import type { ReviewStore } from './prRecords'

/** The clones to look in, each once. */
export async function clonesToList(store: ReviewStore): Promise<string[]> {
  const roots = new Set<string>()
  for (const f of openFolders()) {
    const info = await inspectClone(f.uri.fsPath)
    if (info) roots.add(info.root)
  }
  for (const r of await store.all()) {
    const info = await inspectClone(r.worktree)
    if (info) roots.add(info.root)
    else if (!fs.existsSync(r.worktree)) await store.forget(r.worktree)
  }
  return [...roots]
}
