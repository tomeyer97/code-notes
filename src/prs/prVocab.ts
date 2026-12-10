// Small words the pull requests feature uses in many places, each said once: the key a folder's files are kept under,
// a setting's `~` expanded. No vscode here (unit-tested).
import { createHash } from 'crypto'
import * as os from 'os'
import * as path from 'path'

/** A short, stable key of a folder's path (its resolved form hashed): the name of a file kept about it. */
export const pathKey = (p: string, length = 32) => createHash('sha256').update(path.resolve(p)).digest('hex').slice(0, length)

/** `p` with a leading `~` as the home folder ("~/src": "/home/me/src"). */
export const expandHome = (p: string) => p.replace(/^~(?=$|[\\/])/, os.homedir())
