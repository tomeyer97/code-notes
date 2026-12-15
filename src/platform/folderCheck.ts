// Making a folder the extension will put things in, checked first: never a system folder (making one under /proc never
// returns), never waiting forever on a stuck file system, and a failure in a few words (permission denied, read-only, …)
// for the person. No vscode here (unit-tested).
import * as fs from 'fs'
import * as path from 'path'

/** Folders nothing of the extension's can go in. */
const SYSTEM_FOLDERS = ['/proc', '/sys', '/dev']
/** How long making a folder may take. */
const MKDIR_MS = 5000

/** Why `folder` can't hold anything of the extension's, before anything is made there; undefined: it may. */
export function systemFolder(folder: string): string | undefined {
  if (process.platform === 'win32') return undefined
  const p = path.resolve(folder)
  return SYSTEM_FOLDERS.some((s) => p === s || p.startsWith(`${s}/`)) ? 'a system folder' : undefined
}

/** A mkdir error in words. */
function mkdirWhy(e: unknown): string {
  const code = (e as NodeJS.ErrnoException)?.code
  if (code === 'EACCES' || code === 'EPERM') return 'permission denied'
  if (code === 'EROFS') return 'read-only'
  if (code === 'ENOTDIR' || code === 'EEXIST') return 'a file is in the way'
  if (code === 'ENOSPC') return 'the disk is full'
  return code ?? (e instanceof Error ? e.message : String(e))
}

/** Why a folder couldn't be made: in words (`why`), and as the system said it (`detail`, for the log). */
export interface FolderProblem { why: string; detail: string }

/** Makes `folder` (and its parents), with a time limit; undefined when it is there, else why not. */
export async function makeFolder(folder: string): Promise<FolderProblem | undefined> {
  const bad = systemFolder(folder)
  if (bad) return { why: bad, detail: bad }
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timed out'), { code: 'it did not answer' })), MKDIR_MS)
  })
  try {
    await Promise.race([fs.promises.mkdir(folder, { recursive: true }), late])
    return undefined
  } catch (e) {
    return { why: mkdirWhy(e), detail: e instanceof Error ? e.message : String(e) }
  } finally { clearTimeout(timer) }
}
