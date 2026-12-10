// Small words the pull requests feature uses in many places, each said once: the key a folder's files are kept under,
// a setting's `~` expanded, a pull request's row label and its page on GitHub. No vscode here (unit-tested).
import { createHash } from 'crypto'
import * as os from 'os'
import * as path from 'path'
import type { PrLink } from '../core/prLink'

/** A short, stable key of a folder's path (its resolved form hashed): the name of a file kept about it. */
export const pathKey = (p: string, length = 32) => createHash('sha256').update(path.resolve(p)).digest('hex').slice(0, length)

/** `p` with a leading `~` as the home folder ("~/src": "/home/me/src"). */
export const expandHome = (p: string) => p.replace(/^~(?=$|[\\/])/, os.homedir())

/** A pull request in a list: "#2 · Fix README typos" (its title, else its branch, else only its number: a pull request is
 *  told apart by more than its number). */
export const prRowLabel = (pr: number, name?: string) => `#${pr}${name ? ` · ${name}` : ''}`

/** The pull request's page on its host ("https://github.com/octo/shop/pull/7"). */
export const prWebUrl = (l: Pick<PrLink, 'host' | 'repo' | 'pr'>) => `https://${l.host}/${l.repo}/pull/${l.pr}`
