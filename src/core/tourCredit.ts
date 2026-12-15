// Whose a pull request's shared tour is, and who may share one (docs/pr-tours.md, "Share it"): the ONE credit rule of
// the PR comment (cli/pr-tour/tour.ts), the tour's line in the panel and the share confirm's "Replaces Ann's tour"
// (src/prs). Every caller passes the same three things: the tour found (its `sharedBy`), the pull request's author's
// login and its own way to ask GitHub for a login's name. The `sharedBy` field is read (sharedByOf) and written
// (sharedByField) here too, and a name is cleaned here only, once. No vscode here (unit-tested).
import { oneLine } from './text'

/** A login's GitHub name, asked of GitHub the caller's way (the Action's token, VS Code's sign-in); undefined when it
 *  has none or GitHub doesn't say. */
export type NameOf = (login: string) => Promise<string | undefined>

/** What the credit is read from: who shared the tour, as the tour says (sharedByOf; a found tour carries it). */
export interface Credited { sharedBy?: string }

/** A name as the credit shows it: on one line, without `@` (named, never mentioned in the PR comment), at most 100
 *  characters; '' when nothing is left. */
export const cleanName = (n: string) => oneLine(n.replace(/@/g, '')).slice(0, 100)

const cleaned = (n: string | undefined) => (n ? cleanName(n) : '') || undefined

/**
 * Whose a shared tour is: who shared it, as the tour says (`pr.sharedBy`: written by the author's VS Code, their
 * GitHub name when known, else their login), else the pull request's `author`: their GitHub name (`nameOf`, asked only
 * then) when they have one, else their login. Never who committed the file (a reformat would take the credit).
 * Undefined when none of them is known.
 */
export async function tourCredit(tour: Credited, author: string | undefined, nameOf: NameOf): Promise<string | undefined> {
  const shared = cleaned(tour.sharedBy)
  if (shared) return shared
  if (!author) return undefined
  return cleaned(await nameOf(author)) ?? cleaned(author)
}

/** "Tour by Ann Lee": the credit's words, the same in the PR comment and the panel. */
export const tourBy = (name: string | undefined) => (name ? `Tour by ${name}` : 'Tour')

/** "Ann Lee's tour": the credit as a possessive (a refreshed copy's line, the share confirm's "Replaces …"). */
export const toursOf = (name: string) => `${name}'s tour`

/** Who shared a tour (`pr.sharedBy`: written when it is added to the pull request), if it says, cleaned. The panel and
 *  the comment both read it here. */
export function sharedByOf(tour: unknown): string | undefined {
  const by = ((tour as { pr?: { sharedBy?: unknown } } | null)?.pr)?.sharedBy
  return typeof by === 'string' ? cleaned(by) : undefined
}

/** The `sharedBy` part of a tour's `pr` as it is written: `by` (the new sharer) over the tour's own, cleaned; none
 *  known: nothing. */
export function sharedByField(tour: unknown, by?: string): { sharedBy?: string } {
  const sharedBy = cleaned(by) ?? sharedByOf(tour)
  return sharedBy ? { sharedBy } : {}
}

/** Two GitHub logins are the same account (GitHub's logins are case-insensitive). */
export const sameLogin = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && a.toLowerCase() === b.toLowerCase()

/** The person on GitHub of the `logins` VS Code is signed in with: the pull request's `author` first, else the first. */
export const loginOf = (logins: readonly string[], author: string | undefined): string | undefined =>
  logins.find((l) => sameLogin(l, author)) ?? logins[0]

/** Who shares a tour, as its `sharedBy` says it: the signed-in `login` by its GitHub name when it has one, else the
 *  login; not signed in, the git name (`gitName`). */
export async function sharerName(login: string | undefined, nameOf: NameOf, gitName: () => Promise<string | undefined>): Promise<string | undefined> {
  if (login) return (await nameOf(login)) ?? login
  return gitName()
}

/** Who may add a tour to the pull request. Its head branch must be in the clone's repository (a fork's branch is
 *  someone else's to push to). Then: the GitHub account VS Code is signed in with is the link's author (any case); not
 *  signed in, the person's git identity wrote a commit of the pull request (the push decides the rest). */
export function canShareTour(o: { login?: string; author?: string; sameRepo: boolean; committedHere?: boolean }): boolean {
  if (!o.sameRepo) return false
  if (o.login) return sameLogin(o.login, o.author)
  return !!o.committedHere
}
