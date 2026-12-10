// What GitHub's REST API answers mean, read the same way by the Action (cli/pr-tour/) and the extension (src/prs/):
// a profile's name, and whether a pull request is a fork's. Each side keeps only its transport. Pure.

/** A repository as GitHub's JSON gives it (`null`: deleted). */
export type RepoJson = { full_name?: unknown } | null

/** The fields of a pull request's JSON these rules read (the event's, the pulls API's or a list item's). */
export interface PullJson {
  title?: unknown; state?: unknown; merged_at?: unknown; base?: { ref?: unknown; repo?: RepoJson }
  head?: { ref?: unknown; sha?: unknown; repo?: RepoJson }; user?: { login?: unknown }
}

/** A string field, trimmed; undefined when it isn't one (or is blank). */
export const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** A user's GitHub name, from `/users/{login}`'s JSON; undefined when the profile has none. */
export const profileName = (json: unknown): string | undefined => str((json as { name?: unknown } | null | undefined)?.name)

/** Two `owner/name`s are the same repository (GitHub's names are case-insensitive). */
export const sameRepo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** A fork's pull request, as the JSON says: its head repository is another than `base` (by default the JSON's base
 *  repository), or gone (null). Undefined when the JSON doesn't say. */
export function forkOf(p: PullJson, base = str(p.base?.repo?.full_name)): boolean | undefined {
  if (!p.head || !('repo' in p.head) || !base) return undefined
  const head = p.head.repo === null ? undefined : str(p.head.repo?.full_name)
  return head === undefined ? true : !sameRepo(head, base)
}
