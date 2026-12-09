// A git remote's URL read as host + owner/name, so a pull request link can find the clone it is about whatever way the
// clone was made: https (with or without a user), ssh (scp-like or ssh://), git://, a `.git` suffix or not. No vscode.

/** Where a remote points: its host (lowercase, no port) and `owner/name`. */
export interface RemoteRepo { host: string; repo: string }

const URL_FORM = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i
const SCP_FORM = /^(?:[^@/]+@)?([^/:]+):(?!\/)(.+)$/

/** The remote URL as host and `owner/name`; undefined for a local path or anything else. */
export function remoteRepo(url: string): RemoteRepo | undefined {
  const m = URL_FORM.exec(url.trim()) ?? SCP_FORM.exec(url.trim())
  if (!m) return undefined
  const parts = m[2].replace(/\/+$/, '').replace(/\.git$/i, '').split('/')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined
  return { host: m[1].toLowerCase(), repo: parts.join('/') }
}

/** The remote URL is repository `repo` on `host` (owner and name in any case; the host's port ignored). */
export function remoteIs(url: string, host: string, repo: string): boolean {
  const r = remoteRepo(url)
  return !!r && r.host === host.replace(/:\d+$/, '').toLowerCase() && r.repo.toLowerCase() === repo.toLowerCase()
}

/** A remote as `git remote -v` lists it. */
export interface Remote { name: string; url: string }

/** The remotes of `git remote -v` output (each once: its fetch URL). */
export function parseRemotes(out: string): Remote[] {
  const seen = new Map<string, string>()
  for (const line of out.split('\n')) {
    const m = /^(\S+)\s+(\S+)\s+\(fetch\)$/.exec(line.trim())
    if (m && !seen.has(m[1])) seen.set(m[1], m[2])
  }
  return [...seen].map(([name, url]) => ({ name, url }))
}

/** The remote that is `repo` on `host`: `origin` first when several are. */
export function remoteFor(remotes: readonly Remote[], host: string, repo: string): Remote | undefined {
  const hits = remotes.filter((r) => remoteIs(r.url, host, repo))
  return hits.find((r) => r.name === 'origin') ?? hits[0]
}

/** The URL without a user or token (`https://user:token@host/…`): safe to show and to log. */
export const shownUrl = (url: string) => url.replace(/^([a-z+]+:\/\/)[^@/]+@/i, '$1')
