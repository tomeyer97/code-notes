// Which window acts on a vscode://…code-notes/<route> link. VS Code hands a link to the last focused window, not to
// the one that has the repository open, so each route says whether a window that lacks the repository leaves it.
// write/uriRoutes.ts asks; no vscode here (unit-tested with a fake workspace).

export type RouteDecision = 'handle' | 'leave'

/**
 * 'leave' only for an /explain request about a repository (its `repo=` path) that this window does not have open:
 * the window that has it takes it. Every other link is handled here: /pr finds or makes its clone wherever it lands.
 */
export async function routeDecision(route: string, query: string, isOpenHere: (repo: string) => Promise<boolean>): Promise<RouteDecision> {
  if (route !== '/explain') return 'handle'
  const repo = new URLSearchParams(query).get('repo')
  return repo && !(await isOpenHere(repo)) ? 'leave' : 'handle'
}

/** The route of a link's path: a trailing slash is the same route. */
export const routeOf = (path: string) => path.replace(/\/+$/, '')
