// Small words the pull requests feature uses in many places, each said once: the key a folder's files are kept under,
// a setting's `~` expanded, a pull request's row label (its page on its host: src/core/prLink.ts prWebUrl). No vscode
// here (unit-tested).
import { createHash } from 'crypto'
import * as os from 'os'
import * as path from 'path'

/** A short, stable key of a folder's path (its resolved form hashed): the name of a file kept about it. */
export const pathKey = (p: string, length = 32) => createHash('sha256').update(path.resolve(p)).digest('hex').slice(0, length)

/** `p` with a leading `~` as the home folder ("~/src": "/home/me/src"). */
export const expandHome = (p: string) => p.replace(/^~(?=$|[\\/])/, os.homedir())

/** A pull request in a list: "#2 · Fix README typos" (its title, else its branch, else only its number: a pull request is
 *  told apart by more than its number). */
export const prRowLabel = (pr: number, name?: string) => `#${pr}${name ? ` · ${name}` : ''}`

/** The same repository: GitHub's names are in any case ("Octo/Shop" is octo/shop). */
export const sameRepoName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
